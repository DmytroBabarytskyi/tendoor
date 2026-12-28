"""Статичні сторінки з цінами за видами продуктів: пошуковик не бачить екранів, які малює програма.

Сторінка об'єднує всі різновиди продукту, тож її адреса не змінюється, коли змінюються описи в довіднику.
Замовників тут не названо.
"""

import re
from datetime import date
from html import escape
from pathlib import Path
from urllib.parse import quote, urlsplit
from xml.sax.saxutils import escape as xml_escape

from tendoor.public.terms import SECTIONS, SINCE

DIR = "tsiny"
UNITS = {"KGM": "кг", "LTR": "л"}

# адреса, назва, які товари довідника сюди належать; товар потрапляє до першого виду, що підійшов.
# Адреси знає пошуковик: наявних не перейменовувати.
TOPICS = [
    (slug, name, re.compile(pattern, re.IGNORECASE))
    for slug, name, pattern in [
        ("maslo-vershkove", "Масло вершкове", r"^масло"),
        ("marharyn", "Маргарин", r"^маргарин"),
        ("oliia", "Олія соняшникова", r"^олія"),
        ("moloko", "Молоко", r"^молоко(?!.*згущ)"),
        ("smetana", "Сметана", r"^сметана"),
        ("kefir", "Кефір", r"^кефір"),
        ("yohurt", "Йогурт", r"^йогурт"),
        ("syr-kyslomolochnyi", "Сир кисломолочний", r"кисломолочн|^творог"),
        ("syr-tverdyi", "Сир твердий", r"^сир тверд"),
        ("kuriache-file", "Куряче філе та інше м’ясо курки", r"куряч|курк(?!ум)|куряти"),
        ("svynyna", "Свинина й сало", r"свин|^сало"),
        ("khek", "Риба хек", r"\bхек"),
        ("oseledets", "Оселедець", r"оселед"),
        ("khlib", "Хліб", r"^хліб"),
        ("sukhari", "Сухарі панірувальні", r"^сухарі"),
        ("boroshno", "Борошно пшеничне", r"^борошно"),
        ("makarony", "Макарони", r"^макарон|^вермішель|^локшина"),
        ("tsukor", "Цукор", r"^цукор"),
        ("sil", "Сіль", r"^сіль"),
        ("hrechka", "Гречка", r"греч"),
        ("rys", "Рис", r"\bрис\b|рисова"),
        ("manka", "Крупа манна", r"манна"),
        ("bulhur", "Булгур і кускус", r"булгур|кус-?кус"),
        ("pshenychna-krupa", "Крупа пшенична", r"крупа пшенична|крупа артек|арнаутка"),
        ("pshono", "Пшоно", r"^пшоно|пшоняна"),
        ("perlovka", "Перлова та ячна крупа", r"крупа (?:перлов|ячн|ячмін)"),
        ("kukurudziana-krupa", "Крупа кукурудзяна", r"крупа кукурудз"),
        ("vivsianka", "Вівсяні пластівці та крупа", r"вівсяні пластівці|крупа вівсян"),
        ("horokh", "Горох", r"^горох"),
        ("horoshok", "Горошок зелений", r"^горошок"),
        ("krokhmal", "Крохмаль", r"^крохмаль"),
        ("tomatna-pasta", "Томатна паста", r"томатна паста|паста томатна|соус томатний"),
        ("sik", "Сік", r"^сік|^сок|соки$"),
        ("chai", "Чай", r"^чай"),
        ("kakao", "Какао", r"^какао"),
        ("sukhofrukty", "Сухофрукти", r"родзин|ізюм|курага|чорнослив|сухофрукт|шипшина"),
        ("ohirky-kvasheni", "Огірки квашені та солоні", r"^огір"),
        ("kapusta-kvashena", "Капуста квашена", r"^капуста.*квашен"),
        ("pechyvo", "Печиво, вафлі та пряники", r"печиво|^вафлі|^пряник"),
        ("tsukerky", "Цукерки та солодощі", r"^цукерки|^шоколад|^зефір|^халва"),
        ("drizhdzhi", "Дріжджі сухі", r"^дріжджі"),
        (
            "spetsii",
            "Спеції та приправи",
            r"^перець|паприка|куркума|кориця|хмелі|орегано|лавровий|(?:кріп|петрушка|часник) сушен",
        ),
    ]
]
OTHER = "Інші продукти"
# різні товари під однією назвою: спільної звичайної ціни в них немає, тож називаємо кілька
MIXED = {"svynyna", "bulhur", "perlovka", "chai", "sukhofrukty", "pechyvo", "tsukerky", "spetsii"}

