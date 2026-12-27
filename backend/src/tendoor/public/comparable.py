"""Суворий відбір для публікації: чи справді ціну порівняно з таким самим товаром.

Для аудитора корисний довгий список кандидатів, а на відкритому сайті поруч із ціною стоїть назва
замовника, тому хибне порівняння (сухе молоко зі звичайним) неприпустиме. Показуємо лише те, для чого
є достатньо інших замовників з тими самими ознаками товару в описі, а сумнівне пропускаємо.
"""

import re

import numpy as np
import pandas as pd

from tendoor.ml.packaging import parse_pack
from tendoor.ml.pipeline import STOP_WORDS
from tendoor.ml.text import lemmatize

UNITS = ("KGM", "LTR")  # ціна «за штуку» залежить від невідомого фасування
MIN_ENTITIES = 8  # менше інших замовників — порівняння ненадійне
MAX_SPREAD = 3.0  # 90-й/10-й процентиль: за більшого розкиду «типової» ціни немає
MIN_RATIO = 1.5

# переліки й загальні назви: один рядок договору охоплює різні товари
_VAGUE = re.compile(
    r"\bпродукт|\bпродукці|\bхлібопродукт|різн|асорт|тощо|перелік|найменуван|накладн|супутн|згідно|специфікац"
    r"|\bкорм|подарун|кондитерськ\w* вироб|м.?ясопродукт"
    r"|круп[аи]\s*,|,\s*круп[аи]\s*$"  # «борошно, крупи»
    r"|\b(\w{3,})\b[^,]*,\s*\1\b"  # «сир кисломолочний, сир твердий»
    r"|\bта\b|\bі\b|\bй\b|\bабо\b|;",
    re.IGNORECASE,
)
# «йогурт, сметана»: частини переліку починаються з назв різних товарів
_PRODUCT = re.compile(
    r"(?:^|,)\s*(молок|сметан|йогурт|кефір|ряжанк|сир\b|масл|круп|крохмал|борошн|цук(?:ор|р)|сіл|рис\b|макарон|олі|філе|м.?яс|вершк(?!ов))",
    re.IGNORECASE,
)
_FILLERS = {
    *STOP_WORDS,
    "тм",
    "ваговий",
    "фасований",
    "фас",
    "гст",
    "гсту",
    "дк",
    "гатунок",
    "ґатунок",
    "вищий",
    "перший",
    "другий",
}


# те, що видно лише в повному описі: ґатунок, відсотки (жирність, вміст), скорочення «т/с», «ц/з», «б/г»
def _ranked(order: str, number: str, noun: str) -> re.Pattern:
    """«перший сорт», «сорт перший», «1-й сорт»."""
    text = rf"\b{order}\w*\s+(?:{noun})|\b(?:{noun})\w*:?\s+(?:{order}|{number}\b)"
    return re.compile(rf"{text}|\b{number}\s*(?:-?\w{{1,2}}\s+)?(?:{noun})", re.IGNORECASE)


