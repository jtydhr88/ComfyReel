import asyncio
import uuid
from typing import Optional

ASK_TIMEOUT_S = 540.0
RUN_APPROVAL_WAIT_S = 45.0
RUN_APPROVAL_KIND = "run_approval"

_MAX_OPTIONS = 12
_MAX_QUESTIONS = 8


class PendingAsk:
    def __init__(self, chat_id: str, message_id: str, spec: dict) -> None:
        self.id = uuid.uuid4().hex
        self.chat_id = chat_id
        self.message_id = message_id
        self.spec = spec
        self.future: asyncio.Future = asyncio.get_running_loop().create_future()


PENDING: dict[str, PendingAsk] = {}


def _question(raw: dict, where: str) -> dict:
    prompt = str(raw.get("prompt") or "").strip()
    if not prompt:
        raise ValueError(f"{where}prompt is required")
    raw_options = raw.get("options") or []
    if not isinstance(raw_options, list) or len(raw_options) > _MAX_OPTIONS:
        raise ValueError(f"{where}options must be a list of at most {_MAX_OPTIONS} items")
    options = []
    seen_ids: set[str] = set()
    for i, item in enumerate(raw_options):
        if not isinstance(item, dict):
            raise ValueError(f"{where}options[{i}] must be an object")
        oid = str(item.get("id") or "").strip()
        label = str(item.get("label") or "").strip()
        if not oid or not label:
            raise ValueError(f"{where}options[{i}] needs id and label")
        if oid in seen_ids:
            raise ValueError(f"{where}duplicate option id {oid!r}")
        seen_ids.add(oid)
        option = {"id": oid, "label": label}
        if item.get("description"):
            option["description"] = str(item["description"])
        options.append(option)
    allow_other = bool(raw.get("allow_other"))
    if not options and not allow_other:
        raise ValueError(f"{where}needs options or allow_other")
    max_selections = int(raw.get("max_selections") or 1)
    if not 1 <= max_selections <= max(len(options), 1):
        raise ValueError(f"{where}max_selections out of range")
    return {"prompt": prompt, "options": options, "max_selections": max_selections, "allow_other": allow_other}


def validate_spec(args: dict) -> dict:
    if "questions" not in args:
        spec = _question(args, "")
        min_selections = int(args.get("min_selections", 1 if spec["options"] else 0))
        if not 0 <= min_selections <= spec["max_selections"]:
            raise ValueError("min/max_selections out of range")
        return {**spec, "min_selections": min_selections}
    raw = args["questions"]
    if not isinstance(raw, list) or not 1 <= len(raw) <= _MAX_QUESTIONS:
        raise ValueError(f"questions must be a list of 1..{_MAX_QUESTIONS} items")
    questions = []
    for i, item in enumerate(raw):
        if not isinstance(item, dict):
            raise ValueError(f"questions[{i}] must be an object")
        qid = str(item.get("id") or "").strip() or f"q{i + 1}"
        questions.append({"id": qid, **_question(item, f"questions[{i}]."), "required": bool(item.get("required"))})
    if len({q["id"] for q in questions}) < len(questions):
        raise ValueError("duplicate question ids")
    return {"prompt": str(args.get("prompt") or "").strip(), "questions": questions}


def create_ask(chat_id: str, message_id: str, spec: dict) -> PendingAsk:
    ask = PendingAsk(chat_id, message_id, spec)
    PENDING[ask.id] = ask
    return ask


def resolve_ask(ask_id: str, status: str, answer: Optional[dict] = None) -> Optional[PendingAsk]:
    ask = PENDING.pop(ask_id, None)
    if ask is None:
        return None
    if not ask.future.done():
        ask.future.set_result({"status": status, **(answer or {})})
    return ask


def cancel_chat_asks(chat_id: str) -> list[PendingAsk]:
    stale = [a for a in PENDING.values() if a.chat_id == chat_id]
    return [ask for a in stale
            if (ask := resolve_ask(a.id, "cancelled")) is not None]


def _choice(raw: dict, where: str) -> tuple[list[str], str]:
    selected = raw.get("selected") or []
    if not isinstance(selected, list):
        raise ValueError(f"{where}selected must be a list")
    return [str(s) for s in selected], str(raw.get("other_text") or "")


def _check(spec: dict, selected: list[str], other_text: str, minimum: int, where: str) -> None:
    valid_ids = {o["id"] for o in spec["options"]}
    unknown = [s for s in selected if s not in valid_ids]
    if unknown:
        raise ValueError(f"{where}unknown option ids: {unknown}")
    if len(selected) > spec["max_selections"]:
        raise ValueError(f"{where}at most {spec['max_selections']} selections")
    if other_text and not spec["allow_other"]:
        raise ValueError(f"{where}free-text answer is not allowed for this ask")
    if len(selected) < minimum and not other_text:
        raise ValueError(f"{where}at least {minimum} selections")


def parse_answer(spec: dict, body: dict) -> dict:
    if "questions" not in spec:
        selected, other_text = _choice(body, "")
        _check(spec, selected, other_text, spec["min_selections"], "")
        return {"selected": selected, "other_text": other_text}
    answers = body.get("answers")
    if not isinstance(answers, dict):
        raise ValueError("answers must be an object keyed by question id")
    out = {}
    for q in spec["questions"]:
        raw = answers.get(q["id"]) or {}
        if not isinstance(raw, dict):
            raise ValueError(f"{q['id']}: answer must be an object")
        selected, other_text = _choice(raw, f"{q['id']}: ")
        _check(q, selected, other_text, int(q["required"]), f"{q['id']}: ")
        out[q["id"]] = {"selected": selected, "other_text": other_text}
    return {"answers": out}