TERMS = "umovy.html"
WRAP = "mx-auto w-full max-w-6xl px-4 sm:px-6"
LINK = "text-primary underline underline-offset-4"
# той самий знак, що й Logo.tsx: бере кольори шапки
LOGO = (
    '<svg viewBox="0 0 32 32" class="size-8" aria-hidden="true">'
    '<rect width="32" height="32" rx="7" class="fill-primary"/>'
    '<rect x="5.5" y="5.5" width="21" height="5" rx="1.2" class="fill-primary-foreground"/>'
    '<path d="M10.7 12.6 21.3 15.2V27H10.7Z" class="fill-primary-foreground"/>'
    '<circle cx="18.2" cy="20.8" r="1.5" class="fill-primary"/></svg>'
)
H1 = "max-w-4xl text-[2rem] leading-[1.12] font-semibold text-balance sm:text-5xl"
ROW = "flex h-full min-h-18 items-center gap-3 py-3 hover:bg-accent/40 sm:gap-5 sm:px-3"


def money(value: float) -> str:
    text = f"{value:,.2f}".replace(",", "\u00a0").replace(".", ",")
    return text.rstrip("0").rstrip(",")


def _day(iso: str) -> str:
    return f"{date.fromisoformat(iso):%d.%m.%Y}"


def _buyers(n: int) -> str:
    one, few = n % 10 == 1 and n % 100 != 11, n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14)
    return f"{n} {'замовник' if one else 'замовники' if few else 'замовників'}"


def _main(product: dict) -> dict:
    return max(product["prices"], key=lambda v: v["buyers"])


def _vat(v: dict) -> str:
    return "з ПДВ" if v["vat"] else "без ПДВ"


def _per(v: dict) -> str:
    return f"грн/{UNITS.get(v['unit'], v['unit'])}"


def _check(product: dict) -> str:
    return "../#p=" + quote(product["name"], safe="")


def by_topic(products: list[dict]) -> dict[str, list[dict]]:
    """Товари довідника за видами, найпоширеніші – перші; ключ «» – ті, що не належать до жодного."""
    out: dict[str, list[dict]] = {}
    for p in sorted(products, key=lambda p: -_main(p)["buyers"]):
        slug = next((slug for slug, _, pattern in TOPICS if pattern.search(p["name"])), "")
        out.setdefault(slug, []).append(p)
    return out


def _spark(v: dict) -> str:
    """Розподіл цін розміром із рядок (як Spark на сайті): без хвоста, у якому 2 % замовників."""
    chart, median = v["chart"], v["median"]
    counts, total, seen = chart["counts"], sum(chart["counts"]), 0
    last = 0
    for last, n in enumerate(counts):  # noqa: B007
        seen += n
        if seen >= total * 0.98:
            break
    n = min(len(counts), max(last + 2, 8))
    end = chart["from"] + n * (chart["to"] - chart["from"]) / len(counts)
    top, width = max(1, *counts[:n]), 100 / n
    bars = "".join(
        f"M{i * width:.1f} 28v{-max(1.5, 26 * c / top):.1f}h{width * 0.78:.1f}V28z"
        for i, c in enumerate(counts[:n])
        if c
    )
    x = min(100, max(0, 100 * (median - chart["from"]) / ((end - chart["from"]) or 1)))
    return (
        '<svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true" '
        'class="h-8 w-14 shrink-0 sm:w-28">'
        f'<path d="{bars}" class="fill-bar/60"/><path d="M{x:.1f} 0V28" class="stroke-primary" '
        'stroke-width="2" vector-effect="non-scaling-stroke"/></svg>'
    )


def _stage(*parts: str) -> str:
    inner = f'<div class="{WRAP} pt-6 pb-8 sm:pt-10 sm:pb-12">{"".join(parts)}</div>'
    return f'<section class="border-b">{inner}</section>'


def _body(*parts: str) -> str:
    return f'<div class="{WRAP} py-6 sm:py-10">{"".join(parts)}</div>'


def _row(href: str, name: str, note: str, price: str, per: str, spark: str = "") -> str:
    return (
        f'<li class="border-b"><a class="{ROW}" href="{escape(href)}">'
        f'<span class="min-w-0 flex-1"><span class="font-medium break-words">{escape(name)}</span>'
        f'<span class="block text-sm text-muted-foreground tabular">{escape(note)}</span></span>'
        f'{spark}<span class="w-24 shrink-0 text-right leading-tight tabular">'
        f'<span class="block text-lg font-semibold">{price}</span>'
        f'<span class="text-sm text-muted-foreground">{per}</span></span></a></li>'
    )