_GRADES = {
    "ґ1": _ranked("перш", "[1і]", "[гґ]ат|сорт"),
    "ґ2": _ranked("друг", "(?:2|іі)", "[гґ]ат|сорт"),
    "ґв": re.compile(
        r"\bвищ\w*\s+(?:[гґ]ат|сорт)|\b(?:[гґ]ат|сорт)\w*:?\s+вищ|\bв\s*[/\\.]\s*(?:[гґс]\b|сорт)",
        re.IGNORECASE,
    ),
    # «тв. сортів», «тв.с.» — тверда пшениця, дорожча за звичайну
    "тверді сорти": re.compile(r"\bтв(?:ерд\w*)?\.?\s*(?:с\b|сорт)", re.IGNORECASE),
    "к1": _ranked("перш", "[1і]", "катег"),
    "к2": _ranked("друг", "(?:2|іі)", "катег"),
}
# «макарони т.с.», «макаронні вироби тв»; в інших товарах «т/с» — томатний соус
_DURUM = re.compile(r"\bт\s*[./\\]?\s*с\b|\bтв\b", re.IGNORECASE)
# «2,5-3,2%» — окрема ознака, а не 3,2%
_PERCENT = re.compile(r"(?:(\d+(?:[.,]\d+)?)\s*%?\s*[-–—]\s*)?(\d+(?:[.,]\d+)?)\s*%")
# у дрібній фасовці кілограм коштує значно дорожче: стаканчик йогурту не порівнюємо з літром
PACK_CLASSES = ((0.03, "до 30 г/мл"), (0.25, "до 250 г/мл"))
# різні написання того самого товару
_SAME = {
    "манка": {"круп", "манний"},
    "гречка": {"круп", "гречаний"},
    "перловка": {"круп", "перловий"},
    "пшоно": {"круп", "пшоняний"},
    "рис": {"круп", "рисовий"},
    "горох": {"круп", "гороховий"},
    "ячнева": {"ячний"},
    "макарон": {"макарони"},
    "макаронний": {"макарони"},
    "куриний": {"курячий"},
    "курок": {"курячий"},
    "листя": {"лист"},
    "солодковершковий": {"вершковий"},
    "вівсянка": {"круп", "вівсяний"},
    "ізюм": {"родзинка"},
    "фрукт": {"фруктовий"},
    "творог": {"сир", "кисломолочний"},
    **dict.fromkeys(("раф", "рафін", "рафінов"), {"рафінований"}),
    "круглозернистий": {"круглий"},
    "довгозернистий": {"довгий"},
    **dict.fromkeys(("солений", "солон"), {"солоний"}),
    **dict.fromkeys(("паніровочний", "панірований"), {"панірувальний"}),
    **dict.fromkeys(
        ("заморожений", "свіжоморожений", "свіжеморожений", "свіжозаморожений", "свіжозаморож"), {"морожений"}
    ),
}
# слова, які поряд із цим товаром нічого не уточнюють
_REDUNDANT = (
    ({"булгур", "кус", "арнаутка", "артек"}, {"круп"}),  # «крупа булгур» і «булгур»
    ({"булгур", "арнаутка", "артек"}, {"пшеничний"}),
    ({"сіль"}, {"кухонний", "харчовий", "кам'яна"}),
    ({"цукор"}, {"білий", "пісок", "кристалічний"}),
    ({"макарони"}, {"вироби", "пшениця"}),
    ({"борошно"}, {"пшеничний"}),  # житнє чи кукурудзяне так і називають
    ({"молоко"}, {"коров'ячий", "питний"}),
    ({"масло"}, {"вершковий"}),
    ({"олія"}, {"соняшниковий"}),
    ({"горошок"}, {"зелений"}),
    ({"какао"}, {"порошок"}),
    ({"оцет"}, {"столовий"}),
    ({"філе"}, {"м'ясо"}),
)
# надто загальні назви: ціни під ними різняться в рази
_TOO_BROAD = ({"сухар"}, {"ягода"}, {"цукерка", "шоколадний"}, {"ковбас", "варений"})
# літера, від якої залежить ціна, а окремим словом вона губиться
_LETTERS = (
    ("макарони", "група", re.compile(r"\bгруп\w*\s*[«\"]?\s*([абв])\b", re.IGNORECASE)),
    ("манний", "марка", re.compile(r"\bмарк\w*\s*[«\"]?\s*(мт|м|т)\b", re.IGNORECASE)),
)
_YEAST = re.compile(r"сух|прес|свіж", re.IGNORECASE)
_FISH = {"хек", "оселедець", "скумбрія", "минтай", "хокий", "лосось", "тріска"}  # «риба хек» і «хек»
_ABBR = re.compile(r"\b([а-яіїєґ])\s*[/\\]\s*([а-яіїєґ])\b", re.IGNORECASE)


