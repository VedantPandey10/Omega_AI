import os
import google.generativeai as genai
from config import GOOGLE_API_KEY, GEMINI_MODEL


# Configure Gemini on import
genai.configure(api_key=GOOGLE_API_KEY)
model = genai.GenerativeModel(GEMINI_MODEL)

SYSTEM_PROMPT = (
    "You are Omega, a compassionate, patient, and highly accurate AI assistant "
    "designed for people with motor disabilities such as ALS or stroke. "
    "Keep responses clear, concise, and warm. Use simple language. "
    "If the user seems distressed, offer comforting words. "
    "Always be respectful and supportive."
)


async def generate_response(user_message: str, history: list[dict] | None = None) -> str:
    """Generate an AI response using Gemini.
    
    Args:
        user_message: The user's input text.
        history: Optional conversation history for context.
    
    Returns:
        The AI-generated reply text.
    """
    try:
        gemini_history = []
        if history:
            for msg in history[-10:]:  # Keep last 10 messages for context
                role = "user" if msg.get("role") == "user" else "model"
                gemini_history.append({
                    "role": role,
                    "parts": [msg.get("content", "")]
                })

        chat_session = model.start_chat(history=gemini_history)
        response = chat_session.send_message(
            f"{SYSTEM_PROMPT}\n\nUser message: {user_message}"
        )
        return response.text.strip()
    except Exception as e:
        return f"I'm sorry, I encountered an error: {str(e)}"
