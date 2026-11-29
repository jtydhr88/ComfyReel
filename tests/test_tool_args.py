from __future__ import annotations

import asyncio

import pytest

from ComfyReel.api.mcp_tools import TOOLS
from ComfyReel.api.mcp_tools.validate import example, problem

_WRONG = {"string": {"x": 1}, "number": "many", "integer": "one", "boolean": "yes", "array": "a, b", "object": "x"}


def _call(name: str, args: dict) -> str:
    try:
        asyncio.run(TOOLS[name]["handler"](args))
    except ValueError as e:
        return str(e)
    raise AssertionError(f"{name} accepted {args}")


@pytest.mark.parametrize("name", sorted(TOOLS))
def test_empty_arguments_name_the_missing_field(name):
    schema = TOOLS[name]["inputSchema"]
    required = schema.get("required") or []
    if not required:
        assert problem(name, schema, {}) is None
        return
    message = _call(name, {})
    assert required[0] in message and "is required" in message and "Example:" in message


@pytest.mark.parametrize("name", sorted(TOOLS))
def test_wrong_typed_arguments_name_the_field(name):
    schema = TOOLS[name]["inputSchema"]
    props = schema.get("properties") or {}
    if not props:
        message = _call(name, {"bogus": 1})
        assert "bogus" in message
        return
    base = example(schema)
    for field, sub in props.items():
        kind = sub.get("type")
        if kind not in _WRONG:
            continue
        message = _call(name, {**base, field: _WRONG[kind]})
        assert field in message, message


def test_a_wrong_link_shape_shows_the_expected_shape():
    message = _call("connect", {"links": [{"from": "i-a", "to": "v-b"}]})
    assert "links[0].source is required" in message
    assert '{"links": [{"source": "<id>", "target": "<id>"}]}' in message


def test_add_node_without_kind_lists_the_kinds():
    message = _call("add_node", {"prompt": "a cat"})
    assert "kind is required (one of text, image, video" in message
