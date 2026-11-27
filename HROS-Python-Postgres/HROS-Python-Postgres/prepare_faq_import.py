from pathlib import Path

source = Path("/tmp/supabase-full.sql")
destination = Path("/tmp/hros-faq-import.sql")

lines = source.read_text(encoding="utf-16").splitlines(keepends=True)

start = next(
    i for i, line in enumerate(lines)
    if line.startswith("COPY public.recruitment_faqs ")
)

output = ["BEGIN;\n"]
output.append(lines[start])

i = start + 1
count = 0

while i < len(lines) and lines[i].strip() != r"\.":
    output.append(lines[i])
    count += 1
    i += 1

if i >= len(lines):
    raise RuntimeError("Missing FAQ COPY terminator")

output.append("\\.\n")
output.append("COMMIT;\n")

destination.write_text("".join(output), encoding="utf-8")

print(f"FAQ records prepared: {count}")
print(f"Import file: {destination}")
print(f"File size: {destination.stat().st_size} bytes")