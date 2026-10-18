from __future__ import annotations

import zipfile
import zlib

from ComfyReel.api import bot_send
from ComfyReel.api.bot_pdf import document_text, pdf_text

CMAP = b"""/CIDInit /ProcSet findresource begin begincmap
1 begincodespacerange <0000> <FFFF> endcodespacerange
2 beginbfchar <0001> <955C> <0002> <5934> endbfchar
1 beginbfrange <0010> <0012> <0041> endbfrange
endcmap end"""


def _pdf(path, pages: list[bytes]) -> None:
    objs = {1: b"<< /Type /Catalog /Pages 2 0 R >>",
            3: b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
            4: b"<< /Type /Font /Subtype /Type0 /Encoding /Identity-H /ToUnicode 5 0 R >>",
            5: b"<< /Length %d >>\nstream\n%s\nendstream" % (len(CMAP), CMAP)}
    kids = []
    for i, content in enumerate(pages):
        page, stream = 10 + 2 * i, 11 + 2 * i
        packed = zlib.compress(content)
        objs[stream] = b"<< /Length %d /Filter /FlateDecode >>\nstream\n%s\nendstream" % (len(packed), packed)
        objs[page] = b"<< /Type /Page /Parent 2 0 R /Contents %d 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>" % stream
        kids.append(b"%d 0 R" % page)
    objs[2] = b"<< /Type /Pages /Kids [%s] /Count %d >>" % (b" ".join(kids), len(pages))
    path.write_bytes(b"%PDF-1.4\n" + b"".join(b"%d 0 obj\n%s\nendobj\n" % (n, body) for n, body in sorted(objs.items())) + b"%%EOF\n")


def test_text_follows_pages_lines_and_kerning(tmp_path):
    f = tmp_path / "brief.pdf"
    _pdf(f, [b"BT /F1 12 Tf 72 720 Td (Night \\(market\\)) Tj 0 -14 Td [(Wor) -300 (ld)] TJ ET",
             b"BT /F1 12 Tf 72 720 Td (Page two) Tj ET"])
    assert pdf_text(str(f)) == "Night (market)\nWor ld\n\nPage two"


def test_to_unicode_maps_two_byte_codes(tmp_path):
    f = tmp_path / "zh.pdf"
    _pdf(f, [b"BT /F2 12 Tf <00010002> Tj ( ) Tj /F2 12 Tf <001000110012> Tj ET"])
    assert pdf_text(str(f)) == "镜头ABC"


def test_encrypted_pdf_gives_no_text(tmp_path):
    f = tmp_path / "locked.pdf"
    f.write_bytes(b"%PDF-1.4\ntrailer << /Encrypt 9 0 R >>\n%%EOF")
    assert pdf_text(str(f)) == ""


def test_docx_paragraphs_become_lines(tmp_path):
    f = tmp_path / "brief.docx"
    body = ('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
            '<w:p><w:r><w:t>镜头</w:t></w:r><w:r><w:t xml:space="preserve"> 1</w:t></w:r></w:p><w:p/>'
            '<w:p><w:r><w:t>Night market</w:t></w:r></w:p></w:body></w:document>')
    with zipfile.ZipFile(f, "w") as z:
        z.writestr("word/document.xml", body)
    assert document_text(str(f)) == "镜头 1\nNight market"
    (tmp_path / "broken.docx").write_bytes(b"not a zip")
    assert document_text(str(tmp_path / "broken.docx")) == ""


async def test_pdf_and_audio_refs_become_context_lines(fresh_user_dir):
    folder = fresh_user_dir / "input" / "comfyreel"
    folder.mkdir(parents=True, exist_ok=True)
    _pdf(folder / "brief.pdf", [b"BT /F1 12 Tf (Shot list) Tj ET"])
    (folder / "song.mp3").write_bytes(b"ID3")
    refs = bot_send.parse_refs([{"src": "/api/view?filename=brief.pdf&subfolder=comfyreel&type=input", "kind": "pdf", "name": "brief.pdf"},
                                {"src": "/api/view?filename=song.mp3&subfolder=comfyreel&type=input", "kind": "audio", "name": "song.mp3"}])
    attachments, lines = await bot_send.prepare_attachments(refs)
    assert attachments == []
    assert lines[0].startswith('[Attached document 1 "brief.pdf": file ') and lines[0].endswith("]\nShot list")
    assert "type=input (file " in lines[1] and "add_node kind audio and url" in lines[1]