def _list(rows: list[str]) -> str:
    return f'<ul class="mt-4 grid gap-x-10 border-t lg:grid-cols-2">{"".join(rows)}</ul>'


def _product_row(p: dict) -> str:
    v = _main(p)
    note = f"{money(v['low'])}–{money(v['high'])} грн, {_vat(v)}, {_buyers(v['buyers'])}"
    return _row(_check(p), p["name"], note, money(v["median"]), _per(v), _spark(v))


def _about(data: dict) -> str:
    return (
        '<h2 class="mt-8 text-lg font-semibold">Звідки ці ціни</h2>'
        '<p class="mt-1.5 max-w-3xl text-muted-foreground">Це договори шкіл, садочків, лікарень '
        f"та інших замовників у Prozorro з {_day(data['from'])} до {_day(data['to'])}. "
        "Звичайна ціна – медіана: половина замовників платить менше, половина більше. "
        "Це орієнтир, а не офіційна ціна: якість, обсяг і доставка можуть відрізнятися. "
        "Ціна без ПДВ зазвичай означає, що постачальник не є платником ПДВ: "
        "це повна ціна, 20 % додавати не треба. "
        f'<a class="{LINK}" href="../#about">Як ми рахуємо</a></p>'
    )


def _examples(products: list[dict]) -> str:
    return "; ".join(f"{p['name']} – {money(_main(p)['median'])} {_per(_main(p))}" for p in products[:3])


def _lead(slug: str, name: str, products: list[dict]) -> str:
    if slug in MIXED and len(products) > 1:
        return f"Звичайні ціни: {escape(_examples(products))}. Решта – у списку нижче."
    top = products[0]
    v = _main(top)
    named = "" if top["name"].lower() == name.lower() else f" ({escape(top['name'])})"
    text = (
        f'Звичайна ціна – <strong class="font-semibold">{money(v["median"])} {_per(v)}</strong> '
        f"{_vat(v)}{named}. "
        f"Більшість замовників платить від {money(v['low'])} до {money(v['high'])} грн. "
        f"У порівнянні {_buyers(v['buyers'])}."
    )
    if v["trend"]:
        before, now = v["trend"]
        text += (
            '</p><p class="mt-1 text-sm text-muted-foreground tabular">'
            f"Попередні 30 днів: {money(before)} грн, "
            f"останні 30 днів: {money(now)} грн."
        )
    return text


def _summary(slug: str, name: str, products: list[dict], to: str) -> str:
    """Опис, який пошуковик показує під назвою сторінки."""
    v = _main(products[0])
    if slug in MIXED and len(products) > 1:
        prices = f"Звичайні ціни: {_examples(products)}."
    else:
        prices = (
            f"{name}: звичайна ціна {money(v['median'])} {_per(v)} {_vat(v)}, "
            f"більшість замовників платить від {money(v['low'])} до {money(v['high'])} грн."
        )
    return f"{prices} За договорами в Prozorro до {_day(to)}."


def _topic_body(slug: str, name: str, products: list[dict], data: dict, others: str) -> str:
    button = (
        "inline-flex min-h-11 items-center rounded-md bg-primary px-5 font-medium "
        "text-primary-foreground hover:bg-primary/90"
    )
    mixed = slug in MIXED and len(products) > 1
    href = "../#check" if mixed else _check(products[0])
    return _stage(
        '<a class="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 '
        'hover:underline" href="./">← Ціни на всі продукти</a>'
        f'<h1 class="mt-2 {H1}">{escape(name)}: скільки платять у публічних закупівлях</h1>',
        f'<p class="mt-4 max-w-3xl tabular sm:text-lg">{_lead(slug, name, products)}</p>',
        f'<p class="mt-6"><a class="{button}" href="{escape(href)}">Порівняти свою ціну</a></p>',
    ) + _body(
        '<h2 class="text-xl font-semibold sm:text-2xl">Ціни за різновидами</h2>'
        '<p class="mt-1.5 text-sm text-muted-foreground">Назви – як у договорах. '
        "Виберіть найближчу до вашої: що більше замовників, то надійніше порівняння.</p>"
        f"{_list([_product_row(p) for p in products])}{_about(data)}"
        '<h2 class="mt-8 text-lg font-semibold">Ціни на інші продукти</h2>'
        f'<p class="mt-1.5 flex flex-wrap gap-x-5">{others}</p>'
    )