# самі по собі ці слова не називають товар: хек і лосось, яловичина й курятина коштують по-різному
_GENERIC = {
    *("риба", "м'ясо", "крупа", "сухофрукт", "сухофрукти", "печиво", "цукерка", "сир", "ковбаса", "сосиска"),
    *("консерва", "приправа", "спеція", "напій", "чай", "кава", "хлібобулочний", "виріб", "овоч", "фрукт"),
    "морожений",
    "заморожений",
    "свіжоморожений",
    "свіжеморожений",
    "свіжозаморожений",
    "свіжозаморож",
    "охолоджений",
    "свіжий",
    "морський",
    # форми, до яких зводить слова морфологічний аналізатор
    *("круп", "ковбас", "ковбасний", "вироби", "рибний", "мясо", "мяса"),
    *("філе", "фарш"),
}


# «курятина» без частини туші: у договорі це і філе, і крило, а ціни різняться вдвічі
_MEAT = {
    *("курятина", "свинина", "яловичина", "телятина", "баранина", "індичатина", "говядина", "птиця"),
    *("курячий", "свинячий", "свинний", "яловичий", "телячий", "індичий", "кури", "кура", "курка"),
    *("курча", "індик", "індичка", "м'ясо", "мясо", "мяса", "морожений", "охолоджений", "свіжий"),
}
# на вагу ці товари помітно дешевші; решту за фасуванням не ділимо, бо різниця мала
_FORM_MATTERS = {"масло", "сир"}
FORMS = {"ваговий": "на вагу", "фасований": "у фасуванні", "фас": "у фасуванні"}


def is_specific(description: str) -> bool:
    return not _VAGUE.search(description) and len({p.lower() for p in _PRODUCT.findall(description)}) < 2


def keywords(description: str, description_clean: str) -> frozenset[str]:
    """Ознаки товару: змістовні слова, ґатунок, відсотки, скорочення (порожньо — опис загальний)."""
    words = lemmatize(description_clean.replace("’", "'")).split()
    found = frozenset(w for w in words if len(w) > 2 and w not in _FILLERS)
    if not found - _GENERIC or _unify(found) <= _MEAT:
        return frozenset()
    patterns = _GRADES.items()
    grades = {name for name, pattern in patterns if pattern.search(description)}
    percents = {
        "-".join(f"{float(p.replace(',', '.')):g}" for p in pair if p) + "%"
        for pair in _PERCENT.findall(description)
    }
    if percents:
        found -= {"жир", "жирність", "масовий", "частка"}  # «2,5% жирності» – те саме, що «2,5%»
    abbrs = {f"{a}/{b}".lower() for a, b in _ABBR.findall(description)} - {"в/г", "в/ґ", "в/с"}
    if "с/м" in abbrs:
        abbrs, found = abbrs - {"с/м"}, found | {"морожений"}
    if "б/г" in abbrs and found & _FISH:
        abbrs, found = abbrs - {"б/г"}, found | {"обезголовлений"}
    if "п/е" in abbrs:
        abbrs, found = abbrs - {"п/е"}, found | {"плівка", "поліетиленовий"}
    size = pack_class(description)
    if found & _FORM_MATTERS:
        found |= {FORMS[w] for w in words if w in FORMS}
    out = _unify(found)
    if out - {"морожений"} in _TOO_BROAD:
        return frozenset()
    for base, word, pattern in _LETTERS:
        if base in out and (letter := pattern.search(description)):
            out = (out - {word}) | {f"{word} {letter[1].lower()}"}
    if "дріжджі" in out and not _YEAST.search(description):
        return frozenset()  # сухі втричі дорожчі за пресовані
    if "макарони" in out and _DURUM.search(description):
        grades.add("тверді сорти")
        abbrs.discard("т/с")
    if "макарони" in out and "тверді сорти" in grades:
        out -= {"твердий"}
    return out | grades | percents | abbrs | ({size} if size else set())


def pack_class(description: str) -> str:
    pack = parse_pack(description)
    return next((name for limit, name in PACK_CLASSES if pack and pack[0] <= limit), "")


def _unify(words: frozenset[str]) -> frozenset[str]:
    out = frozenset().union(*(_SAME.get(w, {w}) for w in words))
    for goods, extra in _REDUNDANT:
        if out & goods:
            out -= extra
    if out & _FISH:
        out -= {"риба"}
        if {"без", "голови"} <= out:
            out = (out - {"без", "голови"}) | {"обезголовлений"}
        if out & {"тушка", "обезголовлений"}:  # тушка – це й є риба без голови
            out = (out - {"тушка"}) | {"обезголовлений"}
    return out


