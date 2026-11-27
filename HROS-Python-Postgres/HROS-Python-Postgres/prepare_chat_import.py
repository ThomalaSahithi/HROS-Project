from pathlib import Path

source = Path("/tmp/supabase-full.sql")
destination = Path("/tmp/hros-chat-import.sql")

old_user = "1efabd5d-7ff1-4c98-8591-dd98e45e5504"
new_user = "ef2c31aa-b4a3-453b-be73-12f4e9f12810"

lines = source.read_text(encoding="utf-16").splitlines(keepends=True)
output = ["BEGIN;\n"]

for table in ("hros_chat_conversations", "hros_chat_messages"):
    start = next(
        i for i, line in enumerate(lines)
        if line.startswith(f"COPY public.{table} ")
    )

    output.append(lines[start])
    user_column = 1 if table == "hros_chat_conversations" else 2
    i = start + 1
    row_count = 0

    while i < len(lines) and lines[i].strip() != r"\.":
        line = lines[i]
        if line.strip():
            fields = line.rstrip("\r\n").split("\t")
            if fields[user_column] == old_user:
                fields[user_column] = new_user
            line = "\t".join(fields) + "\n"
            row_count += 1

        output.append(line)
        i += 1

    if i >= len(lines):
        raise RuntimeError(f"Missing COPY terminator for {table}")

    output.append("\\.\n")
    print(f"{table}: {row_count} rows prepared")

output.append("COMMIT;\n")
destination.write_text("".join(output), encoding="utf-8")

print(f"Import file created: {destination}")
print(f"File size: {destination.stat().st_size} bytes")