def _index_body(topics: list[tuple[str, str]], groups: dict[str, list[dict]], data: dict) -> str:
    rows = []
    for slug, name in topics:
        group = groups[slug]
        v = _main(group[0])
        price, note = money(v["median"]), f"{_vat(v)}, {_buyers(v['buyers'])}"
        if slug in MIXED and len(group) > 1:
            medians = [_main(p)["median"] for p in group]
            price, note = f"{money(min(medians))}–{money(max(medians))}", "залежно від товару"
        if len(group) > 1:
            note += f", різновидів: {len(group)}"
        spark = "" if slug in MIXED and len(group) > 1 else _spark(v)
        rows.append(_row(f"{slug}.html", name, note, price, _per(v), spark))
    rest = groups.get("", [])
    other = (
        f'<h2 class="mt-8 text-lg font-semibold">{OTHER}</h2>{_list([_product_row(p) for p in rest])}'
        if rest
        else ""
    )
    return _stage(
        f'<h1 class="{H1}">Ціни на продукти для шкіл, садочків і лікарень</h1>'
        '<p class="mt-3 max-w-2xl text-muted-foreground sm:text-lg">Скільки замовники зазвичай платять '
        "за продукти за відкритими даними Prozorro.</p>"
    ) + _body(_list(rows), other, _about(data))


def _terms_body() -> str:
    parts = []
    for anchor, title, topics in SECTIONS:
        items = "".join(
            f'<div><h3 class="font-semibold">{name}</h3>'
            + "".join(f'<p class="mt-1.5 text-muted-foreground">{p}</p>' for p in paragraphs)
            + "</div>"
            for name, paragraphs in topics
        )
        parts.append(
            f'<section id="{anchor}" class="scroll-mt-6 not-first:mt-12">'
            f'<h2 class="text-xl font-semibold sm:text-2xl">{title}</h2>'
            f'<div class="mt-5 grid gap-x-10 gap-y-7 md:grid-cols-2">{items}</div></section>'
        )
    return _stage(
        f'<h1 class="{H1}">Умови використання і приватність</h1>',
        f'<p class="mt-3 max-w-2xl text-muted-foreground sm:text-lg">Коротко: сайт безкоштовний, '
        f"порівняння – лише орієнтир, а даних про відвідувачів ми не збираємо. Діє з {SINCE}.</p>",
    ) + _body("".join(parts).replace("<a href", f'<a class="{LINK}" href'))


def _frame(body: str, home: str) -> str:
    tabs = [
        ("check", "Моя ціна"),
        ("buyers", "Мій заклад"),
        ("records", "Вищі ціни"),
        ("analysis", "Аналіз"),
        ("about", "Про сайт"),
    ]
    nav = "".join(
        f'<a class="{"max-sm:hidden " if view == "analysis" else ""}flex min-h-12 items-center '
        "text-[0.9375rem] font-medium whitespace-nowrap "
        f'text-muted-foreground hover:text-foreground" href="{home}#{view}">{title}</a>'
        for view, title in tabs
    )
    links = "".join(
        '<li><a class="inline-flex min-h-11 items-center text-foreground underline-offset-4 hover:underline" '
        f'href="{home}{href}">{title}</a></li>'
        for href, title in [
            (f"{DIR}/", "Ціни на всі продукти"),
            ("#analysis", "Аналіз цін"),
            ("#fix", "Повідомити про неточність"),
            ("#full", "Повна версія"),
            (TERMS, "Умови використання"),
            (f"{TERMS}#pryvatnist", "Приватність"),
        ]
    )
    return (
        '<div class="flex min-h-dvh flex-col">'
        f'<header class="border-b print:hidden"><div class="{WRAP} flex flex-wrap items-center '
        'justify-between gap-x-6 pt-3 sm:items-stretch sm:pt-0">'
        '<a class="flex min-h-11 items-center gap-2.5 max-sm:mb-3 sm:py-4" '
        f'href="{home}" aria-label="Tendoor, на початок">'
        f"{LOGO}"
        '<span class="font-serif text-xl font-semibold tracking-tight">Tendoor</span></a>'
        '<nav aria-label="Розділи" '
        'class="flex w-full justify-between gap-3 overflow-x-auto sm:w-auto sm:gap-7">'
        f'{nav}</nav></div></header><main class="flex-1">{body}</main>'
        f'<footer class="border-t print:hidden"><div class="{WRAP} flex flex-wrap justify-between gap-x-12 '
        'gap-y-6 py-10 text-sm text-muted-foreground">'
        '<p class="max-w-xs">Незалежний некомерційний проєкт. Не пов’язаний із Prozorro чи державними '
        f'органами.</p><ul class="grid gap-x-8 sm:grid-cols-2">{links}</ul></div></footer></div>'
    )


