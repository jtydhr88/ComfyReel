"""Checks tool arguments against the tool's input schema before the tool runs.

A wrong argument comes back as a message that names the field, the shape it takes and an example call,
instead of an error from deep inside the page ("no node undefined").
"""

import json

_ID_FIELDS = {"id", "source", "target", "near", "target_node", "script", "music"}
_TYPE_NAMES = {"string": "a string", "number": "a number", "integer": "an integer", "boolean": "true or false",
               "array": "a list", "object": "an object"}


def _is(value, kind: str) -> bool:
    if kind == "string":
        return isinstance(value, str)
    if kind == "boolean":
        return isinstance(value, bool)
    if kind == "integer":
        return not isinstance(value, bool) and (isinstance(value, int) or (isinstance(value, float) and value.is_integer()))
    if kind == "number":
        return not isinstance(value, bool) and isinstance(value, (int, float))
    if kind == "array":
        return isinstance(value, list)
    if kind == "object":
        return isinstance(value, dict)
    return True


def example(schema: dict, name: str = ""):
    """A small value that fits `schema`, for the example in error messages."""
    if "enum" in schema:
        return schema["enum"][0]
    kind = schema.get("type")
    if kind == "string":
        return "<id>" if name in _ID_FIELDS or name.endswith("_id") else f"<{name or 'text'}>"
    if kind in ("number", "integer"):
        return 1
    if kind == "boolean":
        return True
    if kind == "array":
        item = schema.get("items") or {}
        return [example(item, "id" if name in ("ids", "inputs") else name.rstrip("s"))]
    if kind == "object":
        props = schema.get("properties") or {}
        return {k: example(props[k], k) for k in schema.get("required") or [] if k in props}
    return None


def _check(value, schema: dict, path: str) -> str | None:
    kind = schema.get("type")
    if kind and not _is(value, kind):
        return f"{path} must be {_TYPE_NAMES.get(kind, kind)}, got {json.dumps(value, ensure_ascii=False)[:80]}"
    if "enum" in schema and value not in schema["enum"]:
        return f"{path} must be one of {', '.join(map(str, schema['enum']))}, got {json.dumps(value, ensure_ascii=False)[:80]}"
    if kind == "array" and isinstance(value, list) and schema.get("items"):
        for i, item in enumerate(value):
            problem = _check(item, schema["items"], f"{path}[{i}]")
            if problem:
                return problem
    if kind == "object" and isinstance(value, dict):
        props = schema.get("properties") or {}
        missing = [k for k in schema.get("required") or [] if value.get(k) is None]
        if missing:
            return f"{path + '.' if path else ''}{missing[0]} is required ({_shape(props.get(missing[0]) or {})})"
        if schema.get("additionalProperties") is False:
            extra = [k for k in value if k not in props]
            if extra:
                where = f" in {path}" if path else ""
                return f"unknown field {extra[0]}{where}; " + (f"fields: {', '.join(props)}" if props else "it takes no arguments")
        for key, sub in props.items():
            if value.get(key) is not None:
                problem = _check(value[key], sub, f"{path}.{key}" if path else key)
                if problem:
                    return problem
    return None


def _shape(schema: dict) -> str:
    if "enum" in schema:
        return "one of " + ", ".join(map(str, schema["enum"]))
    return _TYPE_NAMES.get(schema.get("type"), "a value")


def problem(name: str, schema: dict, args: dict) -> str | None:
    """None when `args` fit `schema`, else what is wrong and an example call of tool `name`."""
    found = _check(args, schema, "")
    if not found:
        return None
    return f"{name}: {found}. Example: {json.dumps(example(schema), ensure_ascii=False)}"


def validated(name: str, spec: dict) -> dict:
    schema, handler = spec["inputSchema"], spec["handler"]

    async def checked(args: dict):
        wrong = problem(name, schema, args)
        if wrong:
            raise ValueError(wrong)
        return await handler(args)

    return {**spec, "handler": checked}
