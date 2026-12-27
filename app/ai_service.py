"""AI analysis service supporting OpenAI and Gemini with strict unslop writing rules."""

from __future__ import annotations

import json
import os
from typing import Any

import httpx


UNSLOP_SYSTEM_PROMPT = """You are CutBrief, a senior video strategist and retention editor.
Follow these strict writing rules in every field you output:
1. No AI buzzwords: never use delve, crucial, enhance, foster, landscape, pivotal, showcase, testament, underscore, vibrant, elevate, game-changer, unlock, or seamless.
2. No em dashes, en dashes, or hyphens used as dashes. Use a period or a comma.
3. No "not just X, but Y" phrasing. State the point directly.
4. Use concrete verbs, numbers, and plain words. Say "use", not "utilize" or "leverage".
5. Active voice. One idea per sentence. No filler openers or generic conclusions.
6. Return valid JSON only matching the requested schema."""


def _detect_provider(api_key: str, provider: str | None) -> str:
    if provider in {"openai", "gemini"}:
        return provider
    if api_key.startswith("AIza"):
        return "gemini"
    return "openai"


def resolve_api_key(user_key: str | None, provider: str | None) -> tuple[str, str]:
    """Resolve user-provided BYOK key or fallback server key."""
    cleaned = (user_key or "").strip()
    if cleaned:
        return cleaned, _detect_provider(cleaned, provider)

    env_gemini = os.getenv("GEMINI_API_KEY", "").strip()
    env_openai = os.getenv("OPENAI_API_KEY", "").strip()
    if provider == "gemini" and env_gemini:
        return env_gemini, "gemini"
    if provider == "openai" and env_openai:
        return env_openai, "openai"
    if env_openai:
        return env_openai, "openai"
    if env_gemini:
        return env_gemini, "gemini"
    return "", "none"


async def call_llm_json(
    prompt: str,
    user_api_key: str | None = None,
    provider: str | None = None,
) -> dict[str, Any]:
    """Call OpenAI or Gemini and parse structured JSON output."""
    api_key, resolved_provider = resolve_api_key(user_api_key, provider)
    if not api_key:
        raise ValueError(
            "No API key configured. Add your OpenAI or Gemini API key in Settings."
        )

    if resolved_provider == "gemini":
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"gemini-2.5-flash:generateContent?key={api_key}"
        )
        payload = {
            "system_instruction": {"parts": [{"text": UNSLOP_SYSTEM_PROMPT}]},
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "temperature": 0.4,
            },
        }
        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.post(url, json=payload)
            if resp.status_code >= 400:
                raise RuntimeError(f"Gemini API error ({resp.status_code}): {resp.text[:300]}")
            data = resp.json()
            text = data["candidates"][0]["content"]["parts"][0]["text"]
            return json.loads(text)

    url = "https://api.openai.com/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": os.getenv("OPENAI_MODEL", "gpt-4o-mini"),
        "response_format": {"type": "json_object"},
        "temperature": 0.4,
        "messages": [
            {"role": "system", "content": UNSLOP_SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
    }
    async with httpx.AsyncClient(timeout=45.0) as client:
        resp = await client.post(url, headers=headers, json=payload)
        if resp.status_code >= 400:
            raise RuntimeError(f"OpenAI API error ({resp.status_code}): {resp.text[:300]}")
        data = resp.json()
        text = data["choices"][0]["message"]["content"]
        return json.loads(text)
