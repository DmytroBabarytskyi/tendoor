"""Annotated transfer test: stratified sample of CPV 03 items and blind cards in the format of the CPV 15 round.

    cd backend && uv run python ../research/annotation/cpv03/make_cards.py

Strata by the decision of the v2 screening stage (the ranking model is the method under test, so it does not
define the strata): the 40 highest-risk flagged items (top), the other flagged items (mid, 60 sampled) and
unflagged analysed items (normal, 100 sampled). Population sizes are stored for Horvitz-Thompson weights.
Reference prices: items of the same reference selection (CPV 03, published 1 Aug - 30 Sep 2026, research/data
snapshot) with the same CPV code and base unit, widening to 5, 4, 3 digits if fewer than five.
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
from common import load_selection  # noqa: E402

from tendoor.ml.pipeline import DetectionParams, run_detection  # noqa: E402
from tendoor.repositories.sql.analysis import AnalysisFilters  # noqa: E402

DSN = "postgresql://tendoor:tendoor@localhost:5432/tendoor"
CPV03 = AnalysisFilters(("03",), __import__("datetime").date(2026, 8, 1), __import__("datetime").date(2026, 9, 30))
SIZES = {"top": 40, "mid": 60, "normal": 100}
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
    df = load_selection(CPV03)
    items = run_detection(df, DetectionParams(calibrate=False)).items
    an = items[items["risk"].notna()]
    flagged = an[an["is_anomaly"]].sort_values("risk", ascending=False)
    pop = {"top": flagged.iloc[:SIZES["top"]], "mid": flagged.iloc[SIZES["top"]:], "normal": an[~an["is_anomaly"]]}
    rng = random.Random(203)
    strata = {}
    for s, frame in pop.items():
        ids = sorted(int(i) for i in frame["item_id"])
        for i in (ids if s == "top" else rng.sample(ids, SIZES[s])):
            strata[i] = s
    json.dump({"population": {s: len(f) for s, f in pop.items()}, "strata": strata},
              open(HERE / "strata.json", "w", encoding="utf8"), indent=0)

    con = await asyncpg.connect(DSN)
    rows = await con.fetch(ITEM_SQL, list(strata))
    await con.close()
    ref = df[["item_id", "description", "cpv_code", "base_unit_code", "unit_price_base"]]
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
    print({s: len(f) for s, f in pop.items()}, "cards", len(cards))


if __name__ == "__main__":
    asyncio.run(main())
