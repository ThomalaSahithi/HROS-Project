"""Reset an HR manager password securely."""

from getpass import getpass

from sqlalchemy import create_engine, text
from app.core.auth import hash_password
from app.core.config import settings

HR_EMAIL = input("Enter HR manager email: ").strip()
NEW_PASSWORD = getpass("Enter new password: ")

if not HR_EMAIL or not NEW_PASSWORD:
    raise ValueError("Email and password are required.")

engine = create_engine(settings.database_url)

with engine.begin() as connection:
    hashed = hash_password(NEW_PASSWORD)

    result = connection.execute(
        text(
            "UPDATE user_credentials "
            "SET password_hash=:pw "
            "WHERE lower(email)=lower(:email) "
            "RETURNING email"
        ),
        {"pw": hashed, "email": HR_EMAIL},
    )

    row = result.mappings().first()

    if row:
        print("Password reset successfully for:", row["email"])
    else:
        print("No matching user found.")