from pathlib import Path

backup = Path("/tmp/supabase-full.sql")
lines = backup.read_text(encoding="utf-16").splitlines()

start = next(
    i for i, line in enumerate(lines)
    if line.startswith("COPY public.recruitment_faqs ")
)

print("COPY header:")
print(lines[start])
print("\nFAQ records:")

i = start + 1
count = 0

while i < len(lines) and lines[i].strip() != r"\.":
    print(lines[i])
    count += 1
    i += 1

print(f"\nTotal FAQ records: {count}")