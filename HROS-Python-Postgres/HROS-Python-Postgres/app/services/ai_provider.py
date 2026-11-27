"""
AI Provider abstraction layer for HROS.

Supports Gemini (primary), OpenAI (secondary), and a Deterministic fallback.
All providers implement the AIProvider protocol with a uniform `complete()` method.
"""
from __future__ import annotations

import json
import logging
import time
import uuid
from abc import ABC, abstractmethod
from typing import Any

from tenacity import (
    retry,
    retry_if_exception_type,
    stop_after_attempt,
    wait_exponential,
    before_sleep_log,
)

from app.core.config import settings

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Base protocol
# ---------------------------------------------------------------------------

class AIProvider(ABC):
    """Abstract base for all LLM provider wrappers."""

    @property
    @abstractmethod
    def provider_name(self) -> str: ...

    @property
    @abstractmethod
    def model_name(self) -> str: ...

    @abstractmethod
    def complete(
        self,
        prompt: str,
        system: str = "",
        response_format: str = "json",
    ) -> dict[str, Any]:
        """
        Send *prompt* to the model and return a parsed JSON dict.

        Args:
            prompt: The user-facing prompt text.
            system: Optional system/instruction text.
            response_format: "json" (default) or "text".

        Returns:
            Parsed dict on success; raises on unrecoverable error.
        """
        ...


# ---------------------------------------------------------------------------
# Gemini provider
# ---------------------------------------------------------------------------


class GeminiProvider(AIProvider):
    """Uses the current Google Gen AI SDK."""

    def __init__(self) -> None:
        from google import genai
        from google.genai import types

        api_key = settings.effective_gemini_api_key
        if not api_key:
            raise ValueError("GEMINI_API_KEY is not configured")

        try:
            self._client = genai.Client(
                api_key=api_key,
                http_options=types.HttpOptions(timeout=12000),
            )
        except Exception:
            self._client = genai.Client(api_key=api_key)

        self._model_id = settings.effective_gemini_model

    @property
    def provider_name(self) -> str:
        return "gemini"

    @property
    def model_name(self) -> str:
        return self._model_id

    @retry(
        retry=retry_if_exception_type((TimeoutError, ConnectionError)),
        stop=stop_after_attempt(2),
        wait=wait_exponential(multiplier=1, min=1, max=2),
        before_sleep=before_sleep_log(logger, logging.WARNING),
        reraise=True,
    )
    def complete(
        self,
        prompt: str,
        system: str = "",
        response_format: str = "json",
    ) -> dict[str, Any]:
        full_prompt = f"{system}\n\n{prompt}" if system else prompt

        if response_format == "json":
            full_prompt += (
                "\n\nRespond ONLY with valid JSON. "
                "No markdown fences, no explanatory text."
            )

        response = self._client.models.generate_content(
            model=self._model_id,
            contents=full_prompt,
        )

        raw = (response.text or "").strip()
        if not raw:
            raise ValueError("Gemini returned an empty response")

        return _parse_json_response(raw) if response_format == "json" else {"text": raw}


# ---------------------------------------------------------------------------
# OpenAI provider
# ---------------------------------------------------------------------------

class OpenAIProvider(AIProvider):
    """Uses OpenAI Chat Completions REST API via httpx."""

    def __init__(self) -> None:
        api_key = settings.effective_openai_api_key
        if not api_key:
            raise ValueError("OPENAI_API_KEY is not configured")
        self._api_key = api_key
        self._model_id = (settings.openai_model or "gpt-4o-mini").strip() or "gpt-4o-mini"

    @property
    def provider_name(self) -> str:
        return "openai"

    @property
    def model_name(self) -> str:
        return self._model_id

    def complete(
        self,
        prompt: str,
        system: str = "",
        response_format: str = "json",
    ) -> dict[str, Any]:
        import httpx

        messages: list[dict[str, str]] = []
        if system:
            messages.append({"role": "system", "content": system})
        user_prompt = prompt
        if response_format == "json":
            user_prompt += "\n\nRespond ONLY with valid JSON. No markdown fences, no explanatory text."
        messages.append({"role": "user", "content": user_prompt})

        payload: dict[str, Any] = {"model": self._model_id, "messages": messages}
        lower_model = self._model_id.lower()
        if lower_model.startswith(("o1", "o3", "o4", "gpt-5")):
            payload["max_completion_tokens"] = settings.ai_max_tokens
        else:
            payload["max_tokens"] = settings.ai_max_tokens
            payload["temperature"] = settings.ai_temperature

        response = httpx.post(
            "https://api.openai.com/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {self._api_key}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=35.0,
        )
        response.raise_for_status()
        data = response.json()
        raw = (data["choices"][0]["message"]["content"] or "").strip()
        if not raw:
            raise ValueError("OpenAI returned an empty response")
        return _parse_json_response(raw) if response_format == "json" else {"text": raw}


