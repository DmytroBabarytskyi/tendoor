"""Збір завершених закупівель за ковзне вікно: спершу найновіші доби, потім — пропущені старіші.

Кожен запуск сам визначає, яких діб бракує, тож пропущений чи перерваний запуск не потребує
втручання: наступний доробить решту.
"""

import logging
import re
import time
from datetime import UTC, date, datetime, timedelta

import httpx

from tendoor.infra.prozorro import ProzorroClient
from tendoor.public.screening import (
    MAX_DESCRIPTION,
    clean_text,
    has_personal_data,
    is_military,
    is_private_buyer,
)
from tendoor.public.store import Store
from tendoor.services.normalization import (
    ContractRec,
    NormalizedTender,
    matches_filter,
    normalize_tender,
)
from tendoor.services.sync import KYIV, SyncService

log = logging.getLogger(__name__)

WINDOW_DAYS = 60  # як у вибірці, на якій перевірено метод (research/)
CPV_PREFIXES = ["15"]  # продукти харчування: для них навчено модель ранжування
MAX_AGE_DAYS = 180  # давно оголошені тендери, змінені лише тепер, мають застарілі ціни
MAX_ERROR_SHARE = 0.02
MAX_FAILED_DAYS = 3  # стільки невдалих діб за запуск означають, що API недоступний
BATCH = 200
# найтихіша неділя дає близько 500 завершених закупівель; менше — API віддав порожню чи неповну стрічку
MIN_TENDERS = 50
MIN_FOOD_TENDERS = 30  # стільки закупівель продуктів без жодної позиції — змінився формат даних

# код одиниці → (базова одиниця, множник); решта одиниць — самі собі базові (як у довіднику unit БД)
UNIT_FACTORS = {
    "GRM": ("KGM", 0.001),
    "MGM": ("KGM", 0.000001),
    "TNE": ("KGM", 1000.0),
    "DTN": ("KGM", 100.0),
    "MLT": ("LTR", 0.001),
    "DMQ": ("LTR", 1.0),
}


class DayFailedError(RuntimeError):
    """Забагато помилок завантаження: добу не зараховано, її повторить наступний запуск."""


def _adds_up(nt: NormalizedTender, contract: ContractRec) -> bool:
    """Чи сходяться ціни позицій із сумою договору (з ПДВ або без): інакше замовник помилився у введенні."""
    items = [it for it in nt.items if it.prozorro_contract_id == contract.prozorro_contract_id]
    if not contract.amount or any(it.unit_price is None or it.quantity is None for it in items):
        return False
    if any(it.vat_included != contract.vat_included for it in items):
        return False  # ціна позначена без ПДВ, а договір — з ПДВ (або навпаки)
    share = float(sum(it.unit_price * it.quantity for it in items) / contract.amount)
    return any(abs(share / expected - 1) <= 0.01 for expected in (1, 1 / 1.2))


def tender_rows(doc: dict, day: date, prefixes: list[str]) -> list[dict]:
    """Позиції тендера з ціною за чинним договором; очікувані ціни на публічний сайт не потрапляють."""
    nt = normalize_tender(doc)
    published = nt.date_published.astimezone(KYIV).date()
    if is_military(nt.entity.name, nt.entity.kind) or is_private_buyer(nt.entity.name):
        return []
    if nt.currency != "UAH" or (day - published).days > MAX_AGE_DAYS:
        return []
    active = {c.prozorro_contract_id for c in nt.contracts if c.status == "active" and _adds_up(nt, c)}
    # лише код юридичної особи (8 цифр): десятизначний — це податковий номер людини
    edrpou = nt.entity.edrpou if re.fullmatch(r"(?!0{8})\d{8}", nt.entity.edrpou) else ""
    rows = []
    for it in nt.items:
        if (
            it.prozorro_contract_id not in active
            or it.price_source not in ("contract", "unit_value")
            or not it.unit_price
            or not it.quantity
            or it.unit_price <= 0
            or it.quantity <= 0
            or not it.unit_code
            or it.vat_included is None  # ціни з ПДВ і без нього не можна порівнювати
            or len(it.description) > MAX_DESCRIPTION
            or is_military("", description=it.description)
            or has_personal_data(it.description)
            or not (it.cpv_code or "").startswith(tuple(prefixes))
        ):
            continue
        unit, factor = UNIT_FACTORS.get(it.unit_code, (it.unit_code, 1.0))
        rows.append(
            {
                "item_id": f"{nt.prozorro_id}-{it.prozorro_item_id}",
                "tender_id": nt.prozorro_id,
                "tender_code": nt.tender_code,
                "entity": clean_text(nt.entity.name),
                "region": nt.entity.region or "",
                "entity_code": edrpou,
                "description": clean_text(it.description),
                "description_clean": it.description_clean,
                "cpv_code": it.cpv_code,
                "base_unit_code": unit,
                "unit_price_base": float(it.unit_price) / factor,
                "quantity_base": float(it.quantity) * factor,
                "price_source": it.price_source,
                "vat_included": str(it.vat_included),
                # однаковий формат для всіх рядків: без мікросекунд pandas не розбере стовпець
                "date_published": nt.date_published.isoformat(timespec="microseconds"),
                "day": day.isoformat(),
            }
        )
    return rows


