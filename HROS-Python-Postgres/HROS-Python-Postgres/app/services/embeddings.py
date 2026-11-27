import hashlib, math, re
from app.core.config import settings

def embed_text(text: str, dimensions: int | None = None) -> list[float]:
    """Dependency-free deterministic fallback embedding for development, not semantic production quality."""
    n=dimensions or settings.default_embedding_dim
    vector=[0.0]*n
    tokens=re.findall(r"[a-z0-9+#.]+", text.lower())
    for token in tokens:
        digest=hashlib.sha256(token.encode()).digest()
        index=int.from_bytes(digest[:4],"big")%n
        vector[index]+=1.0 if digest[4] % 2 else -1.0
    norm=math.sqrt(sum(x*x for x in vector)) or 1.0
    return [x/norm for x in vector]
