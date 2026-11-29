from .bot_turns import RUNNER

PROMPT = (
    "Compress our conversation so far into a summary that a fresh session can continue from: the user's goals "
    "and preferences, decisions made, canvas node ids and what each holds, workspace files, open tasks and next "
    "steps. Reply with the summary only, in the user's language, and do not call any tools.")


def begin_compact(chat: dict) -> dict:
    return RUNNER.begin_compact(chat, PROMPT)
