"""
HROS Chatbot API Routes â€” Dedicated router for all chat endpoints.

Endpoints:
  POST   /chat                            â€” Send a message
  GET    /chat/conversations              â€” List conversations
  GET    /chat/conversations/{id}         â€” Get messages in a conversation
  DELETE /chat/conversations/{id}         â€” Soft-delete a conversation
  POST   /chat/conversations/{id}/regenerate â€” Regenerate last assistant reply
  GET    /chat/suggestions                â€” Role-based quick-start prompts
  POST   /chat/feedback                   â€” Submit message feedback
"""

from __future__ import annotations

from uuid import uuid4
import json

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import get_principal, Principal
from app.schemas.recruitment import ChatInput
from app.services.chat import answer_chat, role_suggestion_chips

router = APIRouter()


# ---------------------------------------------------------------------------
# POST /chat  â€” main chat endpoint
# ---------------------------------------------------------------------------

@router.post("/chat")
def chat(
    payload: ChatInput,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    """Send a message to the HROS AI assistant and receive a reply."""
    conversation_id = payload.conversation_id or uuid4()

    # Ensure the conversation record exists and belongs to this user
    existing = db.execute(
        text("""
            SELECT id FROM hros_chat_conversations
            WHERE id = :id AND user_id = :uid AND deleted_at IS NULL
        """),
        {"id": conversation_id, "uid": principal.user_id},
    ).scalar()

    if not existing:
        db.execute(
            text("""
                INSERT INTO hros_chat_conversations (id, user_id, title)
                VALUES (:id, :uid, :title)
                ON CONFLICT (id) DO NOTHING
            """),
            {
                "id": conversation_id,
                "uid": principal.user_id,
                "title": payload.message[:60],
            },
        )

    # Persist user message
    user_msg_id = uuid4()
    db.execute(
        text("""
            INSERT INTO hros_chat_messages (id, conversation_id, user_id, role, content)
            VALUES (:id, :cid, :uid, 'user', :content)
        """),
        {
            "id": user_msg_id,
            "cid": conversation_id,
            "uid": principal.user_id,
            "content": payload.message,
        },
    )

    # Generate AI reply
    result = answer_chat(
        db=db,
        role=principal.role,
        hospital_id=principal.hospital_id,
        message=payload.message,
        user_id=principal.user_id,
        conversation_id=conversation_id,
    )

    # Persist assistant message â€” use SAVEPOINT so a schema mismatch
    # (missing extended columns) doesn't abort the whole transaction.
    assistant_msg_id = uuid4()
    try:
        db.execute(text("SAVEPOINT chat_msg_save"))
        db.execute(
            text("""
                INSERT INTO hros_chat_messages
                    (id, conversation_id, user_id, role, content,
                     intent_label, suggestions, latency_ms, token_count)
                VALUES
                    (:id, :cid, :uid, 'assistant', :content,
                     :intent, CAST(:suggestions AS jsonb), :latency_ms, :token_count)
            """),
            {
                "id": assistant_msg_id,
                "cid": conversation_id,
                "uid": principal.user_id,
                "content": result["reply"],
                "intent": result.get("intent", "general"),
                "suggestions": json.dumps(result.get("suggestions") or []),
                "latency_ms": result.get("latency_ms", 0),
                "token_count": result.get("prompt_tokens", 0) + result.get("completion_tokens", 0),
            },
        )
        db.execute(text("RELEASE SAVEPOINT chat_msg_save"))
    except Exception:
        # Columns not yet migrated â€” rollback to savepoint and insert minimal
        db.execute(text("ROLLBACK TO SAVEPOINT chat_msg_save"))
        db.execute(
            text("""
                INSERT INTO hros_chat_messages (id, conversation_id, user_id, role, content)
                VALUES (:id, :cid, :uid, 'assistant', :content)
            """),
            {
                "id": assistant_msg_id,
                "cid": conversation_id,
                "uid": principal.user_id,
                "content": result["reply"],
            },
        )

    # Update conversation timestamp
    db.execute(
        text("""
            UPDATE hros_chat_conversations
            SET updated_at = now(), last_message_at = now()
            WHERE id = :id
        """),
        {"id": conversation_id},
    )

    db.commit()

    return {
        "conversation_id": str(conversation_id),
        "message_id": str(assistant_msg_id),
        "reply": result["reply"],
        "intent": result.get("intent", "general"),
        "suggestions": result.get("suggestions", []),
        "provider": result.get("provider", "deterministic"),
        "latency_ms": result.get("latency_ms", 0),
    }


# ---------------------------------------------------------------------------
# GET /chat/conversations  â€” list conversations
# ---------------------------------------------------------------------------

@router.get("/chat/conversations")
def chat_conversations(
    archived: bool = False,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    """List the current user's active or archived conversations."""
    rows = db.execute(
        text("""
            SELECT id, title, is_pinned, archived_at, created_at, updated_at,
                   COALESCE(last_message_at, updated_at) AS last_message_at
            FROM hros_chat_conversations
            WHERE user_id = :uid
              AND deleted_at IS NULL
              AND (
                    (:archived = TRUE AND archived_at IS NOT NULL)
                 OR (:archived = FALSE AND archived_at IS NULL)
              )
            ORDER BY is_pinned DESC,
                     COALESCE(last_message_at, updated_at) DESC
            LIMIT 50
        """),
        {"uid": principal.user_id, "archived": archived},
    ).mappings().all()
    conversations = [dict(row) for row in rows]
    return {
        "success": True,
        "conversations": conversations,
        "count": len(conversations),
    }


# ---------------------------------------------------------------------------
# GET /chat/conversations/{id}  â€” conversation messages
# ---------------------------------------------------------------------------

@router.get("/chat/conversations/{conversation_id}")
def chat_conversation_messages(
    conversation_id: str,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    """Get all messages in a specific conversation."""
    owned = db.execute(
        text("""
            SELECT id, title, created_at, updated_at,
                   COALESCE(last_message_at, updated_at) AS last_message_at
            FROM hros_chat_conversations
            WHERE id = :id AND user_id = :uid
              AND (deleted_at IS NULL OR deleted_at > now())
        """),
        {"id": conversation_id, "uid": principal.user_id},
    ).mappings().first()

    if not owned:
        raise HTTPException(status_code=404, detail="Conversation not found")

    rows = db.execute(
        text("""
            SELECT id, role, content, created_at, intent_label, suggestions
            FROM hros_chat_messages
            WHERE conversation_id = :id
            ORDER BY created_at ASC
        """),
        {"id": conversation_id},
    ).mappings().all()

    messages = []
    for row in rows:
        m = dict(row)
        # Normalize suggestions to list (may be None)
        m["suggestions"] = m.get("suggestions") or []
        messages.append(m)

    return {
        "success": True,
        "conversation": dict(owned),
        "messages": messages,
    }


# ---------------------------------------------------------------------------
# DELETE /chat/conversations/{id}  â€” soft-delete conversation
# ---------------------------------------------------------------------------

@router.delete("/chat/conversations/{conversation_id}")
def delete_conversation(
    conversation_id: str,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    """Soft-delete a conversation (sets deleted_at timestamp)."""
    result = db.execute(
        text("""
            UPDATE hros_chat_conversations
            SET deleted_at = now()
            WHERE id = :id AND user_id = :uid AND deleted_at IS NULL
        """),
        {"id": conversation_id, "uid": principal.user_id},
    )
    if result.rowcount == 0:
        raise HTTPException(status_code=404, detail="Conversation not found")
    db.commit()
    return {
        "success": True,
        "message": "Conversation deleted successfully.",
        "conversation_id": conversation_id,
    }


# ---------------------------------------------------------------------------
# POST /chat/conversations/{id}/regenerate  â€” regenerate last reply
# ---------------------------------------------------------------------------

@router.post("/chat/conversations/{conversation_id}/regenerate")
def regenerate_reply(
    conversation_id: str,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    """Regenerate the last assistant reply for a conversation."""
    # Verify ownership
    owned = db.execute(
        text("""
            SELECT id FROM hros_chat_conversations
            WHERE id = :id AND user_id = :uid AND deleted_at IS NULL
        """),
        {"id": conversation_id, "uid": principal.user_id},
    ).scalar()

    if not owned:
        raise HTTPException(status_code=404, detail="Conversation not found")

    # Find the last user message
    last_user_msg = db.execute(
        text("""
            SELECT content FROM hros_chat_messages
            WHERE conversation_id = :id AND role = 'user'
            ORDER BY created_at DESC LIMIT 1
        """),
        {"id": conversation_id},
    ).scalar()

    if not last_user_msg:
        raise HTTPException(status_code=400, detail="No user message to regenerate from")

    # Delete the last assistant message
    db.execute(
        text("""
            DELETE FROM hros_chat_messages
            WHERE id = (
                SELECT id FROM hros_chat_messages
                WHERE conversation_id = :id AND role = 'assistant'
                ORDER BY created_at DESC LIMIT 1
            )
        """),
        {"id": conversation_id},
    )

    # Regenerate
    result = answer_chat(
        db=db,
        role=principal.role,
        hospital_id=principal.hospital_id,
        message=last_user_msg,
        user_id=principal.user_id,
        conversation_id=conversation_id,
    )

    new_msg_id = uuid4()
    try:
        db.execute(text("SAVEPOINT regen_msg_save"))
        db.execute(
            text("""
                INSERT INTO hros_chat_messages
                    (id, conversation_id, user_id, role, content,
                     intent_label, suggestions, latency_ms, token_count)
                VALUES
                    (:id, :cid, :uid, 'assistant', :content,
                     :intent, CAST(:suggestions AS jsonb), :latency_ms, :token_count)
            """),
            {
                "id": new_msg_id,
                "cid": conversation_id,
                "uid": principal.user_id,
                "content": result["reply"],
                "intent": result.get("intent", "general"),
                "suggestions": json.dumps(result.get("suggestions") or []),
                "latency_ms": result.get("latency_ms", 0),
                "token_count": result.get("prompt_tokens", 0) + result.get("completion_tokens", 0),
            },
        )
        db.execute(text("RELEASE SAVEPOINT regen_msg_save"))
    except Exception:
        db.execute(text("ROLLBACK TO SAVEPOINT regen_msg_save"))
        db.execute(
            text("""
                INSERT INTO hros_chat_messages (id, conversation_id, user_id, role, content)
                VALUES (:id, :cid, :uid, 'assistant', :content)
            """),
            {
                "id": new_msg_id,
                "cid": conversation_id,
                "uid": principal.user_id,
                "content": result["reply"],
            },
        )

    db.execute(
        text("UPDATE hros_chat_conversations SET updated_at=now(), last_message_at=now() WHERE id=:id"),
        {"id": conversation_id},
    )
    db.commit()

    return {
        "conversation_id": conversation_id,
        "message_id": str(new_msg_id),
        "reply": result["reply"],
        "intent": result.get("intent", "general"),
        "suggestions": result.get("suggestions", []),
        "provider": result.get("provider", "deterministic"),
    }


# ---------------------------------------------------------------------------
# GET /chat/suggestions  â€” role-based quick-start prompts
# ---------------------------------------------------------------------------

@router.get("/chat/suggestions")
def chat_suggestions(
    principal: Principal = Depends(get_principal),
):
    """Return role-appropriate quick-start suggestion chips."""
    return {"suggestions": role_suggestion_chips(principal.role)}


# ---------------------------------------------------------------------------
# POST /chat/feedback  â€” thumbs up / down on a message
# ---------------------------------------------------------------------------

@router.post("/chat/feedback")
def chat_feedback(
    payload: dict,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    """Submit helpful / not_helpful feedback for an assistant message."""
    message_id = str(payload.get("message_id", "")).strip()
    rating = str(payload.get("rating", "")).strip()
    comment = str(payload.get("comment", "")).strip()[:500]

    if not message_id:
        raise HTTPException(422, "message_id is required")
    if rating not in {"helpful", "not_helpful"}:
        raise HTTPException(422, "rating must be 'helpful' or 'not_helpful'")

    # Verify the message belongs to the user (via conversation ownership)
    owned = db.execute(
        text("""
            SELECT m.id FROM hros_chat_messages m
            JOIN hros_chat_conversations c ON c.id = m.conversation_id
            WHERE m.id = :mid AND c.user_id = :uid AND m.role = 'assistant'
        """),
        {"mid": message_id, "uid": principal.user_id},
    ).scalar()

    if not owned:
        raise HTTPException(404, "Message not found")

    try:
        db.execute(
            text("""
                INSERT INTO hros_chat_feedback (id, message_id, user_id, rating, comment)
                VALUES (:id, :mid, :uid, :rating, :comment)
                ON CONFLICT (message_id, user_id) DO UPDATE
                SET rating = EXCLUDED.rating, comment = EXCLUDED.comment, created_at = now()
            """),
            {
                "id": uuid4(),
                "mid": message_id,
                "uid": principal.user_id,
                "rating": rating,
                "comment": comment,
            },
        )
        db.commit()
    except Exception:
        # Table may not exist yet (migration pending); silently accept
        db.rollback()

    return {"recorded": True, "rating": rating}


# HROS_CONVERSATION_MANAGEMENT_ENDPOINTS

@router.post("/chat/conversations", status_code=201)
def create_chat_conversation(
    payload: dict | None = None,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    """Create an empty conversation for the authenticated user."""
    payload = payload or {}
    title = payload.get("title", "New conversation")

    if not isinstance(title, str):
        raise HTTPException(422, "Conversation title must be text")

    title = title.strip()
    if not title or len(title) > 100:
        raise HTTPException(422, "Title must contain 1 to 100 characters")

    conversation_id = uuid4()

    row = db.execute(
        text("""
            INSERT INTO hros_chat_conversations
                (id, user_id, title, is_pinned)
            VALUES (:id, :uid, :title, FALSE)
            RETURNING id, title, is_pinned, archived_at,
                      created_at, updated_at, last_message_at
        """),
        {
            "id": conversation_id,
            "uid": principal.user_id,
            "title": title,
        },
    ).mappings().one()

    db.commit()
    return {"success": True, "conversation": dict(row)}


@router.patch("/chat/conversations/{conversation_id}/actions")
def update_chat_conversation(
    conversation_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    """Rename, archive, or restore an owned conversation."""
    updates = {}

    if "title" in payload:
        title = payload["title"]
        if not isinstance(title, str):
            raise HTTPException(422, "Conversation title must be text")
        title = title.strip()
        if not title or len(title) > 100:
            raise HTTPException(422, "Title must contain 1 to 100 characters")
        updates["title"] = title

    if "archived" in payload:
        if not isinstance(payload["archived"], bool):
            raise HTTPException(422, "Archived must be true or false")
        updates["archived"] = payload["archived"]

    if not updates:
        raise HTTPException(400, "No supported conversation action was provided")

    assignments = []
    params = {"id": conversation_id, "uid": principal.user_id}

    if "title" in updates:
        assignments.append("title = :title")
        params["title"] = updates["title"]

    if "archived" in updates:
        assignments.append(
            "archived_at = CASE WHEN :archived THEN now() ELSE NULL END"
        )
        params["archived"] = updates["archived"]

    row = db.execute(
        text(f"""
            UPDATE hros_chat_conversations
            SET {", ".join(assignments)}, updated_at = now()
            WHERE id = :id AND user_id = :uid AND deleted_at IS NULL
            RETURNING id, title, is_pinned, archived_at,
                      created_at, updated_at, last_message_at
        """),
        params,
    ).mappings().first()

    if not row:
        db.rollback()
        raise HTTPException(404, "Conversation not found")

    db.commit()
    return {"success": True, "conversation": dict(row)}


@router.patch("/chat/conversations/{conversation_id}/pin")
def pin_chat_conversation(
    conversation_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    """Pin or unpin an owned conversation."""
    is_pinned = payload.get("is_pinned", payload.get("isPinned"))

    if not isinstance(is_pinned, bool):
        raise HTTPException(422, "is_pinned must be true or false")

    row = db.execute(
        text("""
            UPDATE hros_chat_conversations
            SET is_pinned = :is_pinned, updated_at = now()
            WHERE id = :id AND user_id = :uid AND deleted_at IS NULL
            RETURNING id, title, is_pinned, archived_at,
                      created_at, updated_at, last_message_at
        """),
        {
            "id": conversation_id,
            "uid": principal.user_id,
            "is_pinned": is_pinned,
        },
    ).mappings().first()

    if not row:
        db.rollback()
        raise HTTPException(404, "Conversation not found")

    db.commit()
    return {"success": True, "conversation": dict(row)}


# ---------------------------------------------------------------------------
# ---------------------------------------------------------------------------
# GET /chat/me - authenticated current-user profile
# ---------------------------------------------------------------------------

@router.get("/chat/me")
def get_current_chat_user(
    db: Session = Depends(get_db),
    principal: Principal = Depends(get_principal),
):
    """Return the identity associated with the authenticated HROS account."""

    profile = db.execute(
        text("""
            SELECT
                COALESCE(
                    NULLIF(BTRIM(c.full_name), ''),
                    NULLIF(SPLIT_PART(uc.email, '@', 1), ''),
                    'HROS User'
                ) AS full_name,
                uc.email AS email,
                (c.id IS NOT NULL) AS has_candidate_profile
            FROM user_profiles p
            LEFT JOIN candidates c ON c.user_id = p.user_id
            LEFT JOIN user_credentials uc ON uc.user_id = p.user_id
            WHERE p.user_id = :uid
              AND p.is_active = true
            LIMIT 1
        """),
        {"uid": principal.user_id},
    ).mappings().first()

    if not profile:
        raise HTTPException(status_code=404, detail="User profile not found.")

    role_labels = {
        "candidate": "Candidate",
        "recruiter": "Recruiter",
        "hr_manager": "HR Manager",
        "admin": "Administrator",
    }

    role = principal.role.strip().lower()

    return {
        "success": True,
        "profile": {
            "fullName": profile["full_name"] or "HROS User",
            "email": profile["email"],
            "hasCandidateProfile": bool(profile["has_candidate_profile"]),
            "role": role,
            "roleLabel": role_labels.get(role, "HROS member"),
        },
    }

