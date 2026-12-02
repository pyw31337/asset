#!/usr/bin/env python3
"""
HWP(한글) · HWPX · PDF 에서 글자만 꺼낸다 — 정부 보도자료·심사 결과 첨부파일용.

  python3 scripts/intel/hwp_text.py 파일.hwp       # 글자 출력

HWP 5.x: OLE 묶음 안의 BodyText/Section* 스트림(zlib 압축) → 레코드 중 문단 글자(HWPTAG_PARA_TEXT=67)를 UTF-16 으로 읽는다.
  표의 칸은 칸마다 한 문단이라 줄 단위로 나온다(표 모양은 사라짐).
HWPX: ZIP 안의 Contents/section*.xml 의 <hp:t> 글자.
PDF: pypdf 로 쪽마다 글자.
필요한 패키지: olefile (HWP), pypdf (PDF)
"""
from __future__ import annotations

import io
import re
import struct
import sys
import zipfile
import zlib

PARA_TEXT = 67
# 글자 사이에 낀 조종 문자: 이 번호들은 8글자(16바이트)짜리 묶음이라 통째로 건너뛴다
CTRL_8 = {1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23}


def _para_text(b: bytes) -> str:
    out, i, n = [], 0, len(b)
    while i + 1 < n:
        c = b[i] | (b[i + 1] << 8)
        if c < 32:
            if c in CTRL_8:
                i += 16
                continue
            if c in (10, 13):
                out.append("\n")
            elif c == 9:
                out.append("\t")
            i += 2
            continue
        out.append(chr(c))
        i += 2
    return "".join(out)


def hwp5_text(data: bytes) -> str:
    import olefile  # noqa: PLC0415

    ole = olefile.OleFileIO(io.BytesIO(data))
    hdr = ole.openstream("FileHeader").read()
    compressed = bool(struct.unpack_from("<I", hdr, 36)[0] & 1)
    secs = sorted((e for e in ole.listdir() if len(e) == 2 and e[0] == "BodyText" and e[1].startswith("Section")), key=lambda e: int(e[1][7:] or 0))
    lines = []
    for e in secs:
        raw = ole.openstream(e).read()
        if compressed:
            raw = zlib.decompress(raw, -15)
        i = 0
        while i + 4 <= len(raw):
            h = struct.unpack_from("<I", raw, i)[0]
            tag, size = h & 0x3FF, (h >> 20) & 0xFFF
            i += 4
            if size == 0xFFF:
                size = struct.unpack_from("<I", raw, i)[0]
                i += 4
            if tag == PARA_TEXT:
                lines.append(_para_text(raw[i:i + size]).strip())
            i += size
    return "\n".join(x for x in lines if x)


def hwpx_text(data: bytes) -> str:
    z = zipfile.ZipFile(io.BytesIO(data))
    out = []
    for name in sorted(n for n in z.namelist() if re.match(r"Contents/section\d+\.xml", n)):
        xml = z.read(name).decode("utf-8", "ignore")
        for p in re.findall(r"<hp:p\b.*?</hp:p>", xml, flags=re.S):
            t = "".join(re.findall(r"<hp:t[^>]*>(.*?)</hp:t>", p, flags=re.S))
            t = re.sub(r"<[^>]+>", "", t).replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&").strip()
            if t:
                out.append(t)
    return "\n".join(out)


def pdf_text(data: bytes) -> str:
    from pypdf import PdfReader  # noqa: PLC0415

    return "\n".join((pg.extract_text() or "") for pg in PdfReader(io.BytesIO(data)).pages)


def to_text(data: bytes, name: str = "") -> str:
    n = name.lower()
    if data[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" or n.endswith(".hwp"):
        return hwp5_text(data)
    if data[:2] == b"PK" and (n.endswith(".hwpx") or b"Contents/section" in data[:4000] or b"mimetype" in data[:200]):
        return hwpx_text(data)
    if data[:4] == b"%PDF" or n.endswith(".pdf"):
        return pdf_text(data)
    raise ValueError(f"모르는 파일 형식: {name} {data[:8]!r}")


if __name__ == "__main__":
    p = sys.argv[1]
    print(to_text(open(p, "rb").read(), p))
