from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    app_name: str = "HROS Python API"
    environment: str = "development"
    api_v1_prefix: str = "/api/v1"
    database_url: str 
    jwt_secret: str 
    jwt_algorithm: str = "HS256"
    jwt_issuer: str = "hros-local"
    jwt_audience: str = "hros-api"
    upload_dir: str = "/tmp/hros-private-resumes"
    max_upload_bytes: int = 10 * 1024 * 1024
    max_pdf_pages: int = 30
    worker_poll_seconds: float = 2.0
    worker_lease_seconds: int = 300
    worker_max_attempts: int = 4
    default_embedding_dim: int = 384
    embedding_provider: str = "hashing"
    openai_api_key: str | None = None
    openai_model: str = "gpt-4o-mini"
    # Google Gemini (primary LLM for chatbot)
    gemini_api_key: str | None = None
    google_api_key: str | None = None
    gemini_model: str = "gemini-2.5-flash"
    # Chatbot behaviour
    chat_max_history_messages: int = 10
    chat_enable_suggestions: bool = True
    email_provider: str = "console"
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None
    smtp_from: str = "noreply@example.test"
    email_from_name: str = "HROS Recruitment"
    email_reply_to: str | None = None
    frontend_origin: str = "http://localhost:3000"
    # AI Provider selection: auto | gemini | openai | deterministic
    ai_provider: str = "auto"
    ai_max_tokens: int = 4096
    ai_temperature: float = 0.1
    enable_ai_resume_parse: bool = True
    # Ranking weights (must sum to 1.0)
    ranking_match_weight: float = 0.6
    ranking_screening_weight: float = 0.4
    max_candidates_per_ranking: int = 100

    @staticmethod
    def _clean_secret(value: str | None) -> str | None:
        if not value:
            return None
        cleaned = value.strip().strip('"').strip("'").strip()
        lower = cleaned.lower()
        if (
            not cleaned
            or lower.startswith("your-")
            or lower.startswith("your_")
            or lower == "changeme"
            or "replace-with" in lower
            or "placeholder" in lower
        ):
            return None
        return cleaned

    @property
    def effective_gemini_api_key(self) -> str | None:
        return self._clean_secret(self.gemini_api_key) or self._clean_secret(self.google_api_key)

    @property
    def effective_openai_api_key(self) -> str | None:
        return self._clean_secret(self.openai_api_key)

    @property
    def effective_gemini_model(self) -> str:
        deprecated = {
            "gemini-1.5-flash",
            "gemini-1.5-pro",
            "gemini-pro",
            "gemini-2.0-flash",
            "gemini-2.0-pro",
            "gemini-2.0-flash-thinking",
            "gemini-3.8-flash",
        }
        model = (self.gemini_model or "").strip()
        if not model or model.lower() in deprecated:
            return "gemini-2.5-flash"
        return model

@lru_cache
def get_settings() -> Settings:
    return Settings()

settings = get_settings()
