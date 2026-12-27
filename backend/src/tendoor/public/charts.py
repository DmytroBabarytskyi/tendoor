"""Дані екрана «Аналіз»: усі закупівлі кожного товару точками й огляд бази.

Окремий файл charts.json. Замовників у ньому не названо: більшість незвичних цін із договорами не звірено,
тож назву сайт показує лише для записів, які пройшли звірку (за їхнім номером).
"""

from datetime import date

import pandas as pd

from tendoor.public.reference import priced_groups


def _short(x: float) -> float:
    """Три значущі цифри: для точки на графіку досить."""
    return float(f"{x:.3g}")


def chart_data(items: pd.DataFrame, bought: pd.DataFrame) -> dict:
    """items – позиції зі зведеною ціною; bought – усі куплені продукти (для огляду бази)."""
    start = date.fromisoformat(min(bought["day"]))
    regions = sorted({r for r in bought["region"] if r})
    number = {r: i for i, r in enumerate(regions)}
    products: dict[tuple, dict] = {}
    for name, unit, vat, g, (low, median, high) in priced_groups(items):
        # незвична – коли ціну відібрала модель і вона справді поза звичайними межами для цього товару
        unusual = g["is_anomaly"].astype(bool) & ((g["price"] < low) | (g["price"] > high))
        points = [
            {
                "id": item_id,
                "row": [
                    (date.fromisoformat(day) - start).days,
                    round(float(price), 2),
                    _short(qty) if qty > 0 else None,
                    number.get(region, -1),
                    int(odd),
                ],
            }
            for item_id, day, price, qty, region, odd in zip(
                g["item_id"], g["day"], g["price"], g["qty"], g["region"], unusual, strict=True
            )
        ]
        product = {
            "name": name,
            "unit": unit,
            "vat": vat,
            "category": g["cpv_code"].astype(str).str[:3].mode()[0],
            "low": round(low, 2),
            "median": round(median, 2),
            "high": round(high, 2),
            "buyers": int(g["entity"].nunique()),
            "points": points,
        }
        # різні групи з однаковою назвою в переліку не розрізнити – лишаємо поширенішу
        same = products.get((name.lower(), unit, vat))
        if same is None or same["buyers"] < product["buyers"]:
            products[name.lower(), unit, vat] = product

    tenders = bought.drop_duplicates("tender_id")
    by_day = tenders["day"].map(lambda d: (date.fromisoformat(d) - start).days).value_counts()
    return {
        "start": start.isoformat(),
        "regions": regions,
        "products": sorted(products.values(), key=lambda p: (-p["buyers"], p["name"])),
        "overview": {
            "days": [int(by_day.get(i, 0)) for i in range(max(by_day.index) + 1)],
            "regions": [[r, int(n)] for r, n in tenders["region"].value_counts().items() if r],
            "categories": [[c, int(n)] for c, n in bought["cpv_code"].str[:3].value_counts().items()],
        },
    }


def finish(data: dict, anomalies: list[dict], rejected: set[str] = frozenset()) -> dict:
    """Прибирає точки, які не пройшли звірки з договором, а показаним записам додає їхній номер."""
    shown = {a["id"] for a in anomalies}
    products = [
        p
        | {
            "points": [
                [*q["row"], q["id"]] if q["id"] in shown else q["row"]
                for q in p["points"]
                if q["id"] not in rejected
            ]
        }
        for p in data["products"]
    ]
    return data | {"products": products}
