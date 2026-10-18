import base64
import re
import unicodedata
import zipfile
import zlib
from xml.etree import ElementTree

TEXT_MAX = 30000
_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

_OBJ = re.compile(rb"(\d+)\s+\d+\s+obj\b(.*?)\bendobj", re.S)
_REFS = re.compile(rb"(\d+)\s+\d+\s+R")
_NAME_REFS = re.compile(rb"/([^\s/<>\[\]()]+)\s+(\d+)\s+\d+\s+R")
_DELIM = b"()<>[]{}/%"
_ESCAPES = {b"n": b"\n", b"r": b"\r", b"t": b"\t", b"b": b"\b", b"f": b"\f", b"\r": b"", b"\n": b""}
_MARK = object()
_PAGES = re.compile(rb"/Type\s*/Pages\b")
_PAGE = re.compile(rb"/Type\s*/Page\b")
_EMPTY = (b"", None)
_EOL = re.compile(rb"[\r\n]")
_INLINE_END = re.compile(rb"\sEI\b")
_RADICALS = re.compile("[⼀-⿟]")


def _decode(head: bytes, raw: bytes) -> bytes | None:
    m = re.search(rb"/Filter\s*(\[[^\]]*\]|/\w+)", head)
    try:
        for name in re.findall(rb"/(\w+)", m.group(1)) if m else []:
            if name in (b"FlateDecode", b"Fl"):
                raw = zlib.decompressobj().decompress(raw)
            elif name in (b"ASCII85Decode", b"A85"):
                raw = base64.a85decode(re.sub(rb"\s", b"", raw).removeprefix(b"<~").split(b"~>")[0])
            else:
                return None
    except (zlib.error, ValueError):
        return None
    return raw


def _int(head: bytes, key: bytes) -> int:
    m = re.search(rb"/" + key + rb"\s+(\d+)", head)
    return int(m.group(1)) if m else 0


def _objects(data: bytes) -> dict[int, tuple[bytes, bytes | None]]:
    objs = {}
    for m in _OBJ.finditer(data):
        body = m.group(2)
        s = re.search(rb"\bstream\r?\n", body)
        if s is None:
            objs[int(m.group(1))] = (body, None)
            continue
        head = body[:s.start()]
        end = body.rfind(b"endstream")
        objs[int(m.group(1))] = (head, _decode(head, body[s.end():end if end > s.end() else len(body)]))
    for head, body in list(objs.values()):
        if body is None or b"/ObjStm" not in head:
            continue
        first = _int(head, b"First")
        nums = [int(x) for x in re.findall(rb"\d+", body[:first])]
        offsets = nums[1::2] + [len(body) - first]
        for k, num in enumerate(nums[0::2][:len(offsets) - 1]):
            objs.setdefault(num, (body[first + offsets[k]:first + offsets[k + 1]], None))
    return objs


def _balanced(s: bytes, start: int, open_: bytes, close: bytes) -> bytes:
    depth, i = 0, start
    while i < len(s):
        if s.startswith(open_, i):
            depth += 1
            i += len(open_)
        elif s.startswith(close, i):
            depth -= 1
            i += len(close)
            if not depth:
                return s[start:i]
        else:
            i += 1
    return s[start:]


def _value(objs: dict, head: bytes, key: bytes) -> bytes:
    m = re.search(rb"/" + key + rb"(?![\w#])\s*(<<|\[|\d+\s+\d+\s+R)", head)
    if not m:
        return b""
    if m.group(1) == b"<<":
        return _balanced(head, m.start(1), b"<<", b">>")
    if m.group(1) == b"[":
        return _balanced(head, m.start(1), b"[", b"]")
    return objs.get(int(m.group(1).split()[0]), _EMPTY)[0]


def _refs(head: bytes, key: bytes) -> list[int]:
    m = re.search(rb"/" + key + rb"(?![\w#])\s*(\[[^\]]*\]|\d+\s+\d+\s+R)", head)
    return [int(x) for x in _REFS.findall(m.group(1))] if m else []


def _pages(objs: dict) -> list[tuple[bytes, bytes]]:
    out = []

    def walk(head: bytes, resources: bytes, depth: int) -> None:
        resources = _value(objs, head, b"Resources") or resources
        if _PAGES.search(head) and depth < 32:
            for num in _refs(head, b"Kids"):
                walk(objs.get(num, _EMPTY)[0], resources, depth + 1)
        elif _PAGE.search(head):
            out.append((head, resources))

    root = next((h for h, _ in objs.values() if _PAGES.search(h) and b"/Parent" not in h), None)
    if root is not None:
        walk(root, b"", 0)
    return out


def _hex(h: bytes) -> bytes:
    h = re.sub(rb"[^0-9A-Fa-f]", b"", h)
    return bytes.fromhex((h + b"0" * (len(h) % 2)).decode())


def _utf16(b: bytes) -> str:
    return b.decode("utf-16-be", "ignore")


