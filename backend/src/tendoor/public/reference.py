"""Довідник: скільки замовники зазвичай платять за товар. Жодного замовника тут не названо."""

import re

import pandas as pd

from tendoor.public.comparable import FORMS, MIN_ENTITIES, PACK_CLASSES, is_specific, price_range
from tendoor.public.insight import buyer_prices, histogram, quantiles

_CODE = re.compile(
    r"\(?\s*(?:код\s*)?(?:за\s*)?(?:єзс\s*)?(?:дк\s*)?(?:021[:\s-]*2015)?[\s:–-]*\d{8}-\d\)?", re.IGNORECASE
)


# фасування з назви прибираємо: у групі воно різне, а дрібне позначаємо окремо
_PACK = re.compile(
    r"[\s,(]*(?:фасуванн\w*|вагою|по)?[\s,(]*\d[\d.,]*(?:\s*[-–]\s*\d[\d.,]*)?\s*(?:кг|гр|г|мл|л|літр\w*|грам\w*)\b\.?\)?",
    re.IGNORECASE,
)
# латинські літери, випадково набрані в українському слові: інакше пошук його не знайде
_LATIN = str.maketrans("aceiopxyACEIOPXYBHKMT", "асеіорхуАСЕІОРХУВНКМТ")


# у групі є і вагове, і фасоване: назва не має приписувати всім щось одне
_FORM = re.compile(r"[\s,(]*\b(?:вагов(?:ий|а|е|і)|фасован(?:ий|а|е|і)|на вагу)\b\)?", re.IGNORECASE)


def _tidy(description: str) -> str:
    text = _FORM.sub("", _PACK.sub(" ", _CODE.sub(" ", description)))
    text = " ".join(text.split()).replace(" ,", ",").strip(" .,:;–-")
    if ")" in text and "(" not in text:
        text = text.replace(")", "").strip()
    return re.sub(r"\w*[а-яіїєґ]\w*", lambda m: m[0].translate(_LATIN), text, flags=re.IGNORECASE)


def _name(group: pd.DataFrame) -> str:
    """Опис, який ужило найбільше замовників; описи з фасуванням чи кодами — лише коли інших немає."""
    texts = group["description"].map(_tidy)
    texts = texts[~pd.DataFrame({"t": texts.str.lower(), "e": group["entity"]}).duplicated()]
    clean = texts.str.lower()
    plain = clean[~clean.str.contains(r"\d(?!\d*(?:[.,]\d+)?\s*%)|\(", regex=True)]
    counts = (plain if len(plain) else clean).value_counts()
    best = min(counts[counts == counts.iloc[0]].index, key=lambda n: (len(n), n))
    written = texts[clean == best].value_counts().index[0]  # зі скороченнями великими літерами («ДСТУ»)
    if written.isupper():
        written = best
    return written[:1].upper() + written[1:]


def product_name(product: str, group: pd.DataFrame) -> str:
    packs = {name for _, name in PACK_CLASSES} | set(FORMS.values())
    return ", ".join([_name(group), *sorted(packs & set(product.split("|")))])


def comparable_groups(items: pd.DataFrame) -> pd.DataFrame:
    """Позиції товарів, які купують щонайменше `MIN_ENTITIES` замовників, з ознакою товару `product`."""
    df = items[items["words"].map(bool).astype(bool)]
    df = df.assign(product=["|".join(sorted(w)) for w in df["words"]])
    keys = ["product", "unit", "vat_included"]
    # рідкісних товарів тисячі: відсіюємо їх до решти перевірок
    df = df[df.groupby(keys)["entity"].transform("nunique") >= MIN_ENTITIES]
    return df[df["description"].map(is_specific).astype(bool)]


def typical_prices(items: pd.DataFrame) -> list[dict]:
    """Товари з достатньою кількістю замовників і стійкою ціною, найпоширеніші — перші."""
    df = comparable_groups(items)
    keys = ["product", "unit", "vat_included"]
    products: dict[str, list[dict]] = {}
    for (product, unit, vat), g in df.groupby(keys):
        buyers = int(g["entity"].nunique())
        found = price_range(g) if buyers >= MIN_ENTITIES else None
        if found is None:
            continue
        low, median, high = (round(float(p), 2) for p in found)
        products.setdefault(product, []).append(
            {
                "unit": unit,
                "vat": vat == "True",
                "low": low,
                "median": median,
                "high": high,
                "buyers": buyers,
                "shares": quantiles(buyer_prices(g)),
                "chart": histogram(buyer_prices(g), median, median * 2),
            }
        )
    descriptions = df[df["product"].isin(products)].groupby("product")[["description", "entity"]]
    out = [
        {
            "name": product_name(product, d),
            "prices": sorted(products[product], key=lambda p: (p["vat"], -p["buyers"], p["unit"])),
        }
        for product, d in descriptions
    ]
    out.sort(key=lambda p: (-max(v["buyers"] for v in p["prices"]), p["name"]))
    # та сама назва в різних груп (відмінність лише у відкинутих словах) — лишаємо поширенішу
    return list({p["name"].lower(): p for p in reversed(out)}.values())[::-1]
