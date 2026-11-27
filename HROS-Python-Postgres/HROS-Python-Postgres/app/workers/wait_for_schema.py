import time
import os
import psycopg

DATABASE_URL = os.environ["DATABASE_URL"].replace("postgresql+psycopg://", "postgresql://", 1)

while True:
    try:
        with psycopg.connect(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT to_regclass('public.background_jobs')")
                if cur.fetchone()[0] is not None:
                    print("Database schema is ready.")
                    break
    except Exception as exc:
        print(f"Waiting for database schema: {exc}")
    time.sleep(3)

