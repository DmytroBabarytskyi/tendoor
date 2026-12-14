"""Пакети для ізольованої повторної сліпої розмітки (окремі екземпляри моделей, без доступу до репозиторію).

    python make_batches.py <каталог_виводу> <seed> [розмір_пакета] [файл_карток]

Кожен пакет — текстовий файл: роль і протокол розмітки, далі картки з blind_cards.json (ті самі поля, що
бачив розмітник сліпого раунду) у перемішаному порядку. Розмітник читає лише свій пакет і записує JSON
{item_id: [status, reason, коментар]}.
"""

import json
import random
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent

ROLE = """Ти — аудитор Державної аудиторської служби України. Ти перевіряєш ціни за одиницю товарних позицій
у публічних закупівлях Prozorro і вирішуєш, на які позиції аудитору варто звернути увагу.

Для кожної картки нижче постав мітку за протоколом.

ПРОТОКОЛ
- confirmed — аудитору варто звернути увагу на ціну за одиницю; причина (reason):
  - overpriced — ціна помітно вища за порівнянні товари (орієнтир: понад ~2× від типової з урахуванням опису, сорту, фасовки);
  - underpriced — помітно нижча (орієнтир: менше ~0,4× від типової) без пояснення в описі;
  - unit_error — ціна явно відповідає іншій одиниці (упаковка, грам, тонна, увесь лот);
  - data_error — інша помилка даних (сума лоту як ціна за одиницю, нереалістичні обсяг чи ціна).
- not_anomaly (reason: justified) — ціна правдоподібна для такого товару.
- needs_review (reason: other) — з наявних даних судити неможливо (узагальнений опис «продукти різні» без змісту тощо).
Орієнтири ×2 / ×0,4 не механічні: дорожчі сорти, органічна продукція, дрібна фасовка чи доставка, зазначені в описі,
пояснюють відхилення.

ПОЛЯ КАРТКИ
id; опис позиції; назва закупівлі; замовник; код ДК 021 (CPV); ціна й одиниця з документа; обсяг; джерело ціни
(contract — договір, item — ціна за одиницю в позиції, expected — очікувана вартість); ціна в базовій одиниці
(KGM — кілограм, LTR — літр, H87 — штука тощо); аналоги — позиції з тим самим кодом ДК 021 (або ширшою
категорією, рівень вказано) і тією ж базовою одиницею: кількість, медіана, p10–p90 і 8 випадкових прикладів
«опис = ціна в базовій одиниці».

ВІДПОВІДЬ
JSON-об'єкт для всіх карток пакета: {"<id>": ["<status>", "<reason>", "<коментар українською, до 12 слів>"], ...}
"""


def card_text(c: dict) -> str:
    p = c["peers"]
    rng_ = f"{p['p10']:.2f}–{p['p90']:.2f}" if p["p10"] is not None else "—"
    med = f"{p['median']:.2f}" if p["median"] is not None else "—"
    ex = "; ".join(p["examples"])
    return (f"id {c['item_id']} | {c['desc']} | закупівля: {c['tender_title']} | замовник: {c['entity']} | "
            f"ДК 021: {c['cpv']} | {c['doc_price']} грн за {c['doc_unit']} | обсяг {c['qty']} | "
            f"джерело ціни: {c['price_source']} | {c['price_base']} грн/{c['base_unit']}\n"
            f"  аналоги (рівень коду {p['cpv_level']}, n={p['n']}): медіана {med}, p10–p90 {rng_}; приклади: {ex}")


def main() -> None:
    out, seed = Path(sys.argv[1]), int(sys.argv[2])
    size = int(sys.argv[3]) if len(sys.argv) > 3 else 100
    cards = json.load(open(sys.argv[4] if len(sys.argv) > 4 else HERE.parent / "blind_cards.json", encoding="utf8"))
    out.mkdir(parents=True, exist_ok=True)
    random.Random(seed).shuffle(cards)
    for k in range(0, len(cards), size):
        part = cards[k:k + size]
        text = ROLE + f"\nКАРТКИ ({len(part)})\n\n" + "\n\n".join(card_text(c) for c in part) + "\n"
        (out / f"batch_{seed}_{k // size}.txt").write_text(text, encoding="utf8")
    print(f"{len(cards)} карток -> {out}")


if __name__ == "__main__":
    main()
