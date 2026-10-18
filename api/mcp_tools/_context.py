import contextvars

BOT_CHAT_ID: contextvars.ContextVar[str] = contextvars.ContextVar("comfyreel_bot_chat", default="")
PROJECT: contextvars.ContextVar[str] = contextvars.ContextVar("comfyreel_project", default="")
CLIENT: contextvars.ContextVar[str] = contextvars.ContextVar("comfyreel_client", default="")
