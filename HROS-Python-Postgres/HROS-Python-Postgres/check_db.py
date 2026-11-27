import psycopg2, os, re
from dotenv import load_dotenv
load_dotenv()
raw = os.environ['DATABASE_URL']
url = re.sub(r'postgresql\+\w+://', 'postgresql://', raw)
conn = psycopg2.connect(url)
cur = conn.cursor()

for t in ['hros_chat_conversations', 'hros_chat_messages', 'hros_chat_feedback']:
    cur.execute("SELECT column_name, data_type FROM information_schema.columns WHERE table_name=%s ORDER BY ordinal_position", (t,))
    rows = cur.fetchall()
    print(f"\n=== {t} ===")
    for r in rows:
        print(f"  {r[0]:30s} {r[1]}")

conn.close()
