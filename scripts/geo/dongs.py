"""행정동 이름 → 그 안에 있을 법정동 이름 후보. 지도 경계는 행정동(구로제1동), 실거래는 법정동(구로동)을 쓴다."""
from __future__ import annotations

import re


def legal_names(adm: str) -> list[str]:
    """이름 규칙으로만 잇는다. 봉천동→행운동처럼 이름이 아예 바뀐 곳은 이을 수 없어 비워 둔다(추정하지 않는다)."""
    out = {adm}
    if adm.endswith("동"):
        if re.search(r"\d", adm):
            out |= {re.sub(r"\d.*$", "", adm) + "동", re.sub(r"제?\d.*$", "", adm) + "동"}
        m = re.match(r"^(\D+)(\d(?:[·.,]\d)*)가(?:제?\d+)?동$", adm)      # 성수1가제1동 · 금호2·3가동 · 종로1·2·3·4가동
        for x in re.findall(r"\d", m[2]) if m else ():
            out |= {f"{m[1]}동{x}가", f"{m[1]}{x}가", f"{m[1]}로{x}가"}
        split = not m and re.search(r"[·.]", adm)                            # 도화·숭의동 → 도화동, 숭의동
        if split:
            out |= {x + "동" for x in re.split(r"[·.]", re.sub(r"제?\d", "", adm[:-1])) if len(x) > 1}
    return sorted(x for x in out if len(x) > 1)


def umd_keys(umd: str) -> list[str]:
    """실거래 법정동 → 찾아볼 이름. '봉담읍 상리'는 읍, '효자동1가'는 '효자동'으로도 찾는다."""
    first = (umd or "").split(" ")[0]
    base = re.sub(r"\d가$", "", first)
    return [first] if base == first else [first, base]


def dongs_of(dongs: list[dict], umd: str) -> list[dict]:
    for k in umd_keys(umd):
        hit = [d for d in dongs if k in d.get("legal", ())]
        if hit:
            return hit
    return []