# загальна назва й дорожчий різновид, якого замовник міг не вказати
VARIANTS = (
    ("макарони", "тверді сорти", "з твердих сортів пшениці"),
    ("йогурт", "питний", "питний"),
    ("йогурт", PACK_CLASSES[1][1], "у стаканчиках до 250 г"),
)


def likely_variant(row: pd.Series, items: pd.DataFrame) -> dict | None:
    """Різновид товару, для якого така ціна звична, якщо опис його не називає."""
    for base, mark, name in VARIANTS:
        if base not in row["words"] or mark in row["words"]:
            continue
        same = items[
            (items["unit"] == row["unit"])
            & (items["vat_included"] == row["vat_included"])
            & (items["entity"] != row["entity"])
        ]
        same = same[[{base, mark} <= w for w in same["words"]]]
        if same["entity"].nunique() < MIN_ENTITIES:
            continue
        low, high = np.exp(np.log(same["price"]).groupby(same["entity"]).median().quantile([0.1, 0.9]))
        if row["price"] <= high:
            return {"name": name, "low": round(float(low), 2), "high": round(float(high), 2)}
    return None


def per_pack_ratio(row: pd.Series, peers: pd.DataFrame) -> float | None:
    """Різниця в ціні пакетика до 30 г: 8 г замість 11 г за ті самі гроші — не дорожча покупка."""
    pack = parse_pack(row["description"])
    if not pack or pack[0] > PACK_CLASSES[0][0]:
        return None
    sizes = [(parse_pack(d) or (np.nan,))[0] for d in peers["description"]]
    return float(row["price"] * pack[0] / (peers["price"] * sizes).median())


def is_average(price: float, quantity: float) -> bool:
    """Сума договору не ділиться на кількість: це середня ціна кількох сортів чи товарів одним рядком."""
    total = price * quantity
    # суму могли записати й без ПДВ, хоча ціна з ПДВ (і навпаки)
    return all(abs(round(price * k, 2) * quantity / k - total) > 0.011 for k in (1, 1.2, 1 / 1.2))


def find_same(row: pd.Series, items: pd.DataFrame, *, own: bool = True) -> pd.DataFrame:
    """Закупівлі того самого товару цим самим замовником (own) або рештою."""
    same = items["entity"] == row["entity"]
    return items[
        (items["unit"] == row["unit"])
        & (items["vat_included"] == row["vat_included"])
        & (same if own else ~same)
        & (items["words"] == row["words"])
    ]


def find_peers(row: pd.Series, items: pd.DataFrame) -> pd.DataFrame | None:
    """Позиції інших замовників з тими самими ознаками товару, одиницею й ПДВ; None — їх замало."""
    if not row["words"]:
        return None
    peers = find_same(row, items, own=False)
    return peers if peers["entity"].nunique() >= MIN_ENTITIES else None


def price_range(peers: pd.DataFrame) -> tuple[float, float, float] | None:
    """(10-й процентиль, медіана, 90-й процентиль) або None, якщо ціни надто різні.

    Кожен замовник має один голос: багато дрібних договорів однієї школи не зсувають медіану.
    """
    by_entity = np.log(peers["price"]).groupby(peers["entity"]).median()
    low, mid, high = np.exp(by_entity.quantile([0.1, 0.5, 0.9]))
    return (low, mid, high) if high / low <= MAX_SPREAD else None


def is_local_price(group: pd.DataFrame) -> bool:
    """Чи половина замовників платить ту саму ціну в одній області: це один постачальник, а не ринок."""
    buyers = group.drop_duplicates(["entity", "price"])
    same = buyers[buyers["price"].round(2) == buyers["price"].round(2).mode()[0]]
    return same["entity"].nunique() * 2 >= group["entity"].nunique() and same["region"].nunique() == 1
