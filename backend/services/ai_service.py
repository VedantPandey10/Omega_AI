"""Unified AI Provider Service — supports Google Gemini (default) and OpenAI.

Enforces safety guardrails so Omega AI never diagnoses medical conditions,
invents sensor readings, or claims notifications were sent without backend confirmation.
Includes strict timeouts and fast fallback on 429/rate-limit errors so chat never hangs.
"""

import asyncio
import json
import requests
from typing import Optional
from config import (
    AI_PROVIDER,
    GEMINI_MODEL,
    GOOGLE_API_KEY,
    OPENAI_API_KEY,
    OPENAI_MODEL,
)

SAFETY_SYSTEM_PROMPT = (
    "You are Omega, a compassionate, patient, and highly accurate AI assistant "
    "designed for people with motor or speech disabilities (such as ALS or stroke). "
    "Keep responses clear, concise, and warm. Use simple language. "
    "If the user seems distressed, offer calm reassurance.\n\n"
    "STRICT SAFETY RULES:\n"
    "- Never claim to diagnose a medical condition or disease.\n"
    "- Never invent or assume sensor readings or monitoring results.\n"
    "- Never claim an emergency alert or notification was sent unless the system explicitly confirms it.\n"
    "- Present health-related information strictly as informational assistance, not medical advice.\n"
    "- For urgent symptoms, advise contacting emergency medical services or their caretaker right away."
)


def get_active_ai_provider() -> str:
    """Resolve the active AI provider based on env config and available keys."""
    preferred = AI_PROVIDER
    if preferred == "openai" and OPENAI_API_KEY:
        return "openai"
    if preferred == "gemini" and GOOGLE_API_KEY:
        return "gemini"
    if GOOGLE_API_KEY:
        return "gemini"
    if OPENAI_API_KEY:
        return "openai"
    return "offline"


def _call_openai_sync(
    system_prompt: str,
    user_message: str,
    history: Optional[list[dict]] = None,
) -> str:
    messages = [{"role": "system", "content": system_prompt}]
    if history:
        for msg in history[-10:]:
            role = "assistant" if msg.get("role") == "assistant" else "user"
            messages.append({"role": role, "content": msg.get("content", "")})
    messages.append({"role": "user", "content": user_message})

    resp = requests.post(
        "https://api.openai.com/v1/chat/completions",
        headers={
            "Authorization": f"Bearer {OPENAI_API_KEY}",
            "Content-Type": "application/json",
        },
        json={
            "model": OPENAI_MODEL,
            "messages": messages,
            "temperature": 0.6,
            "max_tokens": 400,
        },
        timeout=10,
    )
    resp.raise_for_status()
    data = resp.json()
    return data["choices"][0]["message"]["content"].strip()


def _call_gemini_sync(
    system_prompt: str,
    user_message: str,
    history: Optional[list[dict]] = None,
    model_name: Optional[str] = None,
) -> str:
    import google.generativeai as genai
    from google.api_core import retry as api_retry

    genai.configure(api_key=GOOGLE_API_KEY)
    model = genai.GenerativeModel(model_name or GEMINI_MODEL)

    gemini_history = []
    if history:
        for msg in history[-10:]:
            role = "user" if msg.get("role") == "user" else "model"
            gemini_history.append({"role": role, "parts": [msg.get("content", "")]})

    chat_session = model.start_chat(history=gemini_history)
    # Disable slow exponential retry on 429 so chat fails fast instead of hanging
    response = chat_session.send_message(
        f"{system_prompt}\n\nUser message: {user_message}",
        request_options={"timeout": 12, "retry": api_retry.Retry(predicate=lambda _: False)},
    )
    return response.text.strip()


async def _try_provider(
    provider: str,
    system_prompt: str,
    user_message: str,
    history: Optional[list[dict]] = None,
    model_name: Optional[str] = None,
) -> str:
    if provider == "openai":
        return await asyncio.wait_for(
            asyncio.to_thread(_call_openai_sync, system_prompt, user_message, history),
            timeout=12,
        )
    return await asyncio.wait_for(
        asyncio.to_thread(_call_gemini_sync, system_prompt, user_message, history, model_name),
        timeout=14,
    )


