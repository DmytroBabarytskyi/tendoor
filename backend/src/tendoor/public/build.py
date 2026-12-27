"""Дані статичного сайту: аналіз зібраних позицій і один JSON з відхиленнями, вищими за типову ціну."""

import json
from datetime import UTC, datetime
from pathlib import Path

import pandas as pd

from tendoor.ml.pipeline import DetectionParams, run_detection
from tendoor.public.buyers import buyer_list
from tendoor.public.charts import chart_data
from tendoor.public.comparable import (
    MIN_RATIO,
    UNITS,
    find_peers,
    find_same,
    is_average,
    is_specific,
    keywords,
    likely_variant,
    per_pack_ratio,
    price_range,
)
from tendoor.public.insight import buyer_prices, factors, histogram
from tendoor.public.moderation import Moderation
from tendoor.public.reference import typical_prices
from tendoor.public.screening import (
    LATIN,
    clean_text,
    has_personal_data,
    is_frontline_hospital,
    is_military,
    is_private_buyer,
)
from tendoor.public.store import Store

MAX_RATIO = 5.0  # більша різниця — майже завжди помилка в даних, а не ціна: не публікуємо
MIN_DIFF = 500.0  # грн: дрібніші відхилення не варті уваги читача
MIN_ITEMS = 200  # менше позицій — групи ще не сформовані, сайт не оновлюємо
PEERS = 6


def _num(x: float) -> float:
    """До 4 значущих цифр після коми для малих чисел і копійок для великих."""
    return round(float(x), 2 if abs(x) >= 1 else 4)


def _examples(peers: pd.DataFrame, day: str) -> list[dict]:
    """Найближчі за датою закупівлі для порівняння; кожен замовник — один раз."""
    gap = (pd.to_datetime(peers["day"]) - pd.Timestamp(day)).abs()
    near = peers.assign(gap=gap).sort_values(["gap", "item_id"]).drop_duplicates("entity").head(PEERS)
    return [
        {
            "description": p["description"],
            "entity": p["entity"],
            "code": p["tender_code"],
            "price": _num(p["price"]),
            "date": p["day"],
        }
        for _, p in near.iterrows()
    ]


def _publishable(items: pd.DataFrame, moderation: Moderation) -> pd.DataFrame:
    """Повторна перевірка перед публікацією: правила могли стати суворішими після збору."""
    hidden = items["item_id"].isin(moderation.hidden) | items["tender_code"].isin(moderation.hidden)
    # та сама назва з іншими пробілами — той самий замовник
    items = items.assign(entity=items["entity"].map(clean_text))
    banned = [
        is_military(e, description=d)
        or is_private_buyer(e)
        or is_frontline_hospital(e, r)
        or has_personal_data(d)
        for e, d, r in zip(items["entity"], items["description"], items["region"], strict=True)
    ]
    return items[~hidden & ~pd.Series(banned, index=items.index, dtype=bool)]


def _one_name(items: pd.DataFrame) -> pd.Series:
    """Одна назва для одного замовника: він пише себе по-різному, тож беремо найчастіший запис.

    Тотожність визначає ЄДРПОУ, а де його ще не зібрано — назва без регістру, лапок і латинських «двійників».
    Різним закладам з однаковою назвою в тій самій області дописуємо код, щоб їхні ціни не змішувалися.
    """
    key = items["entity"].str.lower().str.translate(LATIN).str.replace(r"[\W_]+", " ", regex=True).str.strip()
    code = items["entity_code"].fillna("")
    known = pd.DataFrame({"key": key, "region": items["region"], "code": code})[code != ""].drop_duplicates()
    same_name = known.groupby(["key", "region"])["code"].agg(["nunique", "first"])
    own = same_name[same_name["nunique"] == 1]["first"].to_dict()
    twins = set(same_name.index[same_name["nunique"] > 1])
    pairs = list(zip(key, items["region"], code, strict=True))
    # рядок без коду належить єдиному відомому закладу з такою назвою
    key = pd.Series([c or own.get((k, r), k) for k, r, c in pairs], index=items.index)
    # за однакової частоти — не великими літерами: так назву легше читати
    counts = items.groupby([key.rename("key"), "region", "entity"]).size().rename("n").reset_index()
    counts["caps"] = counts["entity"].str.isupper()
    best = counts.sort_values(["n", "caps", "entity"], ascending=[False, True, True])
    names = best.drop_duplicates(["key", "region"]).set_index(["key", "region"])["entity"]
    found = names.loc[list(zip(key, items["region"], strict=True))]
    out = [
        f"{n} (ЄДРПОУ {c})" if c and (k, r) in twins else n for n, (k, r, c) in zip(found, pairs, strict=True)
    ]
    return pd.Series(out, index=items.index)


