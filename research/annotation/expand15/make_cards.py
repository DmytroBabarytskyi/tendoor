"""Розширена розмітка CPV 15: ще ~1 700 позицій до 400 уже розмічених (разом ~2 100).

    cd backend && uv run python ../research/annotation/expand15/make_cards.py

Дизайн (страти Горвіца–Томпсона):
  top        — 50 позицій v1 з найвищим ризиком (уже розмічені повністю);
  mid        — решта позначених v1: розмічаються ВСІ (перепис, вага ≈ 1);
  normal_hi  — непозначені v1, але помірно незвичні (|z| ≥ 2 у v2 або в 3σ за класом CPV × одиниця):
               розмічаються ВСІ (перепис);
  normal_lo  — решта непозначених: проста випадкова вибірка, разом зі старими ~500.
Старі 400 позицій лишаються у своїх стратах (старі normal розподіляються між normal_hi / normal_lo за тим самим
правилом): об'єднання старої і нової простої випадкової вибірки в межах страти — теж проста випадкова вибірка.
Картки — у форматі сліпого раунду; аналоги — позиції еталонної вибірки (знімок research/data) з тим самим
кодом ДК 021 і базовою одиницею, з розширенням до 5, 4, 3 знаків, якщо їх менше п'яти.
"""

import asyncio
import json
import random
import statistics
import sys
from pathlib import Path

import asyncpg

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "experiments"))
from baselines import sigma3_score  # noqa: E402
from common import LABELS, load_selection  # noqa: E402

from tendoor.ml.pipeline import DetectionParams, run_detection  # noqa: E402

DSN = "postgresql://tendoor:tendoor@localhost:5432/tendoor"
Z_HI = 2.0
LO_TOTAL = 500  # розмічених у normal_lo разом зі старими
ITEM_SQL = """
SELECT i.id, i.description, i.cpv_code, c.description AS cpv_desc, u.name AS unit_name, i.unit_code,
       i.quantity, i.unit_price, i.price_source, i.base_unit_code, i.unit_price_base, t.title, pe.name AS entity
FROM item i JOIN tender t ON t.id = i.tender_id JOIN procuring_entity pe ON pe.id = t.procuring_entity_id
LEFT JOIN cpv c ON c.code = i.cpv_code LEFT JOIN unit u ON u.code = i.unit_code
WHERE i.id = ANY($1::bigint[])
"""


def num(x):
    return None if x is None else float(x)


async def main() -> None:
    df = load_selection()
    v1 = run_detection(df, DetectionParams(pack_normalize=False, calibrate=False, text_split_min=60,
                                           text_subgroup_min=10)).items.set_index("item_id")
    v2 = run_detection(df, DetectionParams(calibrate=False)).items.set_index("item_id")
    s3 = sigma3_score(df).set_axis(df["item_id"])
    an = v1[v1["risk"].notna()]
    flagged = an[an["is_anomaly"].astype(bool)]
    normal = an.index.difference(flagged.index)
    hi = ((v2["robust_z"].abs().reindex(normal) >= Z_HI) | (s3.reindex(normal).abs() >= Z_HI)).fillna(False)

    old = {int(k): v for k, v in json.load(open(LABELS / "strata.json", encoding="utf8"))["strata"].items()}
    strata: dict[int, str] = {}
    for i, s in old.items():
        strata[i] = s if s != "normal" else ("normal_hi" if hi.get(i, False) else "normal_lo")
    new: dict[int, str] = {}
    for i in flagged.index:
        if int(i) not in strata:
            new[int(i)] = "mid"
    for i in hi[hi].index:
        if int(i) not in strata:
            new[int(i)] = "normal_hi"
    rng = random.Random(1209)
    lo_old = sum(1 for s in strata.values() if s == "normal_lo")
    lo_pool = sorted(int(i) for i in hi[~hi].index if int(i) not in strata)
    for i in rng.sample(lo_pool, LO_TOTAL - lo_old):
        new[i] = "normal_lo"
    strata.update(new)
    population = {"top": 50, "mid": len(flagged) - 50, "normal_hi": int(hi.sum()), "normal_lo": int((~hi).sum())}
    json.dump({"population": population, "z_hi": Z_HI,
               "note": "top/mid — рішення v1; normal_hi — |z| >= 2 у v2 або 3σ серед непозначених v1",
               "strata": {str(k): v for k, v in sorted(strata.items())}},
              open(HERE / "strata.json", "w", encoding="utf8"), indent=0, ensure_ascii=False)

    con = await asyncpg.connect(DSN)
    rows = await con.fetch(ITEM_SQL, sorted(new))
    await con.close()
    ref = df[["item_id", "description", "cpv_code", "base_unit_code", "unit_price_base"]]
    ref = ref[ref["unit_price_base"] > 0]
    cards = []
    for r in rows:
        peers = ref.iloc[:0]
        for level in (8, 5, 4, 3):
            peers = ref[(ref["base_unit_code"] == r["base_unit_code"]) & (ref["item_id"] != r["id"])
                        & (ref["cpv_code"].str[:level] == r["cpv_code"][:level])]
            if len(peers) >= 5:
                break
        prices = peers["unit_price_base"].astype(float).tolist()
        sample = peers.sample(min(8, len(peers)), random_state=rng.randrange(10**6))
        cards.append({
            "item_id": r["id"], "desc": r["description"], "tender_title": r["title"], "entity": r["entity"],
            "cpv": f"{r['cpv_code']} {r['cpv_desc'] or ''}".strip(), "doc_price": num(r["unit_price"]),
            "doc_unit": r["unit_name"] or r["unit_code"], "qty": num(r["quantity"]), "price_source": r["price_source"],
            "price_base": num(r["unit_price_base"]), "base_unit": r["base_unit_code"],
            "peers": {"cpv_level": level, "n": len(prices),
                      "median": statistics.median(prices) if prices else None,
                      "p10": statistics.quantiles(prices, n=10)[0] if len(prices) >= 10 else None,
                      "p90": statistics.quantiles(prices, n=10)[-1] if len(prices) >= 10 else None,
                      "examples": [f"{str(p.description)[:50]} = {float(p.unit_price_base):.2f}"
                                   for p in sample.itertuples()]},
        })
    rng.shuffle(cards)
    json.dump(cards, open(HERE / "blind_cards.json", "w", encoding="utf8"), ensure_ascii=False, indent=0)
    counts = {s: sum(1 for v in strata.values() if v == s) for s in population}
    print("population", population, "labelled", counts, "new cards", len(cards))


if __name__ == "__main__":
    asyncio.run(main())