async def collect_day(client: ProzorroClient, day: date, prefixes: list[str]) -> tuple[list[dict], set, dict]:
    start, until = SyncService.period(day, day)
    ids: dict[str, None] = {}
    async for page in client.feed(start, until, limit=1000, opt_fields="status"):
        ids |= dict.fromkeys(e.id for e in page.entries if e.status == "complete")
    if len(ids) < MIN_TENDERS:
        raise DayFailedError(f"у стрічці лише {len(ids)} завершених закупівель")
    todo, rows, errors, food = list(ids), [], 0, 0
    for i in range(0, len(todo), BATCH):
        batch = todo[i : i + BATCH]
        for tender_id, doc in zip(batch, await client.get_tenders(batch), strict=True):
            if isinstance(doc, Exception):
                log.warning("Тендер %s не завантажено: %s", tender_id, doc)
                errors += 1
            elif matches_filter(doc, prefixes, []):
                food += 1
                try:
                    rows += tender_rows(doc, day, prefixes)
                except Exception:
                    log.exception("Тендер %s не розібрано", tender_id)
                    errors += 1
        if errors > max(5, MAX_ERROR_SHARE * len(todo)):
            raise DayFailedError(f"{errors} помилок на {i + len(batch)} тендерів")
    if food >= MIN_FOOD_TENDERS and not rows:
        raise DayFailedError(f"{food} закупівель продуктів, але жодної придатної позиції")
    return rows, set(todo), {"tenders": len(todo), "items": len(rows), "errors": errors}


async def collect(
    store: Store,
    client: ProzorroClient,
    budget_min: float,
    *,
    today: date | None = None,
    window_days: int = WINDOW_DAYS,
    prefixes: list[str] = CPV_PREFIXES,
    clock=time.monotonic,
) -> int:
    """Збирає доби, яких бракує, доки вистачає часу; повертає кількість зібраних діб."""
    today = today or datetime.now(UTC).astimezone(KYIV).date()
    store.prune(today - timedelta(days=window_days))
    missing = [
        d for n in range(1, window_days + 1) if (d := today - timedelta(days=n)).isoformat() not in store.days
    ]
    log.info("Бракує діб: %s", len(missing))
    if budget_min <= 0:
        return 0
    started, longest, done, failed = clock(), 0.0, 0, 0
    for day in missing:
        t0 = clock()
        # нову добу починаємо, лише якщо вона встигне завершитися (із запасом за найдовшою попередньою)
        if done and (t0 - started + longest * 1.2) / 60 > budget_min:
            break
        try:
            rows, tender_ids, summary = await collect_day(client, day, prefixes)
        except (DayFailedError, httpx.HTTPError) as exc:
            log.error("%s: добу не зібрано, спробуємо наступного запуску: %r", day, exc)
            failed += 1
            if failed == MAX_FAILED_DAYS:
                break
            continue
        # доби збираються від нових до старих: тендер, уже збережений за пізнішу добу, не перезаписуємо
        later = set(store.items.loc[store.items["day"] > day.isoformat(), "tender_id"]) & tender_ids
        store.add_day(day, [r for r in rows if r["tender_id"] not in later], tender_ids - later, summary)
        store.save()
        done += 1
        longest = max(longest, clock() - t0)
        log.info("%s: %s, %.1f хв", day, summary, (clock() - t0) / 60)
    if failed and not done:
        raise RuntimeError("жодної доби не зібрано: API Prozorro недоступний або змінився")
    return done