def _cmap(data: bytes) -> tuple[int, dict[int, str]]:
    m = re.search(rb"begincodespacerange\s*<([0-9A-Fa-f]+)>", data)
    table = {}
    for block in re.findall(rb"beginbfchar(.*?)endbfchar", data, re.S):
        for src, dst in re.findall(rb"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>", block):
            table[int(src, 16)] = _utf16(_hex(dst))
    for block in re.findall(rb"beginbfrange(.*?)endbfrange", data, re.S):
        for lo, hi, dst in re.findall(rb"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<[0-9A-Fa-f]*>|\[[^\]]*\])", block):
            lo, hi = int(lo, 16), int(hi, 16)
            if dst.startswith(b"["):
                for k, d in enumerate(re.findall(rb"<([0-9A-Fa-f]*)>", dst)):
                    table[lo + k] = _utf16(_hex(d))
                continue
            base = _utf16(_hex(dst))
            for k in range(min(hi - lo, 0xFFFF) + 1 if base else 0):
                table[lo + k] = base[:-1] + chr(min(ord(base[-1]) + k, 0x10FFFF))
    return (len(m.group(1)) // 2 if m else 2), table


def _fonts(objs: dict, resources: bytes, cache: dict) -> dict[str, tuple[int, dict]]:
    fonts = {}
    for name, num in _NAME_REFS.findall(_value(objs, resources, b"Font")):
        if num not in cache:
            head = objs.get(int(num), _EMPTY)[0]
            m = re.search(rb"/ToUnicode\s*(\d+)\s+\d+\s+R", head)
            cmap = objs.get(int(m.group(1)), _EMPTY)[1] if m else None
            cache[num] = _cmap(cmap) if cmap else (2 if b"Identity" in head else 1, {})
        fonts[name.decode("latin-1")] = cache[num]
    return fonts


def _literal(s: bytes, i: int) -> tuple[bytes, int]:
    out, depth, i = bytearray(), 1, i + 1
    while i < len(s):
        c = s[i:i + 1]
        if c == b"\\":
            octal = re.match(rb"[0-7]{1,3}", s[i + 1:i + 4])
            if octal:
                out.append(int(octal.group(), 8) & 0xFF)
                i += 1 + len(octal.group())
                continue
            e = s[i + 1:i + 2]
            out += _ESCAPES.get(e, e)
            i += 2
            continue
        depth += c == b"("
        depth -= c == b")"
        if not depth:
            return bytes(out), i + 1
        out += c
        i += 1
    return bytes(out), i


def _show(data: bytes, font: tuple[int, dict]) -> str:
    width, table = font
    if not table:
        return data.decode("latin-1") if width == 1 else ""
    return "".join(table.get(int.from_bytes(data[k:k + width], "big"), "") for k in range(0, len(data), width))


def _text(content: bytes, fonts: dict) -> str:
    out: list[str] = []
    stack: list = []
    font, last_y, i, n = (1, {}), None, 0, len(content)
    while i < n:
        c = content[i:i + 1]
        if c.isspace() or c == b">":
            i += 1
        elif c == b"%":
            end = _EOL.search(content, i)
            i = end.end() if end else n
        elif c == b"(":
            s, i = _literal(content, i)
            stack.append(s)
        elif content.startswith(b"<<", i):
            i += 2
        elif c == b"<":
            j = content.find(b">", i)
            j = n if j < 0 else j
            stack.append(_hex(content[i + 1:j]))
            i = j + 1
        elif c == b"[":
            stack.append(_MARK)
            i += 1
        elif c == b"]":
            k = max((x for x, v in enumerate(stack) if v is _MARK), default=-1)
            items = stack[k + 1:]
            del stack[max(k, 0):]
            stack.append(items)
            i += 1
        else:
            j = i + 1
            while j < n and not content[j:j + 1].isspace() and content[j:j + 1] not in _DELIM:
                j += 1
            tok, i = content[i:j], j
            if tok.startswith(b"/"):
                stack.append(tok[1:].decode("latin-1"))
                continue
            try:
                stack.append(float(tok))
                continue
            except ValueError:
                pass
            if tok == b"Tf" and len(stack) >= 2 and isinstance(stack[-2], str):
                font = fonts.get(stack[-2], (1, {}))
            elif tok in (b"T*", b"'", b'"'):
                out.append("\n")
            elif tok in (b"Td", b"TD") and len(stack) >= 2 and stack[-1]:
                out.append("\n")
            elif tok == b"Tm" and len(stack) >= 6:
                out.append("\n" if last_y is not None and stack[-1] != last_y else " ")
                last_y = stack[-1]
            elif tok == b"BI":
                end = _INLINE_END.search(content, i)
                i = end.end() if end else n
            if tok in (b"Tj", b"'", b'"') and stack and isinstance(stack[-1], bytes):
                out.append(_show(stack[-1], font))
            elif tok == b"TJ" and stack and isinstance(stack[-1], list):
                for item in stack[-1]:
                    out.append(_show(item, font) if isinstance(item, bytes) else " " if isinstance(item, float) and item < -200 else "")
            stack.clear()
    text = re.sub(r"[^\S\n]+", " ", "".join(out))
    text = re.sub(r"\n{3,}", "\n\n", re.sub(r" ?\n ?", "\n", text)).strip()
    return _RADICALS.sub(lambda m: unicodedata.normalize("NFKC", m.group()), text).encode("utf-8", "ignore").decode()


def pdf_text(path: str) -> str:
    with open(path, "rb") as f:
        data = f.read()
    if b"/Encrypt" in data:
        return ""
    objs = _objects(data)
    cache: dict = {}
    pages, size = [], 0
    for head, resources in _pages(objs):
        if size > TEXT_MAX:
            break
        content = b"\n".join(objs.get(num, _EMPTY)[1] or b"" for num in _refs(head, b"Contents"))
        pages.append(_text(content, _fonts(objs, resources, cache)))
        size += len(pages[-1]) + 2
    return "\n\n".join(p for p in pages if p)[:TEXT_MAX]


def docx_text(path: str) -> str:
    try:
        with zipfile.ZipFile(path) as z:
            root = ElementTree.fromstring(z.read("word/document.xml"))
    except (zipfile.BadZipFile, KeyError, ElementTree.ParseError):
        return ""
    lines = ("".join(t.text or "" for t in p.iter(f"{_W}t")) for p in root.iter(f"{_W}p"))
    return "\n".join(line for line in lines if line)[:TEXT_MAX]


def document_text(path: str) -> str:
    return docx_text(path) if path.lower().endswith(".docx") else pdf_text(path)
