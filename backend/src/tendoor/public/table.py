"""Ті самі дані сайту таблицею Excel — для тих, кому зручніше рахувати й фільтрувати самостійно."""

from datetime import date, datetime
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font

from tendoor.services.reports import fill_sheet

UNIT_NAMES = {"KGM": "кг", "LTR": "л"}
VAT = {True: "з ПДВ", False: "без ПДВ"}
FACTOR_NAMES = {
    "price": "різниця в ціні",
    "peers": "схожі закупівлі",
    "text": "опис",
    "unit": "одиниця й фасування",
    "volume": "обсяг і дата",
}
ABOUT = [
    "Tendoor: ціни на продукти в публічних закупівлях",
    "Дані: завершені закупівлі Prozorro з {from} до {to}. Сформовано {generated}.",
    "Це автоматичне порівняння відкритих даних. Воно не є висновком про порушення, переплату чи чиюсь вину.",
    "Перш ніж робити висновки або поширювати, перегляньте документи в Prozorro.",
    "На ціну можуть впливати якість, фасування, доставка, обсяг і дата. Різниця від 3 разів часто означає "
    "помилку в одиниці виміру.",
    "Бал незвичності (0–100) показує, наскільки ціна виділяється серед схожих. "
    "Це оцінка моделі, а не ймовірність порушення.",
    "Записи могли змінитися після завантаження. Актуальні дані – на сайті.",
]


def is_unit_doubt(a: dict) -> bool:
    """Ціна надто далеко від звичайних (як у data.ts сайту)."""
    return a["ratio"] >= 3 or a["price"] >= 2 * a["high"] or "pack" in a["doubts"]


def _doubts(a: dict) -> list[str]:
    found = ["можлива помилка в одиниці виміру"] if is_unit_doubt(a) else []
    if "average" in a["doubts"]:
        found.append("можливо, середня ціна кількох сортів чи товарів")
    if "general" in a["doubts"]:
        found.append("назва закупівлі загальна: можливо, ціна охоплює кілька товарів")
    if v := a["variant"]:
        found.append(f"для товару «{v['name']}» звичні {v['low']}–{v['high']} грн")
    return found


def _day(iso: str) -> date:
    return date.fromisoformat(iso)


def write_table(data: dict, path: Path) -> None:
    wb = Workbook()
    about = wb.active
    about.title = "Про таблицю"
    dates = {
        "from": f"{_day(data['from']):%d.%m.%Y}",
        "to": f"{_day(data['to']):%d.%m.%Y}",
        "generated": f"{datetime.fromisoformat(data['generated']):%d.%m.%Y}",
    }
    for line in ABOUT:
        about.append([line.format(**dates)])
        about.cell(about.max_row, 1).alignment = Alignment(wrap_text=True, vertical="top")
    about["A1"].font = Font(bold=True, size=14)
    about.column_dimensions["A"].width = 100

    fill_sheet(
        wb.create_sheet("Вищі за звичайні"),
        [
            *("Товар", "Замовник", "Область", "Дата", "Ціна, грн", "Одиниця", "ПДВ", "Звичайна ціна, грн"),
            *("Різниця, разів", "Кількість", "Різниця, грн", "Замовників у порівнянні", "Бал незвичності"),
            *("Що вплинуло на бал", "Можливе пояснення різниці", "Пояснення замовника", "Prozorro"),
        ],
        [
            [
                *(a["description"], a["entity"], a["region"], _day(a["date"]), a["price"]),
                *(UNIT_NAMES[a["unit"]], VAT[a["vat"]], a["median"], a["ratio"], a["quantity"], a["diff"]),
                *(a["compared"], a["score"]),
                "; ".join(f"{FACTOR_NAMES[f['name']]} {f['points']:+d}" for f in a["factors"]),
                "; ".join(_doubts(a)),
                a["note"],
                f"https://prozorro.gov.ua/tender/{a['code']}",
            ]
            for a in data["anomalies"]
        ],
        [45, 45, 20, 12, 11, 10, 10, 12, 10, 12, 12, 14, 13, 40, 12, 30, 55],
    )
    fill_sheet(
        wb.create_sheet("Звичайні ціни"),
        [
            *("Товар", "Одиниця", "ПДВ", "Звичайна ціна, грн"),
            *("Більшість цін від, грн", "Більшість цін до, грн", "Замовників"),
        ],
        [
            [
                *(p["name"], UNIT_NAMES[v["unit"]], VAT[v["vat"]]),
                *(v["median"], v["low"], v["high"], v["buyers"]),
            ]
            for p in data["typical"]
            for v in p["prices"]
        ],
        [50, 10, 10, 14, 14, 14, 12],
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(path)
