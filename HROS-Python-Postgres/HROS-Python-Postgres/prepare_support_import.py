from pathlib import Path

source = Path("/tmp/supabase-full.sql")
destination = Path("/tmp/hros-support-import.sql")

lines = source.read_text(encoding="utf-16").splitlines(keepends=True)

tables = (
    "hros_support_requests",
    "hros_support_notifications",
    "hros_support_request_audit_logs",
)

output = ["BEGIN;\n"]

for table in tables:
    start = next(
        i for i, line in enumerate(lines)
        if line.startswith(f"COPY public.{table} ")
    )

    output.append(lines[start])
    count = 0
    i = start + 1

    while i < len(lines) and lines[i].strip() != r"\.":
        output.append(lines[i])
        count += 1
        i += 1

    if i >= len(lines):
        raise RuntimeError(f"Missing COPY terminator for {table}")

    output.append("\\.\n")
    print(f"{table}: {count} rows prepared")

output.append("COMMIT;\n")

destination.write_text("".join(output), encoding="utf-8")

print(f"Import file: {destination}")
print(f"File size: {destination.stat().st_size} bytes")