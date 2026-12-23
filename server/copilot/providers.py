"""LLM provider clients for Gemini, Grok (xAI), and local Ollama."""
from __future__ import annotations

import os
from typing import Any, Dict, List, Optional

import httpx


class ProviderHttpError(RuntimeError):
    """HTTP or transport failure from a Copilot LLM provider (key-safe)."""

    def __init__(
        self,
        provider: str,
        status_code: Optional[int],
        message: str,
        retry_after_seconds: Optional[float] = None,
    ) -> None:
        super().__init__(message)
        self.provider = provider
        self.status_code = status_code
        self.retry_after_seconds = retry_after_seconds


def _parse_retry_after(headers: httpx.Headers) -> Optional[float]:
    raw = headers.get("retry-after") or headers.get("Retry-After")
    if not raw:
        return None
    try:
        val = float(raw.strip())
        return val if val > 0 else None
    except ValueError:
        return None


def _check_fake_429(provider: str) -> None:
    fake = os.environ.get("COPILOT_FAKE_429", "")
    targets = {p.strip().lower() for p in fake.split(",") if p.strip()}
    if provider.lower() in targets:
        raise ProviderHttpError(
            provider=provider,
            status_code=429,
            message=f"{provider} rate-limited (COPILOT_FAKE_429 test hook)",
            retry_after_seconds=30.0,
        )


def has_provider_key(provider: str) -> bool:
    if provider == "gemini":
        return bool(os.environ.get("GEMINI_API_KEY", "").strip())
    if provider == "gemini_backup":
        return bool(os.environ.get("GEMINI_API_KEY", "").strip()) and bool(
            os.environ.get("COPILOT_GEMINI_BACKUP_MODEL", "").strip()
        )
    if provider == "grok":
        return bool(os.environ.get("XAI_API_KEY", "").strip())
    if provider == "ollama":
        return True
    return False


def get_provider_model(provider: str, default_model: str = "") -> str:
    if provider == "gemini":
        return os.environ.get("COPILOT_GEMINI_MODEL", "").strip() or default_model or "gemini-3.5-flash-lite"
    if provider == "gemini_backup":
        return os.environ.get("COPILOT_GEMINI_BACKUP_MODEL", "").strip() or default_model
    if provider == "grok":
        return os.environ.get("COPILOT_GROK_MODEL", "").strip() or default_model or "grok-3-mini"
    if provider == "ollama":
        return os.environ.get("COPILOT_OLLAMA_MODEL", "").strip() or default_model or "qwen2.5:3b"
    return default_model


class BaseCopilotProvider:
    name: str = "base"

    async def complete(
        self,
        messages: List[Dict[str, str]],
        max_output_tokens: int = 400,
        temperature: float = 0.2,
        system_prompt: str = "",
    ) -> Dict[str, Any]:
        raise NotImplementedError


class GeminiProvider(BaseCopilotProvider):
    def __init__(
        self,
        name: str = "gemini",
        model_env_var: str = "COPILOT_GEMINI_MODEL",
        default_model: str = "gemini-3.5-flash-lite",
    ) -> None:
        self.name = name
        self.model_env_var = model_env_var
        self.default_model = default_model

    async def complete(
        self,
        messages: List[Dict[str, str]],
        max_output_tokens: int = 400,
        temperature: float = 0.2,
        system_prompt: str = "",
    ) -> Dict[str, Any]:
        _check_fake_429(self.name)
        api_key = os.environ.get("GEMINI_API_KEY", "").strip()
        if not api_key:
            raise ProviderHttpError(self.name, 401, f"{self.name}: GEMINI_API_KEY is not set")

        model = os.environ.get(self.model_env_var, "").strip() or self.default_model
        if not model:
            raise ProviderHttpError(self.name, 400, f"{self.name}: no model configured")
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        contents = []
        for m in messages:
            role = "model" if m.get("role") == "assistant" else "user"
            contents.append({"role": role, "parts": [{"text": str(m.get("content", ""))}]})

        body: Dict[str, Any] = {
            "contents": contents,
            "generationConfig": {
                "maxOutputTokens": int(max_output_tokens),
                "temperature": float(temperature),
            },
        }
        if system_prompt:
            body["systemInstruction"] = {"parts": [{"text": system_prompt}]}

        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.post(
                    url,
                    headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
                    json=body,
                )
        except httpx.TimeoutException:
            raise ProviderHttpError(self.name, None, "Gemini request timed out after 20s")
        except httpx.RequestError as exc:
            raise ProviderHttpError(self.name, None, f"Gemini network error: {type(exc).__name__}")

        if resp.status_code >= 400:
            retry_after = _parse_retry_after(resp.headers)
            raise ProviderHttpError(
                self.name,
                resp.status_code,
                f"Gemini HTTP {resp.status_code}",
                retry_after_seconds=retry_after,
            )

        data = resp.json()
        candidates = data.get("candidates") or []
        parts = ((candidates[0].get("content") or {}).get("parts") or []) if candidates else []
        text = "".join(str(p.get("text", "")) for p in parts).strip()
        if not text:
            raise ProviderHttpError(self.name, 502, "Gemini returned an empty response")
        usage_meta = data.get("usageMetadata") or {}
        usage = {
            "input_tokens": int(usage_meta.get("promptTokenCount") or 0),
            "output_tokens": int(usage_meta.get("candidatesTokenCount") or 0),
            "total_tokens": int(usage_meta.get("totalTokenCount") or 0),
        }
        return {"text": text, "provider": self.name, "model": model, "usage": usage}


