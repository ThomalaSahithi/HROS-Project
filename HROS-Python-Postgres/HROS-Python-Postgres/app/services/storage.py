from pathlib import Path
from uuid import UUID
import hashlib
from app.core.config import settings

class LocalPrivateStorage:
    """Development-only private filesystem adapter. Replace with private S3-compatible storage for prod."""
    def __init__(self):
        self.root = Path(settings.upload_dir).resolve(); self.root.mkdir(parents=True, exist_ok=True)
    def save(self, hospital_id: UUID, resume_id: UUID, filename: str, content: bytes) -> tuple[str,str]:
        key = f"{hospital_id}/{resume_id}{Path(filename).suffix.lower()}"
        target = (self.root / key).resolve()
        if self.root not in target.parents: raise ValueError("Invalid storage key")
        target.parent.mkdir(parents=True, exist_ok=True); target.write_bytes(content)
        return key, hashlib.sha256(content).hexdigest()
    def open(self, key: str) -> Path:
        p=(self.root/key).resolve()
        if self.root not in p.parents or not p.is_file(): raise FileNotFoundError("Private resume object not found")
        return p
storage = LocalPrivateStorage()
