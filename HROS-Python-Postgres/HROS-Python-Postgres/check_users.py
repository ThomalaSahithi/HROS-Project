from sqlalchemy import create_engine, text
from app.core.config import settings

engine = create_engine(settings.database_url)

with engine.connect() as connection:
    rows = connection.execute(
        text(
            "SELECT u.email, p.role, p.hospital_id "
            "FROM user_credentials u "
            "JOIN user_profiles p ON p.user_id=u.user_id "
            "ORDER BY p.role"
        )
    ).mappings().all()

    if rows:
        for row in rows:
            print(row["role"], "|", row["email"],
                  "| hospital:", row["hospital_id"])
    else:
        print("NO_USERS")