# ---------------------------------------------------------------------------
# Deterministic fallback provider
# ---------------------------------------------------------------------------

class DeterministicProvider(AIProvider):
    """
    No-API fallback.  Returns structured empty responses so callers never
    crash when no API key is configured.
    """

    @property
    def provider_name(self) -> str:
        return "deterministic"

    @property
    def model_name(self) -> str:
        return "none"

    def complete(
        self,
        prompt: str,
        system: str = "",
        response_format: str = "json",
    ) -> dict[str, Any]:
        logger.debug("DeterministicProvider: returning empty structured response (no API key configured).")
        return {
            "_provider": "deterministic",
            "_note": "No AI API key configured. Configure GEMINI_API_KEY or OPENAI_API_KEY.",
        }


# ---------------------------------------------------------------------------
# Factory
# ---------------------------------------------------------------------------

def get_ai_provider() -> AIProvider:
    """
    Return the best available provider based on AI_PROVIDER setting and
    configured API keys.
    """
    setting = (settings.ai_provider or "auto").strip().lower()

    if setting == "deterministic":
        logger.info("AI_PROVIDER=deterministic — using DeterministicProvider.")
        return DeterministicProvider()

    order = ["openai", "gemini"] if setting == "openai" else ["gemini", "openai"]
    for name in order:
        if name == "gemini" and settings.effective_gemini_api_key:
            try:
                provider = GeminiProvider()
                logger.info("AI provider selected: Gemini (%s)", provider.model_name)
                return provider
            except Exception as exc:
                logger.warning("GeminiProvider init failed (%s); trying next provider.", exc)
        if name == "openai" and settings.effective_openai_api_key:
            try:
                provider = OpenAIProvider()
                logger.info("AI provider selected: OpenAI (%s)", provider.model_name)
                return provider
            except Exception as exc:
                logger.warning("OpenAIProvider init failed (%s); trying next provider.", exc)

    logger.info("No AI provider available (setting=%s). Using DeterministicProvider.", setting)
    return DeterministicProvider()


# ---------------------------------------------------------------------------
# JSON parsing helper
# ---------------------------------------------------------------------------

def _parse_json_response(raw: str) -> dict[str, Any]:
    """Strip markdown fences and parse JSON from an LLM response."""
    text = raw.strip()
    # Remove ```json ... ``` or ``` ... ``` fences
    if text.startswith("```"):
        lines = text.splitlines()
        # Drop first and last fence line
        inner = lines[1:] if lines[0].startswith("```") else lines
        if inner and inner[-1].strip() == "```":
            inner = inner[:-1]
        text = "\n".join(inner).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        logger.warning("JSON parse failed: %s — raw: %.200s", exc, raw)
        return {"_raw": raw, "_parse_error": str(exc)}


# ---------------------------------------------------------------------------
# DB logging helper
# ---------------------------------------------------------------------------

def ai_log_to_db(
    db,
    *,
    operation: str,
    entity_type: str | None = None,
    entity_id: str | None = None,
    hospital_id: str | None = None,
    provider_name: str = "unknown",
    model: str | None = None,
    tokens_in: int | None = None,
    tokens_out: int | None = None,
    latency_ms: int | None = None,
    success: bool = True,
    error_code: str | None = None,
) -> None:
    """
    Insert a row into ai_processing_logs.
    Silently ignores errors so a logging failure never crashes the caller.
    """
    try:
        from sqlalchemy import text  # local import to avoid circular deps

        db.execute(
            text(
                """
                INSERT INTO ai_processing_logs
                    (id, provider, model_version, operation, entity_type, entity_id,
                     hospital_id, input_tokens, output_tokens, latency_ms,
                     success, error_code, created_at)
                VALUES
                    (:id, :provider, :model_version, :operation, :entity_type, :entity_id,
                     :hospital_id, :input_tokens, :output_tokens, :latency_ms,
                     :success, :error_code, now())
                """
            ),
            {
                "id": str(uuid.uuid4()),
                "provider": provider_name,
                "model_version": model,
                "operation": operation,
                "entity_type": entity_type,
                "entity_id": str(entity_id) if entity_id else None,
                "hospital_id": str(hospital_id) if hospital_id else None,
                "input_tokens": tokens_in,
                "output_tokens": tokens_out,
                "latency_ms": latency_ms,
                "success": success,
                "error_code": error_code,
            },
        )
        db.commit()
    except Exception as exc:
        logger.warning("ai_log_to_db failed (non-fatal): %s", exc)
