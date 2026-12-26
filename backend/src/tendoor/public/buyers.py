"""Ціни кожного закладу поряд зі звичайними: і вищі, і звичайні, і нижчі.

Окремий файл buyers.json: сторінка завантажує його, лише коли відкрито пошук закладу.
"""

import re

import pandas as pd

from tendoor.public.comparable import MIN_ENTITIES, MIN_RATIO, price_range
from tendoor.public.reference import comparable_groups, product_name

MIN_SHOWN_RATIO = 0.5  # ще нижча ціна — найчастіше помилка в одиниці виміру або кількості
MAX_GOODS = 3  # назв куплених товарів, коли порівняти ціни закладу ні з чим
KEYS = ["product", "unit", "vat_included"]


# заклад без порівнюваних цін показуємо в пошуку, лише якщо його справді можуть шукати люди
_PUBLIC = re.compile(
    r"школ|шкіл|ліце|гімназ|колегіум|коледж|училищ|освіт|навчальн|дошкіл|садо[кч]|ясл|\bздо\b|\bднз\b|дитяч|дитин"
    r"|лікарн|медич|поліклін|диспансер|санатор|соціальн|інтернат|пансіонат|\bрад[аи]\b",
    re.IGNORECASE,
)


def buyer_list(items: pd.DataFrame, bought: pd.DataFrame) -> dict:
    """Продукти зі звичайними цінами й заклади з їхніми цінами; `finish` лишає тільки перевірене.

    items — позиції, чию ціну можна зводити до кілограма чи літра; bought — усі куплені продукти.
    """
    df = comparable_groups(items)
    names = {p: product_name(p, g) for p, g in df.groupby("product")[["description", "entity"]]}
    products, parts = [], []
    for (product, unit, vat), g in df.groupby(KEYS):
        found = price_range(g) if g["entity"].nunique() >= MIN_ENTITIES else None
        if found is None:
            continue
        low, median, high = found
        parts.append(g.assign(ref=len(products), ratio=g["price"] / median))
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
    empty = df.assign(ref=0, ratio=0.0).iloc[:0]
    priced = pd.concat(parts) if parts else empty
    priced["price"] = priced["price"].round(2)
    priced = priced.sort_values(["day", "item_id"], ascending=False)
    found_by = dict(list(priced.groupby(["entity", "region"])))
    buyers = []
    newest = bought.sort_values(["day", "item_id"], ascending=False)
    for key, all_goods in newest.groupby(["entity", "region"]):
        rows = found_by.get(key, empty)
        if rows.empty and not _PUBLIC.search(key[0]):
            continue
        buyers.append(
            {
                "name": key[0],
                "region": key[1],
                "total": len(all_goods),
                "code": max(all_goods["entity_code"].fillna("")),
                "goods": all_goods.drop_duplicates("description")[["description", "tender_code"]]
                .head(MAX_GOODS)
                .to_numpy()
                .tolist(),
                "prices": [
                    {
                        "product": int(r["ref"]),
                        "price": float(r["price"]),
                        "date": r["day"],
                        "code": r["tender_code"],
                        "id": r["item_id"],
                        # таку різницю показуємо лише після звірки з договором
                        "check": bool(round(r["ratio"], 6) >= MIN_RATIO or r["ratio"] < MIN_SHOWN_RATIO),
                    }
                    for _, r in rows.iterrows()
                ],
            }
        )
    return {"products": products, "buyers": buyers}


def finish(data: dict, anomalies: list[dict], rejected: set[str] = frozenset()) -> dict:
    """Лишає незвичні ціни, лише якщо запис звірено й показано; решту рахує як приховані.

    rejected — записи, які не пройшли звірки з договором: їхніх цін не показуємо взагалі.
    """
    shown = {a["id"] for a in anomalies}
    buyers = []
    for b in data["buyers"]:
        # та сама ціна на той самий товар у кількох договорах — один рядок: показаний запис або найновіший
        unique: dict[tuple, dict] = {}
        for p in sorted(b["prices"], key=lambda p: p["id"] not in shown):
            unique.setdefault((p["product"], p["price"]), p)
        kept = [p for p in unique.values() if p["id"] in shown or not (p["check"] or p["id"] in rejected)]
        # рядки-масиви замість об'єктів: файл утричі менший
        rows = [
            [p["product"], p["price"], p["date"], p["code"], *([p["id"]] if p["id"] in shown else [])]
            for p in kept
        ]
        goods = [] if rows else [b["goods"]]  # без цін картка показує хоча б, що заклад купував
        buyers.append([b["name"], b["region"], b["total"], len(unique) - len(kept), rows, b["code"], *goods])
    return {"products": data["products"], "buyers": buyers}
