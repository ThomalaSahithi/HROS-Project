from pathlib import Path

path = Path("app/api/routes/chatbot.py")
source = path.read_text(encoding="utf-8")

old = '    is_pinned = payload.get("is_pinned")'
new = '    is_pinned = payload.get("is_pinned", payload.get("isPinned"))'

if old not in source:
    raise SystemExit("Expected pin code was not found. No changes made.")

backup = path.with_name("chatbot.py.backup-pin-compat")
if not backup.exists():
    backup.write_text(source, encoding="utf-8")

path.write_text(source.replace(old, new, 1), encoding="utf-8")
print("Pin request compatibility updated.")