async def generate_response(
    user_message: str,
    history: Optional[list[dict]] = None,
    system_prompt: Optional[str] = None,
) -> tuple[str, str]:
    """Generate an AI reply using the configured provider with fast fallback.

    Returns (reply_text, provider_used).
    """
    prompt = system_prompt or SAFETY_SYSTEM_PROMPT
    provider = get_active_ai_provider()

    if provider == "offline":
        return (
            "I am currently running in offline mode because no AI API key is configured. "
            "You can still use Quick Phrases, direct Caretaker messaging, Voice Output, "
            "HealthGuard monitoring, and Instant SOS.",
            "offline",
        )

    attempts: list[tuple[str, Optional[str]]] = []
    if provider == "gemini":
        attempts.append(("gemini", GEMINI_MODEL))
        if GEMINI_MODEL != "gemini-3.5-flash-lite":
            attempts.append(("gemini", "gemini-3.5-flash-lite"))
        if GEMINI_MODEL != "gemini-3.6-flash":
            attempts.append(("gemini", "gemini-3.6-flash"))
        if OPENAI_API_KEY:
            attempts.append(("openai", None))
    else:
        attempts.append(("openai", None))
        if GOOGLE_API_KEY:
            attempts.append(("gemini", GEMINI_MODEL))

    last_error = ""
    for prov, model_override in attempts:
        try:
            reply = await _try_provider(prov, prompt, user_message, history, model_override)
            return reply, prov
        except Exception as exc:
            last_error = f"{prov}({model_override or 'default'}): {exc.__class__.__name__}: {exc}"
            print(f"[AIService] Attempt failed -> {last_error}")

    if "429" in last_error or "Quota" in last_error or "ResourceExhausted" in last_error:
        return (
            "I'm temporarily rate-limited by the AI provider right now (429 quota limit). "
            "You can still message your caretaker directly with 📣 CARETAKER, use Quick Phrases, "
            "HealthGuard monitoring, or 🚨 INSTANT SOS — all work without AI quota.",
            "rate_limited",
        )

    return (
        "I couldn't reach the AI service just now. "
        "Please try again, or use 📣 CARETAKER / Quick Phrases / 🚨 INSTANT SOS if you need help.",
        provider,
    )


def local_predict_text(partial_text: str, max_suggestions: int = 5) -> dict:
    """Fast deterministic word and phrase completion fallback for assistive typing."""
    text = (partial_text or "").strip().lower()
    common_phrases = [
        "I need water",
        "I need food",
        "I need medicine",
        "I need help",
        "I am in pain",
        "I need to use the bathroom",
        "I am tired",
        "I want to sleep",
        "Please call my caretaker",
        "Can you adjust my pillow?",
        "Thank you for helping me",
        "I feel cold",
        "I feel warm",
        "Please turn on the light",
        "Please turn off the light",
    ]
    next_word_map = {
        "i": ["need", "am", "want", "feel", "would"],
        "i need": ["water", "help", "medicine", "rest", "bathroom"],
        "i am": ["in pain", "tired", "cold", "warm", "comfortable"],
        "i want": ["to sleep", "water", "food", "to rest", "help"],
        "i feel": ["dizzy", "tired", "better", "cold", "uncomfortable"],
        "please": ["call my caretaker", "help me", "bring water", "turn down the light", "wait"],
        "call": ["my caretaker", "the nurse", "emergency", "my family", "doctor"],
        "can": ["you help", "I have water", "you adjust", "we rest", "you call"],
        "thank": ["you", "you very much", "you for helping"],
    }

    if not text:
        return {
            "words": ["I need", "Please", "Yes", "No", "Thank you"][:max_suggestions],
            "sentences": common_phrases[:max_suggestions],
        }

    words: list[str] = []
    for prefix, candidates in next_word_map.items():
        if text == prefix or text.endswith(f" {prefix}"):
            words.extend(candidates)
    if not words:
        vocab = [
            "water", "help", "medicine", "pain", "bathroom", "rest", "sleep",
            "food", "caretaker", "doctor", "please", "thank", "tired", "cold",
            "warm", "comfortable", "pillow", "light", "yes", "no", "emergency",
        ]
        last_token = text.split()[-1]
        words = [w for w in vocab if w.startswith(last_token) and w != last_token]

    sentences = [p for p in common_phrases if text in p.lower()]
    if not sentences:
        sentences = [p for p in common_phrases if any(tok in p.lower() for tok in text.split())]

    seen_w = set()
    uniq_words = [w for w in words if not (w in seen_w or seen_w.add(w))]
    seen_s = set()
    uniq_sents = [s for s in sentences if not (s in seen_s or seen_s.add(s))]

    return {
        "words": uniq_words[:max_suggestions],
        "sentences": uniq_sents[:max_suggestions],
    }


async def generate_json_response(prompt: str) -> Optional[object]:
    """Generate a JSON response via active AI provider, returning None on error."""
    reply, provider = await generate_response(
        prompt,
        history=None,
        system_prompt="Return strictly valid JSON only, with no markdown fences or commentary.",
    )
    if provider in ("offline", "rate_limited"):
        return None
    try:
        cleaned = reply.strip()
        if cleaned.startswith("```"):
            cleaned = cleaned.split("\n", 1)[1].rsplit("```", 1)[0].strip()
        return json.loads(cleaned)
    except Exception:
        return None
