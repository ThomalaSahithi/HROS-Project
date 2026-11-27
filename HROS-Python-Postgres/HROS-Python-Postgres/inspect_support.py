from pathlib import Path

lines = Path("/tmp/supabase-full.sql").read_text(
    encoding="utf-16"
).splitlines()

tables = [
    "hros_support_requests",
    "hros_support_notifications",
    "hros_support_request_audit_logs",
]

for table in tables:
    print(f"\n{'=' * 60}")
    print(f"TABLE: {table}")

    start = next(
        i for i, line in enumerate(lines)
        if line.startswith(f"COPY public.{table} ")
    )

    columns = lines[start].split("(")[1].split(")")[0].split(", ")
    print("Columns:", columns)

    i = start + 1
    while i < len(lines) and lines[i].strip() != r"\.":
        fields = lines[i].split("\t")
        print(dict(zip(columns, fields)))
        i += 1