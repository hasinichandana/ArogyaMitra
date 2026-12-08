"""Centralized Groq Cloud LLM service with structured JSON, retries, and error handling."""

import json
import logging
import re
import time
from typing import Any, Dict, List, Optional

import httpx
from fastapi import status

from app.core.config import get_settings
from app.utils.responses import AppError

logger = logging.getLogger(__name__)

WELLNESS_SAFETY_RULE = (
    "Safety policy: Provide general fitness, nutrition, and wellness guidance only. "
    "Do not diagnose diseases, prescribe medications, or claim to replace medical professionals."
)


class GroqServiceError(AppError):
    """Raised when Groq API calls fail or configuration is missing."""


class GroqService:
    """Centralized HTTP client for Groq OpenAI-compatible Chat Completions API."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        model: Optional[str] = None,
        base_url: Optional[str] = None,
        timeout_seconds: Optional[float] = None,
        max_retries: Optional[int] = None,
    ) -> None:
        settings = get_settings()
        self.api_key = api_key if api_key is not None else settings.GROQ_API_KEY
        self.model = model or settings.GROQ_MODEL
        self.base_url = (base_url or settings.GROQ_BASE_URL).rstrip("/")
        self.timeout_seconds = timeout_seconds or settings.GROQ_TIMEOUT_SECONDS
        self.max_retries = max_retries if max_retries is not None else settings.GROQ_MAX_RETRIES

    def _ensure_configured(self) -> None:
        if not self.api_key or not self.api_key.strip():
            raise GroqServiceError(
                message="AI service is not configured. Please set GROQ_API_KEY in environment variables.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                errors={"ai": "Missing GROQ_API_KEY"},
            )

    def _post_chat_completion(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        self._ensure_configured()
        url = f"{self.base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

        last_error: Optional[Exception] = None
        is_vision_request = any(
            isinstance(msg.get("content"), list)
            and any(isinstance(part, dict) and part.get("type") == "image_url" for part in msg["content"])
            for msg in payload.get("messages", [])
            if isinstance(msg, dict)
        )
        fallback_models = [] if is_vision_request else ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]
        tried_fallback = False

        for attempt in range(self.max_retries + 2):
            try:
                with httpx.Client(timeout=self.timeout_seconds) as client:
                    response = client.post(url, headers=headers, json=payload)

                if response.status_code == 404 and not tried_fallback and fallback_models:
                    tried_fallback = True
                    current_model = payload.get("model")
                    next_model = next((m for m in fallback_models if m != current_model), None)
                    if next_model:
                        logger.warning(
                            "Groq model '%s' returned 404; falling back to '%s'",
                            current_model,
                            next_model,
                        )
                        payload["model"] = next_model
                        continue

                if response.status_code == 429:
                    retry_after = float(response.headers.get("Retry-After", min(2 ** attempt, 5)))
                    if attempt < self.max_retries:
                        time.sleep(min(retry_after, 5.0))
                        continue
                    raise GroqServiceError(
                        message="AI provider rate limit reached. Please retry shortly.",
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        errors={"ai": "Groq API rate limit exceeded"},
                    )

                if response.status_code in {500, 502, 503, 504} and attempt < self.max_retries:
                    time.sleep(min(1.5 * (attempt + 1), 4.0))
                    continue

                if response.status_code == 400 and "response_format" in payload and attempt < self.max_retries:
                    logger.warning("Groq strict json_object validation returned 400; retrying without response_format.")
                    payload = dict(payload)
                    payload.pop("response_format", None)
                    continue

                if response.status_code >= 400:
                    logger.error("Groq API error status=%s", response.status_code)
                    raise GroqServiceError(
                        message="Failed to generate AI response from provider.",
                        status_code=status.HTTP_502_BAD_GATEWAY,
                        errors={"ai": f"Upstream status {response.status_code}"},
                    )

                data = response.json()
                choices = data.get("choices") or []
                if not choices or not choices[0].get("message", {}).get("content"):
                    raise GroqServiceError(
                        message="AI provider returned an empty response.",
                        status_code=status.HTTP_502_BAD_GATEWAY,
                        errors={"ai": "Empty completion"},
                    )
                return data

            except httpx.TimeoutException as exc:
                last_error = exc
                if attempt < self.max_retries:
                    time.sleep(1.0)
                    continue
                raise GroqServiceError(
                    message="AI service timed out. Please try again.",
                    status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                    errors={"ai": "Request timed out"},
                ) from exc
            except httpx.RequestError as exc:
                last_error = exc
                if attempt < self.max_retries:
                    time.sleep(1.0)
                    continue
                raise GroqServiceError(
                    message="Unable to reach AI service. Please try again later.",
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    errors={"ai": "Connection error"},
                ) from exc

        raise GroqServiceError(
            message="AI generation failed after retries.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            errors={"ai": str(last_error) if last_error else "Unknown error"},
        )

    def generate_text_with_meta(
        self,
        system_prompt: str,
        messages: List[Dict[str, str]],
        temperature: float = 0.5,
        max_tokens: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Generate a plain-text response from Groq and report completeness metadata."""
        settings = get_settings()
        token_limit = max_tokens if max_tokens is not None else settings.GROQ_CHAT_MAX_TOKENS
        full_system = f"{system_prompt.strip()}\n\n{WELLNESS_SAFETY_RULE}"
        conversation_messages = [{"role": "system", "content": full_system}, *messages]

        payload = {
            "model": self.model,
            "messages": conversation_messages,
            "temperature": temperature,
            "max_completion_tokens": token_limit,
        }
        data = self._post_chat_completion(payload)
        choice = data["choices"][0]
        content = str(choice["message"]["content"]).strip()
        finish_reason = choice.get("finish_reason")
        is_incomplete = False

        if finish_reason == "length":
            logger.warning(
                "Groq chat completion hit length limit (usage=%s); requesting continuation.",
                data.get("usage"),
            )
            cont_payload = {
                "model": payload["model"],
                "messages": [
                    *conversation_messages,
                    {"role": "assistant", "content": content},
                    {
                        "role": "user",
                        "content": (
                            "Continue directly from where you stopped and finish the remaining answer "
                            "cleanly without repeating earlier points."
                        ),
                    },
                ],
                "temperature": temperature,
                "max_completion_tokens": token_limit,
            }
            cont_data = self._post_chat_completion(cont_payload)
            cont_choice = cont_data["choices"][0]
            cont_text = str(cont_choice["message"]["content"]).strip()
            if cont_text:
                separator = "" if content.endswith((" ", "\n")) else " "
                content = f"{content}{separator}{cont_text}".strip()
            finish_reason = cont_choice.get("finish_reason")
            if finish_reason == "length":
                logger.warning("Groq continuation also reached max_completion_tokens.")
                is_incomplete = True

        return {
            "content": content,
            "finish_reason": finish_reason or "stop",
            "is_incomplete": is_incomplete,
        }

    def generate_text(
        self,
        system_prompt: str,
        messages: List[Dict[str, str]],
        temperature: float = 0.5,
        max_tokens: Optional[int] = None,
    ) -> str:
        """Generate a complete plain-text response from Groq with finish_reason handling."""
        return self.generate_text_with_meta(
            system_prompt=system_prompt,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
        )["content"]

    @staticmethod
    def _extract_json(raw_text: str) -> Dict[str, Any]:
        cleaned = raw_text.strip()
        if cleaned.startswith("```"):
            cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
            cleaned = re.sub(r"\s*```$", "", cleaned)
        try:
            parsed = json.loads(cleaned)
        except json.JSONDecodeError:
            match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
            if not match:
                raise GroqServiceError(
                    message="AI returned an invalid structured response.",
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    errors={"ai": "Malformed JSON output"},
                )
            try:
                parsed = json.loads(match.group(0))
            except json.JSONDecodeError as exc:
                raise GroqServiceError(
                    message="AI returned unparseable JSON output.",
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    errors={"ai": "Malformed JSON output"},
                ) from exc

        if not isinstance(parsed, dict):
            raise GroqServiceError(
                message="AI structured response must be a JSON object.",
                status_code=status.HTTP_502_BAD_GATEWAY,
                errors={"ai": "Expected JSON object"},
            )
        return parsed

    def generate_json(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.3,
        max_tokens: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Generate and validate a structured JSON object response from Groq."""
        settings = get_settings()
        token_limit = max_tokens if max_tokens is not None else settings.GROQ_JSON_MAX_TOKENS
        full_system = (
            f"{system_prompt.strip()}\n\n{WELLNESS_SAFETY_RULE}\n"
            "You MUST respond with valid JSON only, without extra commentary."
        )
        payload = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": full_system},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": temperature,
            "max_completion_tokens": token_limit,
            "response_format": {"type": "json_object"},
        }
        data = self._post_chat_completion(payload)
        choice = data["choices"][0]
        if choice.get("finish_reason") == "length":
            logger.warning("Groq JSON output hit length limit; retrying with higher token budget.")
            payload["max_completion_tokens"] = min(max(token_limit + 1536, 4096), 6000)
            data = self._post_chat_completion(payload)
            choice = data["choices"][0]
        content = str(choice["message"]["content"])
        return self._extract_json(content)


def get_groq_service() -> GroqService:
    """Dependency / helper returning a GroqService instance."""
    return GroqService()
