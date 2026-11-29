from __future__ import annotations

import json
from pathlib import Path

from conftest import wait_bot_done

from ComfyReel.bot.errors import MESSAGES, coded
from ComfyReel.bot.providers import ProviderStatus, TurnResult

LOCALES = Path(__file__).resolve().parent.parent / "src" / "locales"


def test_every_kit_error_code_has_a_text_in_both_languages():
    for lang in ("zh", "en"):
        texts = {k: v for f in sorted(LOCALES.glob(f"*/{lang}.json")) for k, v in json.loads(f.read_text(encoding="utf-8")).items()}
        missing = sorted(code for code in MESSAGES if f"bot.error.{code}" not in texts)
        assert not missing, f"{lang}: {missing}"


async def test_a_coded_turn_error_reaches_the_notice_and_turn_done(bot_client, fake_provider):
    fake_provider.result = TurnResult(error=coded("dsh_no_account_model"))
    chat = (await (await bot_client.post("/comfyreel/bot/chats", json={"project": "p", "provider": "fake-test"})).json())["chat"]
    await bot_client.post(f"/comfyreel/bot/chats/{chat['id']}/send", json={"text": "go"})
    data = await wait_bot_done(bot_client, chat["id"])
    notice = data["messages"][-1]["blocks"][-1]
    assert notice["code"] == "dsh_no_account_model" and notice["text"].startswith("No DeepSeek account model")


async def test_status_reports_the_code_of_an_unavailable_agent(bot_client, fake_provider, monkeypatch):
    async def probe(self):
        return ProviderStatus(available=False, detail=coded("cli_not_found", cli="fake"))

    monkeypatch.setattr(type(fake_provider), "probe", probe)
    data = await (await bot_client.get("/comfyreel/bot/status")).json()
    entry = next(p for p in data["providers"] if p["id"] == "fake-test")
    assert entry["detail"] == "fake executable not found"
    assert entry["detail_code"] == "cli_not_found" and entry["detail_params"] == {"cli": "fake"}