class GrokProvider(BaseCopilotProvider):
    name = "grok"

    async def complete(
        self,
        messages: List[Dict[str, str]],
        max_output_tokens: int = 400,
        temperature: float = 0.2,
        system_prompt: str = "",
    ) -> Dict[str, Any]:
        _check_fake_429(self.name)
        api_key = os.environ.get("XAI_API_KEY", "").strip()
        if not api_key:
            raise ProviderHttpError(self.name, 401, "Grok: XAI_API_KEY is not set")

        model = get_provider_model(self.name)
        url = os.environ.get("XAI_BASE_URL", "https://api.x.ai/v1").rstrip("/") + "/chat/completions"
        full_messages: List[Dict[str, str]] = []
        if system_prompt:
            full_messages.append({"role": "system", "content": system_prompt})
        for m in messages:
            full_messages.append({"role": str(m.get("role", "user")), "content": str(m.get("content", ""))})

        body = {
            "model": model,
            "messages": full_messages,
            "max_tokens": int(max_output_tokens),
            "temperature": float(temperature),
        }

        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.post(
                    url,
                    headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                    json=body,
                )
        except httpx.TimeoutException:
            raise ProviderHttpError(self.name, None, "Grok request timed out after 20s")
        except httpx.RequestError as exc:
            raise ProviderHttpError(self.name, None, f"Grok network error: {type(exc).__name__}")

        if resp.status_code >= 400:
            retry_after = _parse_retry_after(resp.headers)
            reason = f"Grok HTTP {resp.status_code}"
            if resp.status_code in (401, 402, 403):
                reason = f"Grok: no credits or invalid API key (HTTP {resp.status_code})"
            raise ProviderHttpError(self.name, resp.status_code, reason, retry_after_seconds=retry_after)

        data = resp.json()
        choices = data.get("choices") or []
        text = str(((choices[0].get("message") or {}).get("content") or "")).strip() if choices else ""
        if not text:
            raise ProviderHttpError(self.name, 502, "Grok returned an empty response")
        usage_raw = data.get("usage") or {}
        usage = {
            "input_tokens": int(usage_raw.get("prompt_tokens") or 0),
            "output_tokens": int(usage_raw.get("completion_tokens") or 0),
            "total_tokens": int(usage_raw.get("total_tokens") or 0),
        }
        return {"text": text, "provider": self.name, "model": model, "usage": usage}


class OllamaProvider(BaseCopilotProvider):
    name = "ollama"

    async def complete(
        self,
        messages: List[Dict[str, str]],
        max_output_tokens: int = 400,
        temperature: float = 0.2,
        system_prompt: str = "",
    ) -> Dict[str, Any]:
        _check_fake_429(self.name)
        base_url = os.environ.get("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
        model = get_provider_model(self.name)
        full_messages: List[Dict[str, str]] = []
        if system_prompt:
            full_messages.append({"role": "system", "content": system_prompt})
        for m in messages:
            full_messages.append({"role": str(m.get("role", "user")), "content": str(m.get("content", ""))})

        body = {
            "model": model,
            "messages": full_messages,
            "stream": False,
            "options": {
                "num_predict": int(max_output_tokens),
                "temperature": float(temperature),
            },
        }

        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.post(f"{base_url}/api/chat", json=body)
        except httpx.TimeoutException:
            raise ProviderHttpError(self.name, None, "Ollama request timed out after 20s")
        except httpx.RequestError as exc:
            raise ProviderHttpError(self.name, None, f"Ollama unreachable: {type(exc).__name__}")

        if resp.status_code >= 400:
            raise ProviderHttpError(self.name, resp.status_code, f"Ollama HTTP {resp.status_code}")

        data = resp.json()
        text = str(((data.get("message") or {}).get("content") or "")).strip()
        if not text:
            raise ProviderHttpError(self.name, 502, "Ollama returned an empty response")
        in_tok = int(data.get("prompt_eval_count") or 0)
        out_tok = int(data.get("eval_count") or 0)
        return {
            "text": text,
            "provider": self.name,
            "model": model,
            "usage": {"input_tokens": in_tok, "output_tokens": out_tok, "total_tokens": in_tok + out_tok},
        }


def build_default_providers() -> Dict[str, BaseCopilotProvider]:
    return {
        "gemini": GeminiProvider(name="gemini", model_env_var="COPILOT_GEMINI_MODEL", default_model="gemini-3.5-flash-lite"),
        "gemini_backup": GeminiProvider(name="gemini_backup", model_env_var="COPILOT_GEMINI_BACKUP_MODEL", default_model=""),
        "ollama": OllamaProvider(),
    }