def _sub(pattern: str, text: str, html: str) -> str:
    """Заміна, яка мусить відбутися: інакше сторінка мовчки вийшла б із чужою адресою чи без стилів."""
    html, n = re.subn(pattern, lambda _: text, html, flags=re.DOTALL)
    if not n:
        raise ValueError(f"у index.html немає {pattern}")
    return html


def _page(template: str, title: str, description: str, body: str, *, url: str = "", home: str = "../") -> str:
    """Сторінка в оформленні сайту: шапка index.html (стилі, тема, правила безпеки) без програми.

    Без url сторінку не слід показувати в пошуку.
    """
    title, description = escape(title), escape(description)
    html = _sub(r"<title>.*?</title>", f"<title>{title}</title>", template)
    html = _sub(r'<script type="module".*?</script>\s*', "", html)
    html = _sub(r"<script>(?:(?!</script>).)*window\.early.*?</script>\s*", "", html)
    html = _sub(r"<body>.*</body>", f"<body>{_frame(body, home)}</body>", html)
    for attr, value in [
        ('name="description"', description),
        ('property="og:title"', title),
        ('property="og:description"', description),
        ('property="og:url"', escape(url)),
    ]:
        html = _sub(f'<meta {attr} content="[^"]*"', f'<meta {attr} content="{value}"', html)
    canonical = (
        f'<link rel="canonical" href="{escape(url)}"' if url else '<meta name="robots" content="noindex"'
    )
    html = _sub(r'<link rel="canonical" href="[^"]*"', canonical, html)
    return re.sub(r'(<link [^>]*href=")\./', lambda m: m[1] + home, html)


def write_pages(data: dict, site: Path) -> int:
    """Пише сторінки видів продуктів, їхній перелік, карту сайту й 404; повертає кількість сторінок."""
    template = (site / "index.html").read_text(encoding="utf-8")
    base = re.search(r'<link rel="canonical" href="([^"]+)"', template)[1]
    groups = by_topic(data["typical"])
    topics = [(slug, name) for slug, name, _ in TOPICS if slug in groups]
    folder = site / DIR
    folder.mkdir(exist_ok=True)
    urls = [base, f"{base}{DIR}/"]

    for slug, name in topics:
        others = "".join(
            f'<a class="{LINK} inline-flex min-h-11 items-center" href="{s}.html">{escape(n)}</a>'
            for s, n in topics
            if s != slug
        )
        v = _main(groups[slug][0])
        unit = UNITS.get(v["unit"], v["unit"])
        urls.append(f"{base}{DIR}/{slug}.html")
        html = _page(
            template,
            f"{name}: ціна за {unit} у публічних закупівлях – Tendoor",
            _summary(slug, name, groups[slug], data["to"]),
            _topic_body(slug, name, groups[slug], data, others),
            url=urls[-1],
        )
        (folder / f"{slug}.html").write_text(html, encoding="utf-8")

    index = _page(
        template,
        "Ціни на продукти для шкіл, садочків і лікарень – Tendoor",
        "Скільки школи, садочки й лікарні зазвичай платять за масло, крупи, м’ясо, молоко та інші продукти. "
        f"За договорами в Prozorro до {_day(data['to'])}.",
        _index_body(topics, groups, data),
        url=urls[1],
    )
    (folder / "index.html").write_text(index, encoding="utf-8")

    # 404 відкривається за будь-якою адресою, тож шляхи в ній – від кореня
    home = urlsplit(base).path
    lost = _page(
        template,
        "Сторінку не знайдено – Tendoor",
        "Такої сторінки немає.",
        _stage(f'<h1 class="{H1}">Такої сторінки немає</h1>')
        + _body(
            "<p>Можливо, цього продукту зараз замало в договорах. "
            f'Подивіться <a class="{LINK}" href="{home}{DIR}/">ціни на всі продукти</a> або '
            f'<a class="{LINK}" href="{home}">порівняйте свою ціну</a>.</p>'
        ),
        home=home,
    )
    (site / "404.html").write_text(lost, encoding="utf-8")

    urls.append(base + TERMS)
    terms = _page(
        template,
        "Умови використання і приватність – Tendoor",
        "Як можна користуватися Tendoor, що означають порівняння цін і чому ми не збираємо "
        "даних про відвідувачів.",
        _terms_body(),
        url=urls[-1],
        home="./",
    )
    (site / TERMS).write_text(terms, encoding="utf-8")

    entries = "".join(f"<url><loc>{xml_escape(u)}</loc><lastmod>{data['to']}</lastmod></url>" for u in urls)
    (site / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{entries}</urlset>\n',
        encoding="utf-8",
    )
    return len(urls) - 1
