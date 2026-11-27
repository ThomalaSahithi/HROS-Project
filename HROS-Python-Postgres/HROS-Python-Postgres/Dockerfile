FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_DEFAULT_TIMEOUT=300 PIP_RETRIES=10
WORKDIR /srv/hros
RUN apt-get -o Acquire::ForceIPv4=true -o Acquire::Retries=5 update && apt-get -o Acquire::ForceIPv4=true -o Acquire::Retries=5 install -y --no-install-recommends gcc libpq-dev tesseract-ocr && rm -rf /var/lib/apt/lists/*
COPY pyproject.toml README.md ./
RUN pip install --no-cache-dir "setuptools>=69" wheel
COPY app ./app
COPY migrations ./migrations
COPY alembic.ini ./
RUN pip install --no-cache-dir --no-build-isolation ".[llm]" .
COPY . .
RUN useradd --create-home --uid 10001 hros && mkdir -p /data/private-resumes && chown -R hros:hros /srv/hros /data
USER hros
EXPOSE 8000
CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 8000"]

