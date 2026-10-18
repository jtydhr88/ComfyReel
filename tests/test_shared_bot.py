import hashlib
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = json.loads((ROOT / "scripts" / "sync-bot.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("path", sorted(MANIFEST["files"]))
def test_shared_file_matches_the_synced_copy(path):
    entry = MANIFEST["files"][path]
    data = (ROOT / path).read_bytes().replace(b"\r\n", b"\n")
    assert hashlib.sha256(data).hexdigest() == entry["sha256"], (
        f"{path} is shared with {entry['from']}: change it there and run npm run sync:bot")
