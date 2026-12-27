"""Остання перевірка перед показом: чи не змінили сторони договір після того, як ми зібрали закупівлю."""

import logging
import re

import httpx

from tendoor.infra.prozorro import ProzorroClient
from tendoor.public.build import MIN_DIFF

log = logging.getLogger(__name__)

MAX_FAILED_SHARE = 0.1  # більше невдалих запитів — API недоступний, сайт не оновлюємо
TOLERANCE = 0.01


# товари, з яких починаються частини переліку в назві закупівлі: «рис, борошно, гречка»
_GOODS = re.compile(
    r"(молок|сметан|йогурт|кефір|ряжанк|сир\b|масл[оа]\b|борошн|цук(?=[ор])|сіль\b|рис\b|олі[яї]\b|греч|булгур|пшон|кус"
    r"|сочев|артек|хліб\b|сік\b|макарон)\w*\W*([^\W\d]*)",
    re.IGNORECASE,
)
# різновид, який замовник назвав лише в заголовку
_SUBTYPE = re.compile(r"panko|панко|питн|тверд\w* сорт|безлактоз|безглютен|органічн", re.IGNORECASE)


def names_other_goods(title: str, description: str) -> bool:
    """Чи видно з назви закупівлі, що єдиний рядок договору охоплює інші товари або дорожчий різновид."""
    title, description = title.lower().replace("’", "'"), description.lower().replace("’", "'")
    if any(m not in description for m in _SUBTYPE.findall(title)):
        return True
    kinds: dict[str, set[str]] = {}
    for part in re.split(r"[,;/()\n«»\"]", title):
        if found := _GOODS.match(part.strip()):
            kinds.setdefault(found[1], set()).add(found[2])
    # «сир твердий, сир м'який»: той самий товар у двох різновидах
    return any(good not in description or len(sub - {""}) > 1 for good, sub in kinds.items())


def is_general_title(title: str, description: str) -> bool:
    """Чи назва закупівлі («Продукти харчування») не згадує єдиного товару, який у ній записано."""

    def plain(text: str) -> str:
        # «соки», «солі»: у цих словах змінюється корінь
        return re.sub(r"['’]", "", text.lower()).replace("сок", "сік").replace("солі", "сіль")

    words = re.findall(r"[^\W\d_]{3,}", plain(description))
    stems = {w[: 3 if len(w) < 6 else 4] for w in words}
    return bool(title and stems) and not any(s in plain(title) for s in stems)


def _amount(value: dict | None) -> float:
    return float((value or {}).get("amount") or 0)


def current_scale(record: dict, tender: dict, contracts: list[dict]) -> float | None:
    """У скільки разів змінився обсяг за чинним договором; None — ціна чи склад договору вже інші."""
    item_id = record["id"].removeprefix(f"{tender['id']}-")
    before = next((i for i in tender.get("items") or [] if i.get("id") == item_id), None)
    found = [(c, i) for c in contracts for i in c.get("items") or [] if i.get("id") == item_id]
    if before is None or not before.get("quantity") or len(found) != 1:
        return None
    contract, item = found[0]
    # terminated без причини — договір виконано, з причиною — розірвано
    if contract["status"] not in ("active", "terminated") or contract.get("terminationDetails"):
        return None
    if item.get("description") != before.get("description") or not item.get("quantity"):
        return None
    if (item.get("unit") or {}).get("code") != (before.get("unit") or {}).get("code"):
        return None
    if (contract.get("value") or {}).get("valueAddedTaxIncluded", record["vat"]) != record["vat"]:
        return None
    scale = float(item["quantity"]) / float(before["quantity"])
    expected = record["price"] * record["quantity"] * scale
    priced = [
        _amount((i.get("unit") or {}).get("value")) * float(i.get("quantity") or 0) for i in contract["items"]
    ]
    if _amount((item.get("unit") or {}).get("value")):
        own = _amount(item["unit"]["value"]) * float(item["quantity"])
        ok = all(priced) and _close(own, expected) and _close(sum(priced), _amount(contract.get("value")))
    else:
        # ціни за одиницю немає — її виводимо із суми договору лише для єдиної позиції
        ok = len(contract["items"]) == 1 and _close(_amount(contract.get("value")), expected)
    return scale if ok else None


def _close(value: float, expected: float) -> bool:
    """Чи збігаються суми, зокрема коли одна з них без ПДВ."""
    return expected > 0 and any(abs(value / expected / k - 1) <= TOLERANCE for k in (1, 1 / 1.2))


def _gone(doc: object) -> bool:
    return isinstance(doc, httpx.HTTPStatusError) and doc.response.status_code in (404, 410)


async def verify(
    data: dict, evidence: list[dict], client: ProzorroClient, known: dict[str, list[float]] | None = None
) -> tuple[dict, list[dict], dict[str, list[float]]]:
    """Прибирає записи, чий договір змінився по суті, і оновлює обсяг там, де змінився лише він.

    known — результат попередньої звірки (запис → ціна й зміна обсягу): якщо API недоступний, беремо його,
    щоб прихований за скаргою запис зник із сайту й тоді.
    """
    known, checked = known or {}, {}
    records = data["anomalies"]
    ids = list(dict.fromkeys(r["id"].split("-", 1)[0] for r in records))
    docs = dict(zip(ids, await client.get_tenders(ids), strict=True))
    refs = {t: [c["id"] for c in d.get("contracts") or []] for t, d in docs.items() if isinstance(d, dict)}
    flat = [c for cs in refs.values() for c in cs]
    contracts = dict(zip(flat, await client.get_contracts(flat), strict=True))

    kept, failed, mixed = [], 0, set()
    for r in records:
        tid = r["id"].split("-", 1)[0]
        found = [contracts[c] for c in refs.get(tid, [])]
        if any(_gone(d) for d in [docs[tid], *found]):
            # документ прибрали з Prozorro: попередній результат уже не чинний; багато таких – ознака збою
            scale = None
            failed += 1
        elif tid not in refs or any(isinstance(c, Exception) for c in found):
            price, scale = known.get(r["id"], (None, None))
            if price != r["price"]:
                log.warning("%s: не вдалося звірити договір, запис не показуємо", r["code"])
                failed += 1
                continue
        else:
            scale = current_scale(r, docs[tid], found)
            title = docs[tid].get("title") or ""
            if len(docs[tid]["items"]) == 1 and is_general_title(title, r["description"]):
                r = r | {"doubts": [*r["doubts"], "general"]}
            if len(docs[tid]["items"]) == 1 and names_other_goods(title, r["description"]):
                log.info("%s: у назві закупівлі інший товар: %s", r["code"], docs[tid]["title"])
                mixed.add((r["entity"], r["description"], r["price"]))
                scale = None
        if scale is None:
            log.info("%s: запис не пройшов звірки", r["code"])
            continue
        checked[r["id"]] = [r["price"], scale]
        r = r | {"quantity": round(r["quantity"] * scale, 4), "diff": round(r["diff"] * scale)}
        if r["diff"] >= MIN_DIFF:
            kept.append(r)
    # той самий заклад, товар і ціна в іншій закупівлі — той самий різновид, хоч там його й не названо
    kept = [r for r in kept if (r["entity"], r["description"], r["price"]) not in mixed]
    if failed > max(3, MAX_FAILED_SHARE * len(records)):
        raise RuntimeError(f"не вдалося звірити {failed} із {len(records)} записів")
    shown = {r["id"] for r in kept}
    return data | {"anomalies": kept}, [e for e in evidence if e["id"] in shown], checked
