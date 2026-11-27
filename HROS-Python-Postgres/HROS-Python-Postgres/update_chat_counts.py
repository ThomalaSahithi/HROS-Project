from pathlib import Path

p = Path("app/services/chat.py")
s = p.read_text(encoding="utf-8")

old = '''INTENT_KEYWORDS: dict[str, list[str]] = {
    "greeting":'''

new = '''INTENT_KEYWORDS: dict[str, list[str]] = {
    "vacancy_count": [
        "how many vacancies", "how many vacancy", "number of vacancies",
        "count vacancies", "total vacancies", "vacancy count",
        "how many jobs", "number of jobs", "count jobs",
    ],
    "application_count": [
        "how many applications", "application count",
        "number of applications", "total applications",
        "how many applications did i get", "how many applications do i have",
    ],
    "greeting":'''

if old not in s:
    raise SystemExit("Could not find intent section. No changes made.")

s = s.replace(old, new, 1)

old = '''    # Job search
    if intent == "job_search":'''

new = '''    # Vacancy count
    if intent == "vacancy_count":
        if role in {"recruiter", "hr_manager", "admin"} and hospital_id:
            count = db.execute(
                text("""
                    SELECT count(*) FROM jobs
                    WHERE hospital_id=:hid AND status='published'
                """),
                {"hid": hospital_id},
            ).scalar_one()
            return f"Your hospital currently has **{count} published vacancies**."
        count = db.execute(
            text("SELECT count(*) FROM jobs WHERE status='published'")
        ).scalar_one()
        return f"HROS currently has **{count} published vacancies**."

    # Application count
    if intent == "application_count":
        if role == "candidate" and user_id:
            candidate_id = db.execute(
                text("SELECT id FROM candidates WHERE user_id=:uid"),
                {"uid": user_id},
            ).scalar()

            if not candidate_id:
                return "I could not find a candidate profile linked to your account."

            count = db.execute(
                text("SELECT count(*) FROM applications WHERE candidate_id=:cid"),
                {"cid": candidate_id},
            ).scalar_one()
            return f"You have **{count} application records** in HROS."

        if role in {"recruiter", "hr_manager", "admin"} and hospital_id:
            count = db.execute(
                text("""
                    SELECT count(a.id)
                    FROM applications a
                    JOIN jobs j ON j.id = a.job_id
                    WHERE j.hospital_id = :hid
                """),
                {"hid": hospital_id},
            ).scalar_one()
            return f"Your hospital has received **{count} applications**."

        return "I cannot determine the application count for your account."

    # Job search
    if intent == "job_search":'''

if old not in s:
    raise SystemExit("Could not find job-search section. No changes made.")

s = s.replace(old, new, 1)
p.write_text(s, encoding="utf-8")
print("Chatbot count intents added successfully.")
