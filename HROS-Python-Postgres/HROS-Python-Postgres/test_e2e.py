"""Extended route check for HROS."""
import os
import requests

BASE = "http://localhost:8000"
SESSION = requests.Session()

# Login first
SESSION.post(
    f"{BASE}/login",
    data={
        "email": os.environ["TEST_HR_EMAIL"],
        "password": os.environ["TEST_HR_PASSWORD"],
    },
    allow_redirects=True,
)

routes = [
    "/dashboard", "/recruitment", "/jobs", "/applications",
    "/candidates", "/screening", "/interviews", "/notifications", "/support",
]

print("=== HR ROUTES ===")
for route in routes:
    r = SESSION.get(f"{BASE}{route}", allow_redirects=True)
    icon = "✅" if r.status_code == 200 else f"❌ {r.status_code}"
    print(f"  {icon}  {route}  ({len(r.text)} bytes)")

print("\n=== API ROUTES ===")
api_routes = [
    "/api/v1/notifications",
    "/api/v1/notifications/unread-count",
    "/api/v1/chat/conversations",
    "/api/v1/chat/suggestions",
    "/api/v1/hr/recruitment-funnel",
]
for route in api_routes:
    r = SESSION.get(f"{BASE}{route}")
    icon = "✅" if r.status_code == 200 else f"❌ {r.status_code}"
    print(f"  {icon}  {route}  {r.text[:80] if r.status_code != 200 else ''}")

print("\nDone.")
