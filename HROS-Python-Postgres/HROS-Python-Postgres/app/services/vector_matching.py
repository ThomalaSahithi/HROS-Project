from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services.embeddings import embed_text


def calculate_vector_similarity(
    db: Session,
    application_id,
    requirements: list[dict],
) -> dict | None:
    """Calculate experimental cosine similarity against stored resume embeddings.

    This is a development signal using the configured embedding provider.
    It must not independently determine hiring or ranking decisions.
    """
    requirement_text = " ".join(
        f"{item.get('type', 'skill')}: {item.get('value', '')}"
        for item in requirements
        if item.get("value")
    ).strip()

    if not requirement_text:
        return None

    embedding = embed_text(requirement_text, dimensions=384)
    vector = "[" + ",".join(f"{value:.8f}" for value in embedding) + "]"

    row = db.execute(
        text(
            """
            SELECT
                1 - (embedding <=> CAST(:vector AS vector)) AS similarity,
                embedding_model,
                created_at
            FROM candidate_profile_embeddings
            WHERE application_id = :application_id
            ORDER BY embedding <=> CAST(:vector AS vector), created_at DESC
            LIMIT 1
            """
        ),
        {
            "vector": vector,
            "application_id": application_id,
        },
    ).mappings().first()

    if not row:
        return None

    similarity = float(row["similarity"])

    return {
        "similarity": round(similarity * 100, 2),
        "embedding_model": row["embedding_model"],
        "provider": "hashing",
        "experimental": True,
        "affects_requirements_score": False,
    }