def build(
    store: Store, now: datetime | None = None, moderation: Moderation | None = None
) -> tuple[dict, list[dict]]:
    """(дані сайту, докази: для кожного запису — усі закупівлі, з якими його порівняно)."""
    moderation = moderation or Moderation.load()
    df = _publishable(store.items, moderation).sort_values("item_id").reset_index(drop=True)
    df["entity"] = _one_name(df)
    if len(df) < MIN_ITEMS:
        raise RuntimeError(f"замало даних для аналізу: {len(df)} позицій")
    res = run_detection(df, DetectionParams())
    cols = [
        "item_id",
        "tender_code",
        "entity",
        "region",
        "description",
        "description_clean",
        "cpv_code",
        "vat_included",
        "day",
    ]
    items = res.items.merge(
        df[[*cols, "unit_price_base", "quantity_base", "price_source"]], on="item_id", validate="one_to_one"
    )
    items = items[items["unit"].isin(UNITS)].copy()
    # обсяг в одиницях, у яких порівнюється ціна (після перерахунку фасовки)
    items["qty"] = items["quantity_base"] * items["unit_price_base"] / items["price"]
    items["words"] = [
        keywords(d, c) for d, c in zip(items["description"], items["description_clean"], strict=True)
    ]

    out, evidence = [], []
    flagged = items[items["is_anomaly"] & (items["ratio"] > 1) & items["description"].map(is_specific)]
    for _, r in flagged.iterrows():
        # модель лише пропонує кандидатів; медіану рахуємо наново за тим самим товаром
        peers = find_peers(r, items)
        prices = price_range(peers) if peers is not None else None
        if prices is None:
            continue
        low, median, high = prices
        ratio, diff = r["price"] / median, (r["price"] - median) * r["qty"]
        if not MIN_RATIO <= ratio < MAX_RATIO or r["price"] <= high or diff < MIN_DIFF:
            continue
        if (per_pack_ratio(r, peers) or ratio) < MIN_RATIO:
            continue
        # решту сторінок сайту рахуємо разом із цим закладом: там запис теж має лишатися незвичним
        everyone = price_range(pd.concat([peers, find_same(r, items)]))
        if everyone is None or r["price"] / everyone[1] < MIN_RATIO:
            continue
        doubts = []
        if r["price_source"] == "contract" and is_average(r["unit_price_base"], r["quantity_base"]):
            doubts.append("average")
        if r["pack_converted"] and low <= r["unit_price_base"] <= high:
            doubts.append("pack")  # схоже, замовник назвав ціну за кілограм, а не за упаковку
        others = buyer_prices(peers)
        out.append(
            {
                "id": r["item_id"],
                "code": r["tender_code"],
                "description": r["description"],
                "entity": r["entity"],
                "region": r["region"],
                "date": r["day"],
                "unit": r["unit"],
                "converted": bool(r["pack_converted"]),
                "price": _num(r["price"]),
                "median": _num(median),
                "low": _num(low),
                "high": _num(high),
                "ratio": _num(ratio),
                "quantity": _num(r["qty"]),
                "diff": round(float(diff)),
                "vat": r["vat_included"] == "True",
                "compared": int(peers["entity"].nunique()),
                "note": moderation.notes.get(r["tender_code"], ""),
                "doubts": doubts,
                "variant": likely_variant(r, items),
                "category": str(r["cpv_code"])[:3],
                "score": round(r["risk"]),
                "factors": factors(r["contributions"]),
                "chart": histogram(others, median, r["price"]),
                "cheaper": int((others < r["price"] * (1 - 1e-9)).sum()),
                "peers": _examples(peers, r["day"]),
            }
        )
        used = peers[["item_id", "tender_code", "entity", "description", "price", "day"]]
        evidence.append({"id": r["item_id"], "compared_with": used.to_dict("records")})
    out.sort(key=lambda r: (r["date"], r["diff"], r["id"]), reverse=True)
    data = {
        "generated": (now or datetime.now(UTC)).isoformat(timespec="seconds"),
        "from": min(store.days),
        "to": max(store.days),
        "days": len(store.days),
        "tenders": int(df["tender_id"].nunique()),
        "items": len(df),
        "regions": sorted({r for r in df["region"] if r}),
        "anomalies": out,
        "typical": typical_prices(items),
        "buyers": buyer_list(items, df),  # окремий файл: див. `buyers.finish`
        "charts": chart_data(items, df),  # теж окремий: див. `charts.finish`
    }
    return data, evidence


def compact(evidence: list[dict]) -> dict:
    """Ті самі докази без повторів: одну закупівлю порівняно з багатьма записами, а архів зберігає її раз.

    compared_with — номери закупівель у списку items, від 0.
    """
    items = {p["item_id"]: p for e in evidence for p in e["compared_with"]}
    at = {item_id: i for i, item_id in enumerate(items)}
    records = [
        {"id": e["id"], "compared_with": [at[p["item_id"]] for p in e["compared_with"]]} for e in evidence
    ]
    return {"records": records, "items": list(items.values())}


def write(data: dict | list, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    # allow_nan=False: NaN у JSON зламав би сторінку в браузері
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    path.write_text(text, encoding="utf-8")
