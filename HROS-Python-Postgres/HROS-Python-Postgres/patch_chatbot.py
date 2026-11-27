from pathlib import Path

path = Path("app/api/routes/chatbot.py")
source = path.read_text(encoding="utf-8")

# Replace only the existing conversation-list endpoint.
start_marker = '@router.get("/chat/conversations")'
end_marker = '# GET /chat/conversations/{id}'

start = source.find(start_marker)
end = source.find(end_marker, start)

if start == -1 or end == -1:
    raise SystemExit("Could not locate the conversation-list section. No changes made.")

new_list = '''@router.get("/chat/conversations")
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
    return {"conversations": [dict(row) for row in rows]}


# ---------------------------------------------------------------------------
'''

source = source[:start] + new_list + source[end:]

# Add the new conversation-management endpoints once.
marker = '# HROS_CONVERSATION_MANAGEMENT_ENDPOINTS'

if marker not in source:
    additions = '''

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
    is_pinned = payload.get("is_pinned")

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

'''
    source += additions

path.write_text(source, encoding="utf-8")
print("Chatbot routes updated successfully.")
