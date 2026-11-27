from pathlib import Path

path = Path("app/api/routes/chatbot.py")
source = path.read_text(encoding="utf-8")

def patch_function(text, start_marker, end_marker, replacements):
    start = text.find(start_marker)
    if start < 0:
        raise SystemExit(f"Could not find function marker: {start_marker}")

    end = text.find(end_marker, start + len(start_marker))
    if end < 0:
        raise SystemExit(f"Could not find ending marker: {end_marker}")

    block = text[start:end]

    for old, new in replacements:
        count = block.count(old)
        if count != 1:
            raise SystemExit(
                f"Expected one match inside {start_marker!r}, found {count}. "
                "No changes have been written."
            )
        block = block.replace(old, new, 1)

    return text[:start] + block + text[end:]


# 1. Conversation list response
source = patch_function(
    source,
    '@router.get("/chat/conversations")',
    '@router.get("/chat/conversations/{conversation_id}")',
    [
        (
            '    return {"conversations": [dict(row) for row in rows]}',
            '''    conversations = [dict(row) for row in rows]
    return {
        "success": True,
        "conversations": conversations,
        "count": len(conversations),
    }'''
        )
    ],
)

# 2. Conversation detail response and metadata
source = patch_function(
    source,
    '@router.get("/chat/conversations/{conversation_id}")',
    '@router.delete("/chat/conversations/{conversation_id}")',
    [
        (
            '''            SELECT id FROM hros_chat_conversations
            WHERE id = :id AND user_id = :uid AND (deleted_at IS NULL OR deleted_at > now())''',
            '''            SELECT id, title, created_at, updated_at,
                   COALESCE(last_message_at, updated_at) AS last_message_at
            FROM hros_chat_conversations
            WHERE id = :id AND user_id = :uid
              AND (deleted_at IS NULL OR deleted_at > now())'''
        ),
        (
            '''        {"id": conversation_id, "uid": principal.user_id},
    ).scalar()''',
            '''        {"id": conversation_id, "uid": principal.user_id},
    ).mappings().first()'''
        ),
        (
            '    return {"messages": messages}',
            '''    return {
        "success": True,
        "conversation": dict(owned),
        "messages": messages,
    }'''
        )
    ],
)

# 3. Conversation deletion response
source = patch_function(
    source,
    '@router.delete("/chat/conversations/{conversation_id}")',
    '@router.post("/chat/conversations/{conversation_id}/regenerate")',
    [
        (
            '    return {"deleted": True, "conversation_id": conversation_id}',
            '''    return {
        "success": True,
        "message": "Conversation deleted successfully.",
        "conversation_id": conversation_id,
    }'''
        )
    ],
)

# All checks passed. Write once.
path.write_text(source, encoding="utf-8")
print("Successfully updated the three conversation responses.")
