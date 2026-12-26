"""Ціни кожного закладу поряд зі звичайними: і вищі, і звичайні, і нижчі.

Окремий файл buyers.json: сторінка завантажує його, лише коли відкрито пошук закладу.
"""

import pandas as pd

from tendoor.public.comparable import MIN_ENTITIES, MIN_RATIO, price_range
from tendoor.public.reference import comparable_groups, product_name

MIN_SHOWN_RATIO = 1 / 3  # ще нижча ціна — майже завжди помилка в одиниці виміру
KEYS = ["product", "unit", "vat_included"]


def buyer_list(items: pd.DataFrame) -> dict:
    """Продукти зі звичайними цінами й заклади з їхніми цінами; `finish` лишає тільки перевірене."""
    df = comparable_groups(items)
    names = {p: product_name(p, g) for p, g in df.groupby("product")[["description", "entity"]]}
    products, parts = [], []
    for (product, unit, vat), g in df.groupby(KEYS):
        found = price_range(g) if g["entity"].nunique() >= MIN_ENTITIES else None
        if found is None:
            continue
        low, median, high = found
        parts.append(g.assign(ref=len(products), ratio=g["price"] / median, above=g["price"] > high))
        products.append(
            {
                "name": names[product],
                "unit": unit,
                "vat": vat == "True",
                "low": round(float(low), 2),
                "median": round(float(median), 2),
                "high": round(float(high), 2),
                "buyers": int(g["entity"].nunique()),
            }
        )
    empty = df.assign(ref=0, ratio=0.0, above=False).iloc[:0]
    priced = pd.concat(parts) if parts else empty
    priced["price"] = priced["price"].round(2)
    priced = priced.sort_values(["day", "item_id"], ascending=False)
    found_by = dict(list(priced.groupby(["entity", "region"])))
    buyers = []
    for key, total in items.groupby(["entity", "region"]).size().items():
        rows = found_by.get(key, empty)
        buyers.append(
            {
                "name": key[0],
                "region": key[1],
                "total": int(total),
                "prices": [
                    {
                        "product": int(r["ref"]),
                        "price": float(r["price"]),
                        "date": r["day"],
                        "code": r["tender_code"],
                        "id": r["item_id"],
                        # таку різницю показуємо лише після звірки з договором
                        "check": bool(
                            (r["above"] and round(r["ratio"], 6) >= MIN_RATIO) or r["ratio"] < MIN_SHOWN_RATIO
                        ),
                    }
                    for _, r in rows.iterrows()
                ],
            }
        )
    return {"products": products, "buyers": buyers}


def finish(data: dict, anomalies: list[dict]) -> dict:
    """Лишає незвичні ціни, лише якщо запис звірено й показано; решту рахує як приховані."""
    shown = {a["id"] for a in anomalies}
    buyers = []
    for b in data["buyers"]:
        # та сама ціна на той самий товар у кількох договорах — один рядок: показаний запис або найновіший
        unique: dict[tuple, dict] = {}
        for p in sorted(b["prices"], key=lambda p: p["id"] not in shown):
            unique.setdefault((p["product"], p["price"]), p)
        kept = [p for p in unique.values() if not p["check"] or p["id"] in shown]
        # рядки-масиви замість об'єктів: файл утричі менший
        rows = [
            [p["product"], p["price"], p["date"], p["code"], *([p["id"]] if p["id"] in shown else [])]
            for p in kept
        ]
        buyers.append([b["name"], b["region"], b["total"], len(unique) - len(kept), rows])
    return {"products": data["products"], "buyers": buyers}
