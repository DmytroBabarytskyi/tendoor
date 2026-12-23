"""Суворий відбір для публікації: чи справді ціну порівняно з таким самим товаром.

Для аудитора корисний довгий список кандидатів, а на відкритому сайті поруч із ціною стоїть назва
замовника, тому хибне порівняння (сухе молоко зі звичайним) неприпустиме. Показуємо лише те, для чого
є достатньо інших замовників з тими самими ознаками товару в описі, а сумнівне пропускаємо.
"""

import re

import numpy as np
import pandas as pd

from tendoor.ml.pipeline import STOP_WORDS
from tendoor.ml.text import lemmatize

UNITS = ("KGM", "LTR")  # ціна «за штуку» залежить від невідомого фасування
MIN_ENTITIES = 8  # менше інших замовників — порівняння ненадійне
MAX_SPREAD = 3.0  # 90-й/10-й процентиль: за більшого розкиду «типової» ціни немає
MIN_RATIO = 1.5

# переліки й загальні назви: один рядок договору охоплює різні товари
_VAGUE = re.compile(
    r"\bпродукт|\bпродукці|\bхлібопродукт|різн|асорт|тощо|перелік|найменуван|накладн|супутн|згідно|специфікац"
    r"|круп[аи]\s*,|,\s*круп[аи]\s*$"  # «борошно, крупи»
    r"|\b(\w{3,})\b[^,]*,\s*\1\b"  # «сир кисломолочний, сир твердий»
    r"|\bта\b|\bі\b|\bй\b|\bабо\b|;",
    re.IGNORECASE,
)
_FILLERS = {
    *STOP_WORDS,
    "тм",
    "ваговий",
    "фасований",
    "дк",
    "гатунок",
    "ґатунок",
    "вищий",
    "перший",
    "другий",
}
# те, що видно лише в повному описі: ґатунок, відсотки (жирність, вміст), скорочення «т/с», «ц/з», «б/г»
_GRADES = {
    "ґ1": re.compile(r"\bперш\w*\s+(?:[гґ]ат|сорт)|\b[1і]\s*(?:-?\w{1,2}\s+)?(?:[гґ]ат|сорт)", re.IGNORECASE),
    "ґ2": re.compile(r"\bдруг\w*\s+(?:[гґ]ат|сорт)|\b2\s*(?:-?\w{1,2}\s+)?(?:[гґ]ат|сорт)", re.IGNORECASE),
    "ґв": re.compile(r"\bвищ\w*\s+(?:[гґ]ат|сорт)|\bв\s*[/\\.]\s*(?:[гґс]\b|сорт)", re.IGNORECASE),
}
_PERCENT = re.compile(r"(\d+(?:[.,]\d+)?)\s*%")
_ABBR = re.compile(r"\b([а-яіїєґ])\s*[/\\]\s*([а-яіїєґ])\b", re.IGNORECASE)


# самі по собі ці слова не називають товар: хек і лосось, яловичина й курятина коштують по-різному
_GENERIC = {
    *("риба", "м'ясо", "крупа", "сухофрукт", "сухофрукти", "печиво", "цукерка", "сир", "ковбаса", "сосиска"),
    *("консерва", "приправа", "спеція", "напій", "чай", "кава", "хлібобулочний", "виріб", "овоч", "фрукт"),
    "морожений",
    "заморожений",
    "свіжоморожений",
    "охолоджений",
    "свіжий",
    "морський",
}


def is_specific(description: str) -> bool:
    return not _VAGUE.search(description)


def keywords(description: str, description_clean: str) -> frozenset[str]:
    """Ознаки товару: змістовні слова, ґатунок, відсотки, скорочення (порожньо — опис загальний)."""
    words = lemmatize(description_clean.replace("’", "'")).split()
    found = frozenset(w for w in words if len(w) > 2 and w not in _FILLERS)
    if not found - _GENERIC:
        return frozenset()
    grades = {name for name, pattern in _GRADES.items() if pattern.search(description)}
    percents = {f"{float(p.replace(',', '.')):g}%" for p in _PERCENT.findall(description)}
    abbrs = {f"{a}/{b}".lower() for a, b in _ABBR.findall(description)} - {"в/г", "в/ґ", "в/с"}
    return found | grades | percents | abbrs


def find_peers(row: pd.Series, items: pd.DataFrame) -> pd.DataFrame | None:
    """Позиції інших замовників з тими самими ознаками товару, одиницею й ПДВ; None — їх замало."""
    if not row["words"]:
        return None
    peers = items[
        (items["unit"] == row["unit"])
        & (items["vat_included"] == row["vat_included"])
        & (items["entity"] != row["entity"])
        & (items["words"] == row["words"])
    ]
    return peers if peers["entity"].nunique() >= MIN_ENTITIES else None


def price_range(peers: pd.DataFrame) -> tuple[float, float, float] | None:
    """(10-й процентиль, медіана, 90-й процентиль) або None, якщо ціни надто різні.

    Кожен замовник має один голос: багато дрібних договорів однієї школи не зсувають медіану.
    """
    by_entity = np.log(peers["price"]).groupby(peers["entity"]).median()
    low, mid, high = np.exp(by_entity.quantile([0.1, 0.5, 0.9]))
    return (low, mid, high) if high / low <= MAX_SPREAD else None
