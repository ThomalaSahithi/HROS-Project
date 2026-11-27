from pathlib import Path

path = Path("/tmp/hros-support-import.sql")
lines = path.read_text(encoding="utf-8").splitlines()

expected = {
    "hros_support_requests": 14,
    "hros_support_notifications": 9,
    "hros_support_request_audit_logs": 11,
}

for table, expected_columns in expected.items():
    start = next(
        i for i, line in enumerate(lines)
        if line.startswith(f"COPY public.{table} ")
    )

    rows = []
    i = start + 1

    while i < len(lines) and lines[i].strip() != r"\.":
        rows.append(lines[i])
        i += 1

    bad_rows = [
        (number, len(row.split("\t")))
        for number, row in enumerate(rows, 1)
        if len(row.split("\t")) != expected_columns
    ]

    print(f"\n{table}")
    print(f"Records: {len(rows)}")
    print(f"Expected columns: {expected_columns}")
    print(f"Incorrect rows: {bad_rows}")

print("\nCOPY terminators:", sum(line == r"\." for line in lines))