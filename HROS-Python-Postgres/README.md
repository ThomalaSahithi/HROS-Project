# HROS Python + PostgreSQL Backend

This folder contains the **Python FastAPI + PostgreSQL (`pgvector`) backend** and background worker for **HROS (Hospital Recruitment Operating System)** inside [`HROS-Python-Postgres/`](./HROS-Python-Postgres/).

## Quick Start

```bash
cd HROS-Python-Postgres
cp ../../.env.example .env
docker compose up --build
```

Or run locally:

```bash
cd HROS-Python-Postgres
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -e '.[dev]'
alembic upgrade head
uvicorn app.main:app --reload
python -m app.workers.runner
```

- **Swagger UI:** `http://localhost:8000/docs`
- **Health Check:** `http://localhost:8000/health`

See the full backend documentation in [`HROS-Python-Postgres/README.md`](./HROS-Python-Postgres/README.md).
