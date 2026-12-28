import json
from datetime import UTC, date, datetime
from pathlib import Path
from types import SimpleNamespace

import httpx
import numpy as np
import pandas as pd
import pytest
from openpyxl import load_workbook

from tendoor.infra.prozorro import ProzorroClient
from tendoor.ml.calibration import FEATURES
from tendoor.public import build as build_mod
from tendoor.public import buyers as buyers_mod
from tendoor.public import charts, insight
from tendoor.public import collect as collect_mod
from tendoor.public.buyers import finish
from tendoor.public.collect import collect, tender_rows
from tendoor.public.comparable import (
    is_average,
    is_local_price,
    is_specific,
    keywords,
    likely_variant,
    per_pack_ratio,
)
from tendoor.public.moderation import Moderation
from tendoor.public.pages import TOPICS, by_topic, write_pages
from tendoor.public.reference import _tidy, _trend, typical_prices
from tendoor.public.screening import (
    clean_text,
    has_personal_data,
    is_frontline_hospital,
    is_military,
    is_private_buyer,
)
from tendoor.public.store import Store
from tendoor.public.table import write_table
from tendoor.public.terms import MAIL
from tendoor.public.verify import is_general_title, names_other_goods, verify
from tendoor.services.normalization import clean_description

DAY = date(2026, 12, 16)


@pytest.fixture(autouse=True)
def small_days(monkeypatch):
    """У тестах на добу припадає кілька закупівель, а не сотні."""
    monkeypatch.setattr(collect_mod, "MIN_TENDERS", 1)


def tender(
    tid="t1", *, unit="KGM", qty=10, amount=500, cpv="15810000-9", published="2026-12-10", **over
) -> dict:
    return {
        "id": tid,
        "tenderID": f"UA-{tid}",
        "status": "complete",
        "procurementMethodType": "reporting",
        "dateCreated": f"{published}T10:00:00+02:00",
        "dateModified": "2026-12-16T10:00:00+02:00",
        "value": {"amount": amount, "currency": "UAH"},
        "procuringEntity": {
            "name": "Ліцей",
            "identifier": {"id": "12345678"},
            "address": {"region": "Київська"},
        },
        "items": [
            {
                "id": "i1",
                "description": "Хліб  житній",
                "quantity": qty,
                "unit": {"code": unit, "name": "од"},
                "classification": {"scheme": "ДК021", "id": cpv, "description": "Хліб"},
            }
        ],
        "contracts": [
            {
                "id": "c1",
                "status": "active",
                "value": {"amount": amount, "currency": "UAH", "valueAddedTaxIncluded": False},
            }
        ],
    } | over


def test_tender_rows_base_units_and_price():
    (row,) = tender_rows(tender(unit="GRM", qty=5000, amount=250), DAY, ["15"])
    assert row["base_unit_code"] == "KGM"
    assert row["quantity_base"] == pytest.approx(5)
    assert row["unit_price_base"] == pytest.approx(50)
    assert row["description"] == "Хліб житній"


@pytest.mark.parametrize(
    "doc",
    [
        tender(cpv="03220000-9"),
        tender(contracts=[]),  # лише очікувана вартість
        tender(
            contracts=[
                {"id": "c1", "status": "cancelled", "value": {"amount": 500, "valueAddedTaxIncluded": False}}
            ]
        ),
        tender(published="2025-01-10"),
        tender(value={"amount": 5, "currency": "USD"}),
        tender(qty=0),
        tender(contracts=[{"id": "c1", "status": "active", "value": {"amount": 500}}]),  # ПДВ невідоме
        tender(procuringEntity={"name": "Установа", "kind": "defense", "identifier": {"id": "1"}}),
        tender(procuringEntity={"name": "ВІЙСЬКОВА ЧАСТИНА А1234", "identifier": {"id": "1"}}),
    ],
)
def test_tender_rows_skips_unsuitable(doc):
    assert tender_rows(doc, DAY, ["15"]) == []


class Api:
    """Стрічка з одним тендером на добу; broken — доби, документи яких не віддаються."""

    def __init__(self, feed: dict[str, list[str]], broken: tuple[str, ...] = ()):
        self.feed, self.broken, self.downloads = feed, broken, []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.path == "/tenders":
            assert request.url.params["opt_fields"] == "status"
            start = float(request.url.params["offset"])
            data = [
                {"id": tid, "dateModified": f"{d}T12:00:00+02:00", "status": "complete"}
                for d, ids in sorted(self.feed.items())
                for tid in ids
                if datetime.fromisoformat(f"{d}T12:00:00+02:00").timestamp() >= start
            ]
            data.append({"id": "active", "dateModified": "2030-01-01T00:00:00+02:00", "status": "active"})
            return httpx.Response(200, json={"data": data, "next_page": {"offset": "0"}})
        tid = request.url.path.rsplit("/", 1)[1]
        self.downloads.append(tid)
        if tid in self.broken:
            return httpx.Response(404)
        return httpx.Response(200, json={"data": tender(tid)})


def client(api: Api) -> ProzorroClient:
    return ProzorroClient(base_url="https://api.test", transport=httpx.MockTransport(api))


async def test_collect_newest_first_and_resumes(tmp_path):
    api = Api({"2026-12-16": ["a", "dup"], "2026-12-15": ["b", "dup"], "2026-12-14": ["c"]})
    ticks = iter(range(0, 100_000, 600))  # кожне звернення до годинника — +10 хв
    async with client(api) as c:
        done = await collect(
            Store.load(tmp_path), c, 5, today=date(2026, 12, 17), window_days=3, clock=lambda: next(ticks)
        )
        assert done == 1  # бюджет вичерпано після однієї доби, але вона збережена
        assert list(Store.load(tmp_path).days) == ["2026-12-16"]
        assert await collect(Store.load(tmp_path), c, 60, today=date(2026, 12, 17), window_days=3) == 2
        store = Store.load(tmp_path)
        assert sorted(store.items["tender_id"]) == ["a", "b", "c", "dup"]
        # новіша версія тендера не витіснена старішою добою
        assert store.items.set_index("tender_id").loc["dup", "day"] == "2026-12-16"
        n = len(api.downloads)
        assert await collect(Store(tmp_path), c, 0, today=date(2026, 12, 17), window_days=3) == 0
        assert await collect(store, c, 60, today=date(2026, 12, 17), window_days=3) == 0
        assert len(api.downloads) == n
        # вікно ковзає: найстаріша доба зникає
        api.feed["2026-12-17"] = ["d"]
        await collect(store, c, 60, today=date(2026, 12, 18), window_days=3)
    store = Store.load(tmp_path)
    assert list(store.days) == ["2026-12-15", "2026-12-16", "2026-12-17"]
    assert sorted(store.items["tender_id"]) == ["a", "b", "d", "dup"]


async def test_collect_skips_broken_day_and_retries_later(tmp_path):
    ids = [f"x{i}" for i in range(10)]
    api = Api({"2026-12-16": ids, "2026-12-15": ["ok"]}, broken=tuple(ids))
    async with client(api) as c:
        assert await collect(Store.load(tmp_path), c, 60, today=date(2026, 12, 17), window_days=2) == 1
        assert list(Store.load(tmp_path).days) == ["2026-12-15"]
        # лишилася тільки зламана доба: запуск завершується помилкою, а зібране не втрачено
        with pytest.raises(RuntimeError, match="жодної доби"):
            await collect(Store.load(tmp_path), c, 60, today=date(2026, 12, 17), window_days=2)
        api.broken = ()
        assert await collect(Store.load(tmp_path), c, 60, today=date(2026, 12, 17), window_days=2) == 1
    assert len(Store.load(tmp_path).items) == 11


async def test_empty_feed_is_not_counted_as_collected_day(tmp_path, monkeypatch):
    monkeypatch.setattr(collect_mod, "MIN_TENDERS", 2)
    api = Api({"2026-12-16": ["a", "b"], "2026-12-15": ["c"]})
    async with client(api) as c:
        assert await collect(Store.load(tmp_path), c, 60, today=date(2026, 12, 17), window_days=2) == 1
    assert list(Store.load(tmp_path).days) == ["2026-12-16"]


def test_evidence_is_stored_without_repeats():
    a, b = {"item_id": "a", "price": 1}, {"item_id": "b", "price": 2}
    found = build_mod.compact([{"id": "x", "compared_with": [a, b]}, {"id": "y", "compared_with": [b]}])
    assert found == {
        "records": [{"id": "x", "compared_with": [0, 1]}, {"id": "y", "compared_with": [1]}],
        "items": [a, b],
    }


def test_store_collected_before_entity_codes_still_loads(tmp_path):
    store = Store(tmp_path)
    rows = tender_rows(tender("a"), DAY, ["15"])
    assert rows[0]["entity_code"] == "12345678"
    store.add_day(DAY, rows, {"a"}, {})
    store.items = store.items.drop(columns="entity_code")
    store.save()
    old = Store.load(tmp_path)
    assert list(old.items["entity_code"]) == [""]
    old.add_day(date(2026, 12, 17), tender_rows(tender("b"), date(2026, 12, 17), ["15"]), {"b"}, {})
    assert list(old.items["entity_code"]) == ["", "12345678"]


@pytest.mark.parametrize("code", ["1234567890", "00000000", "UA-123", "1"])
def test_only_legal_entity_code_is_kept(code):
    """Десятизначний код — податковий номер людини: його не зберігаємо."""
    buyer = {"name": "Ліцей", "identifier": {"id": code}, "address": {"region": "Київська"}}
    assert tender_rows(tender(procuringEntity=buyer), DAY, ["15"])[0]["entity_code"] == ""


def test_buyers_are_told_apart_by_code():
    rows = [
        ("Ліцей 5", "Київська", "11111111"),
        ("Ліцей 5", "Київська", "11111111"),
        ("КЗ «Ліцей № 5» міської ради", "Київська", "11111111"),  # той самий заклад пише себе інакше
        ("ліцей  «5»", "Київська", ""),  # зібрано до появи коду
        ("Садок 1", "Київська", "22222222"),
        ("Садок 1", "Київська", "33333333"),  # тезка в тій самій області
        ("Садок 1", "Київська", ""),
        ("Садок 1", "Львівська", "44444444"),
    ]
    names = build_mod._one_name(
        pd.DataFrame(rows, columns=["entity", "region", "entity_code"]).astype("string")
    )
    assert list(names) == [
        *["Ліцей 5"] * 4,
        "Садок 1 (ЄДРПОУ 22222222)",
        "Садок 1 (ЄДРПОУ 33333333)",
        "Садок 1",
        "Садок 1",
    ]


def test_store_with_missing_file_is_an_error(tmp_path):
    (tmp_path / "state.json").write_text('{"days": {}}', encoding="utf-8")
    with pytest.raises(FileNotFoundError):
        Store.load(tmp_path)


def filled_store(tmp_path, prices: list[float]) -> Store:
    rows = [
        tender_rows(tender(f"t{i:03}", qty=100, amount=p * 100), DAY, ["15"])[0]
        | {"entity": f"Ліцей {i % 40}", "entity_code": ""}
        for i, p in enumerate(prices)
    ]
    store = Store(tmp_path)
    store.add_day(DAY, rows, {r["tender_id"] for r in rows}, {"tenders": len(rows), "items": len(rows)})
    store.save()
    return Store.load(tmp_path)


def build(store: Store, **moderation) -> dict:
    return build_mod.build(store, datetime(2026, 12, 17, tzinfo=UTC), Moderation(**moderation))[0]


def test_build_publishes_only_plausible_high_prices(tmp_path):
    rng = np.random.default_rng(1)
    prices = [round(float(p), 2) for p in rng.normal(50, 2.5, 300)] + [140.0, 50_000.0, 5.0]
    store = filled_store(tmp_path, prices)
    data, evidence = build_mod.build(store, moderation=Moderation(notes={"UA-t300": "Органічний"}))
    # UA-t301 — помилка в даних, UA-t302 — дешевше за медіану
    (a,) = data["anomalies"]
    assert a["code"] == "UA-t300"
    assert a["note"] == "Органічний"
    assert a["median"] == pytest.approx(50, rel=0.05)
    assert a["diff"] == pytest.approx((140 - a["median"]) * 100, rel=0.01)
    assert a["low"] < a["median"] < a["high"]
    assert a["compared"] == 39  # усі замовники, крім самого
    assert len({p["entity"] for p in a["peers"]}) == len(a["peers"]) == build_mod.PEERS
    assert len({p["entity"] for p in evidence[0]["compared_with"]}) == 39
    assert (a["category"], a["cheaper"]) == ("158", 39)
    assert sum(a["chart"]["counts"]) + a["chart"]["outside"] == a["compared"]
    assert a["chart"]["from"] < a["median"] < a["price"] <= a["chart"]["to"]
    assert 50 <= a["score"] <= 100
    assert a["factors"][0]["name"] == "price" and a["factors"][0]["points"] > 0
    out = tmp_path / "site" / "data.json"
    build_mod.write(data, out)
    assert json.loads(out.read_text(encoding="utf-8"))["items"] == 303


def test_hidden_purchase_disappears_everywhere(tmp_path):
    store = filled_store(tmp_path, [50.0 + i % 5 for i in range(300)] + [140.0])
    (a,) = build(store)["anomalies"]
    peer = a["peers"][0]["code"]
    (b,) = build(store, hidden={peer})["anomalies"]
    assert peer not in {p["code"] for p in b["peers"]}
    assert build(store, hidden={"UA-t300"})["anomalies"] == []


def test_prices_with_and_without_vat_are_not_mixed(tmp_path):
    store = filled_store(tmp_path, [50.0 + i % 5 for i in range(300)] + [140.0])
    store.items.loc[store.items["tender_id"] == "t300", "vat_included"] = "True"
    assert build(store)["anomalies"] == []


def test_repository_moderation_file_is_valid():
    Moderation.load()


def test_build_refuses_tiny_store(tmp_path):
    with pytest.raises(RuntimeError, match="замало даних"):
        build_mod.build(filled_store(tmp_path, [50.0] * 10))


async def test_client_rate_limit_spaces_requests(monkeypatch):
    waits = []

    async def sleep(s):
        waits.append(s)

    monkeypatch.setattr("tendoor.infra.prozorro.asyncio.sleep", sleep)
    api = httpx.MockTransport(lambda r: httpx.Response(200, json={"data": {}}))
    async with ProzorroClient(base_url="https://api.test", transport=api, rate=10) as c:
        await c.get_tenders(["1", "2", "3", "4"])
    assert len(waits) == 3
    assert max(waits) == pytest.approx(0.3, abs=0.05)


@pytest.mark.parametrize(
    ("text", "ok"),
    [
        ("Молоко сухе, 26%", True),
        ("Хліб пшеничний", True),
        ("Продукти харчування різні", False),
        ("Кава, чай та супутня продукція", False),
        ("Крупи та борошно", False),
        ("Сирні продукти", False),
        ("Борошно, крупи", False),
        ("Йогурт, сметана", False),
        ("вершки, молоко", False),
        ("М’ясопродукти", False),
        ("Цукрові кондитерські вироби", False),
        ("Новорічні подарунки солодкі 919 г", False),
        ("Крупа манна, крохмаль", False),
        ("Хек с/м, обезголовлений", True),
        ("Сир кисломолочний,сир твердий", False),
        ("Молоко питне, 2,5%, пастеризоване", True),
    ],
)
def test_vague_descriptions_are_not_published(text, ok):
    assert is_specific(text) is ok


@pytest.mark.parametrize(
    ("item", "peer", "ok"),
    [
        ("Молоко сухе", "Молоко ультрапастеризоване", False),
        ("Молоко", "Молоко сухе", False),
        ("Молоко 2,5%", "Молоко 3.2 %", False),
        ("Молоко 2,5% 900 г", "молоко 2.5 %", True),
        ("Борошно пшеничне вищого ґатунку", "Борошно пшеничне", False),
        ("Борошно пшеничне вищого ґатунку", "борошно пшеничне в/г", True),
        ("Борошно пшеничне 1 ґатунку", "Борошно пшеничне вищий гатунок", False),
        ("Макаронні вироби т/с", "Макаронні вироби", False),
        ("Сир твердий", "Сир твердий пармезан", False),
        ("Риба морожена", "риба морожена", False),
        ("М’ясо", "м'ясо", False),
        ("Крупи", "крупа", False),
        ("Рибне філе", "Філе риби", False),
        ("Філе куряче", "куряче філе", True),
        ("Філе курине", "філе курки", True),
        ("Йогурт 115 г", "Йогурт", False),
        ("Йогурт 115 г", "йогурт 200 гр", True),
        ("Дріжджі сухі 12 г", "Дріжджі сухі 100 г", False),
        ("Олія 5 л", "олія", True),
        ("Манка", "крупа манна", True),
        ("Крупа булгур", "булгур", True),
        ("Макаронні вироби", "Макарони", True),
        ("Макарони тв. сортів", "Макарони", False),
        ("Макаронні вироби (макаронні вироби тв.с.)", "Макаронні вироби", False),
        ("Хек с/м", "Риба морожена хек", True),
        ("Борошно пшеничне, сорт вищий", "Борошно пшеничне вищого сорту", True),
        ("Борошно пшеничне, сорт вищий", "Борошно пшеничне, сорт перший", False),
        ("Цукор першої категорії", "Цукор другої категорії", False),
        ("Молоко 2,5-3,2%", "Молоко 3,2%", False),
        ("Ковбасні вироби", "вироби ковбасні", False),
        ("Консерви рибні", "рибні консерви", False),
        ("Крупа рисова", "рисова крупа", True),
        ("Філе хека", "Хек морожений", False),
        ("М’ясо куряче, стегно", "м'ясо куряче стегно", True),
        ("Макаронні вироби вагові", "вироби макаронні 1 кг", True),
    ],
)
def test_only_same_product_is_comparable(item, peer, ok):
    a, b = (keywords(t, clean_description(t)) for t in (item, peer))
    assert (bool(a) and a == b) is ok


@pytest.mark.parametrize(
    ("entity", "military"),
    [
        ("ВІЙСЬКОВА ЧАСТИНА А1234", True),
        ("в/ч Т0310", True),
        ("Військово-медичний клінічний центр", True),
        ("Національна академія сухопутних військ", True),
        ("Квартирно-експлуатаційний відділ міста", True),
        ("Управління СБУ", True),
        ("Національна академія внутрішніх справ", True),
        ("Полицька виправна колонія №76", True),
        ("Мобільний рятувальний центр ДСНС", True),
        ("Обласний клінічний госпіталь ветеранів війни", True),
        ("Філія «Південноукраїнська АЕС»", True),
        ('Державне підприємство Державного управління справами "Гарант-сервіс"', True),
        ("Державна служба України з надзвичайних ситуацій", True),
        ("Львівський державний університет безпеки життєдіяльності", True),
        ("Вінницький експертно-криміналістичний центр МВС України", True),
        ("Кременчуцька виховна колонія", True),
        ("Медичний реабілітаційний центр МВС України", True),
        ("Трипільська теплова електрична станція", True),
        ("Дніпровська теплоелектроцентраль", True),
        ("АТ Хмельницькобленерго", True),
        ("Ukraine's defense-industrial complex", True),
        ("Вище професійне училище залізничного транспорту", False),
        ("Управління цивільного захисту міської ради", False),
        ("Управління освіти міської ради", False),
        ("Департамент освіти обласної військової адміністрації", False),
        ("Ліцей № 12 Київської міської ради", False),
        ("КНП «Міська лікарня № 3»", False),
    ],
)
def test_military_buyers_are_excluded(entity, military):
    assert is_military(entity) is military


@pytest.mark.parametrize(
    ("text", "personal"),
    [
        ("Молоко для Петренко Івана Івановича", True),
        ("Хліб, отримувач Петренко І. І.", True),
        ("Хліб, тел. 067 123 45 67", True),
        ("Молоко 2,5% 900 г ТМ Яготинське", False),
        ("Цукор 50 кг, код 15830000-5", False),
    ],
)
def test_personal_data_is_detected(text, personal):
    assert has_personal_data(text) is personal


def test_dates_with_and_without_microseconds_share_format():
    dates = ["2026-12-10T10:00:00+02:00", "2026-10-10T10:00:00.123456+03:00"]
    rows = [tender_rows(tender(dateCreated=d), DAY, ["15"])[0]["date_published"] for d in dates]
    assert pd.to_datetime(pd.Series(rows), utc=True).notna().all()


def test_contract_total_must_match_unit_prices():
    def doc(unit_price: float) -> dict:
        d = tender(qty=10, amount=500)
        value = {"amount": unit_price, "currency": "UAH", "valueAddedTaxIncluded": False}
        d["items"][0]["unit"]["value"] = value
        return d

    assert len(tender_rows(doc(50), DAY, ["15"])) == 1
    assert len(tender_rows(doc(50 / 1.2), DAY, ["15"])) == 1  # різниця рівно на ПДВ
    assert tender_rows(doc(500), DAY, ["15"]) == []  # ціна за весь договір у полі ціни за одиницю


def test_build_hides_items_without_comparable_purchases(tmp_path):
    prices = [50.0 + i % 5 for i in range(300)] + [140.0]
    store = filled_store(tmp_path, prices)
    last = store.items["tender_id"] == "t300"
    store.items.loc[last, ["description", "description_clean"]] = ["Хліб сублімований", "хліб сублімований"]
    assert build(store)["anomalies"] == []


def test_sea_fish_without_species_is_generic():
    assert not keywords("Риба заморожена морська", "риба заморожена морська")
    assert keywords("Риба заморожена хек", "риба заморожена хек")


def contract(qty=10, amount=500, **over) -> dict:
    item = {"id": "i1", "description": "Хліб  житній", "quantity": qty, "unit": {"code": "KGM"}}
    return {"id": "c1", "status": "active", "value": {"amount": amount}, "items": [item]} | over


WHO = {"entity": "Ліцей", "description": "Хліб житній"}


def priced_contract(price: float, amount: float) -> dict:
    doc = contract(amount=amount)
    doc["items"][0]["unit"]["value"] = {"amount": price}
    return doc


@pytest.mark.parametrize(
    ("current", "quantity"),
    [
        (contract(), 10),
        (contract(status="terminated"), 10),
        (contract(qty=5, amount=250), 5),  # обсяг зменшили — перераховуємо різницю
        (contract(qty=1, amount=50), None),  # різниця стала неістотною
        (contract(amount=400), None),  # змінили ціну
        (contract(value={"amount": 500, "valueAddedTaxIncluded": True}), None),  # ціна насправді з ПДВ
        (priced_contract(50, 500), 10),
        (priced_contract(50, 600), 10),  # сума договору з ПДВ, ціна — без
        (priced_contract(50, 400), None),  # змінили лише суму
        (priced_contract(40, 500), None),  # змінили лише ціну за одиницю
        (contract(status="terminated", terminationDetails="розірвано"), None),
        (contract(items=[*contract()["items"], {"id": "i2", "quantity": 3}]), None),  # додали товар
        (None, None),  # договір не завантажився
    ],
)
async def test_records_follow_current_contract(current, quantity):
    def api(request: httpx.Request) -> httpx.Response:
        if request.url.path.startswith("/tenders/"):
            return httpx.Response(200, json={"data": tender()})
        return httpx.Response(200, json={"data": current}) if current else httpx.Response(404)

    record = {"id": "t1-i1", "code": "UA-t1", "price": 50.0, "quantity": 10.0, "diff": 1500, "vat": False}
    record |= WHO
    async with ProzorroClient(base_url="https://api.test", transport=httpx.MockTransport(api)) as c:
        data, evidence, checked = await verify({"anomalies": [record]}, [{"id": "t1-i1"}], c)
    assert checked.keys() == (
        {"t1-i1"} if current and (quantity or current["value"]["amount"] == 50) else set()
    )
    assert [r["quantity"] for r in data["anomalies"]] == ([quantity] if quantity else [])
    assert [r["diff"] for r in data["anomalies"]] == ([150 * quantity] if quantity else [])
    assert len(evidence) == len(data["anomalies"])


async def test_unavailable_api_stops_publication():
    api = httpx.MockTransport(lambda r: httpx.Response(404))
    records = [{"id": f"t{i}-i1", "code": f"UA-{i}", "price": 50.0} for i in range(5)]
    async with ProzorroClient(base_url="https://api.test", transport=api) as c:
        with pytest.raises(RuntimeError):
            await verify({"anomalies": records}, [], c)


def test_typical_prices_name_product_but_no_buyer(tmp_path):
    store = filled_store(tmp_path, [50.0 + i % 5 for i in range(300)])
    store.items.loc[store.items["tender_id"] < "t020", "vat_included"] = "True"
    (bread,) = build(store)["typical"]
    assert bread["name"] == "Хліб житній"
    assert [(p["vat"], p["buyers"]) for p in bread["prices"]] == [(False, 40), (True, 20)]
    assert bread["prices"][0]["low"] <= bread["prices"][0]["median"] == pytest.approx(52, abs=1)
    assert "Ліцей" not in json.dumps(bread, ensure_ascii=False)
    first = bread["prices"][0]
    assert len(first["shares"]) == 21 and first["shares"] == sorted(first["shares"])
    assert first["shares"][10] == first["median"]
    assert sum(first["chart"]["counts"]) + first["chart"]["outside"] == 40


def test_typical_prices_need_enough_buyers_and_stable_price():
    def group(prices: list[float]) -> list[dict]:
        return typical_prices(
            pd.DataFrame(
                {
                    "words": [frozenset({"цукор"})] * len(prices),
                    "description": [
                        "ДК 021:2015 15830000-5 Цукор",
                        "Цукор 1 кг",
                        *["цукор"] * (len(prices) - 2),
                    ],
                    "unit": "KGM",
                    "vat_included": "False",
                    "entity": [f"Ліцей {i}" for i in range(len(prices))],
                    "region": [f"Область {i}" for i in range(len(prices))],
                    "price": prices,
                    "day": "2026-12-10",
                }
            )
        )

    assert [p["name"] for p in group([35.0] * 8)] == ["Цукор"]
    assert group([35.0] * 7) == []
    assert group([10.0, 100.0] * 5) == []


@pytest.mark.parametrize(
    ("title", "description", "other"),
    [
        ("рис, борошно, гречка, пшоно", "рис", True),
        ("молочні продукти (молоко, сметана)", "молоко", True),
        ("Сирні продукти (сир твердий, сир м'який)", "сир твердий", True),
        ("Крупа Гречана / Рис / Булгур", "Крупа Гречана", True),
        ("Сухарі панірувальні Panko", "сухарі панірувальні", True),
        ("Молочні продукти різні (йогурт питний)", "йогурт", True),
        ("Хліб із пшеничного борошна", "хліб", False),
        ("ДК 021:2015 15810000-9 Хлібопродукти, свіжовипечені вироби", "печиво", False),
        ("Цукор і супутні продукти (цукор)", "цукор-пісок", False),
        ("Сир твердий 50%", "Сир твердий", False),
        ("Молоко питне", "Молоко питне 2,5%", False),
    ],
)
def test_title_reveals_other_goods(title, description, other):
    assert names_other_goods(title, description) is other


async def test_same_purchase_elsewhere_is_hidden_with_the_mixed_one():
    """У назві однієї закупівлі сказано «Panko», в іншій закупівлі того самого закладу — ні."""

    def api(request: httpx.Request) -> httpx.Response:
        tid = request.url.path.rsplit("/", 1)[1]
        if request.url.path.startswith("/tenders/"):
            title = "Хліб житній, рис" if tid == "t1" else "Хліб житній"
            return httpx.Response(200, json={"data": tender(tid, title=title)})
        return httpx.Response(200, json={"data": contract()})

    base = {"price": 50.0, "quantity": 10.0, "diff": 1500, "vat": False} | WHO
    records = [
        base | {"id": "t1-i1", "code": "UA-1"},
        base | {"id": "t2-i1", "code": "UA-2"},
        base | {"id": "t3-i1", "code": "UA-3", "entity": "Садок"},
    ]
    async with ProzorroClient(base_url="https://api.test", transport=httpx.MockTransport(api)) as c:
        data, _, _ = await verify({"anomalies": records}, [], c)
    assert [r["id"] for r in data["anomalies"]] == ["t3-i1"]


@pytest.mark.parametrize(
    ("price", "quantity", "average"),
    [(10316.88 / 8.3, 8.3, True), (4820 / 43.167, 43.167, True), (48.5, 12.3, False), (60 / 1.2, 7, False)],
)
def test_average_price_of_several_goods(price, quantity, average):
    assert is_average(price, quantity) is average


def priced(prices: list[float], description: str) -> pd.DataFrame:
    clean = clean_description(description)
    return pd.DataFrame(
        {
            "price": prices,
            "entity": [f"{description} {i}" for i in range(len(prices))],
            "description": description,
            "words": [keywords(description, clean)] * len(prices),
            "unit": "KGM",
            "vat_included": "False",
        }
    )


def test_pasta_price_usual_for_durum_wheat_is_explained():
    items = pd.concat([priced([44.0] * 9, "макарони"), priced([80.0, 90.0, 100.0] * 3, "макарони т.с.")])
    plain = items.iloc[0]
    found = likely_variant(pd.Series({**plain, "price": 95.0}), items)
    assert found["name"] == "з твердих сортів пшениці" and found["high"] == 100
    assert likely_variant(pd.Series({**plain, "price": 170.0}), items) is None
    assert likely_variant(items.iloc[-1], items) is None


def test_sachets_are_compared_per_sachet():
    peers = priced([1000.0] * 8, "дріжджі сухі 11г")
    small = priced([1500.0], "дріжджі сухі 8г").iloc[0]
    assert per_pack_ratio(small, peers) == pytest.approx(12 / 11)
    assert per_pack_ratio(priced([400.0], "дріжджі сухі 100г").iloc[0], peers) is None


def test_yeast_without_kind_is_not_compared():
    assert not keywords("Дріжджі 100 г", clean_description("Дріжджі 100 г"))
    assert keywords("Дріжджі пресовані", clean_description("Дріжджі пресовані"))


def test_trend_needs_enough_buyers_in_both_periods():
    def group(n: int) -> pd.DataFrame:
        old, new = priced([40.0] * n, "цукор"), priced([44.0] * 20, "цукор")
        return pd.concat([old.assign(day="2026-11-01"), new.assign(day="2026-12-10")])

    assert _trend(group(20), "2026-12-16") == [40.0, 44.0]
    assert _trend(group(19), "2026-12-16") is None


async def test_verified_records_survive_api_outage():
    api = httpx.MockTransport(lambda r: httpx.Response(403))
    records = [
        {"id": f"t{i}-i1", "code": f"UA-{i}", "price": 50.0, "quantity": 10.0, "diff": 1500} | WHO
        for i in range(5)
    ]
    known = {r["id"]: [50.0, 0.5] for r in records} | {"t9-i1": [50.0, 1.0]}  # t9 уже прибрано за скаргою
    async with ProzorroClient(base_url="https://api.test", transport=api) as c:
        data, _, checked = await verify({"anomalies": records}, [], c, known)
    assert [r["quantity"] for r in data["anomalies"]] == [5.0] * 5
    assert "t9-i1" not in checked


def test_contract_sum_tells_whether_unit_price_has_vat():
    def rows(item_vat: bool, contract_vat: bool, amount: float) -> list[str]:
        d = tender(qty=10, amount=amount)
        d["items"][0]["unit"]["value"] = {"amount": 50, "currency": "UAH", "valueAddedTaxIncluded": item_vat}
        d["contracts"][0]["value"]["valueAddedTaxIncluded"] = contract_vat
        return [r["vat_included"] for r in tender_rows(d, DAY, ["15"])]

    # Prozorro завжди позначає ціну за одиницю «без ПДВ», хоч би який був договір
    assert rows(False, True, 500) == ["True"]
    assert rows(False, True, 600) == ["False"]
    assert rows(False, True, 900) == []
    assert rows(False, False, 500) == ["False"]
    assert rows(True, False, 500) == []


def test_only_frontline_hospitals_are_hidden():
    assert is_frontline_hospital("Міська клінічна лікарня", "Донецька область")
    assert not is_frontline_hospital("Міська клінічна лікарня", "Львівська область")
    assert not is_frontline_hospital("Ліцей № 5", "Харківська область")
    assert is_frontline_hospital("Комунальне некомерційне підприємство «Онкоцентр»", "Харківська область")
    assert is_frontline_hospital("Міська поліклініка № 8", "Харківська область")


@pytest.mark.parametrize(
    "text",
    [
        "Цукор t.me/ab",
        "Цукор is.gd/a1",
        "Цукор @ab",
        "Цукор +380 (67) 123-45-67",
        "Цукор 067.123.45.67",
        "@" * 5000,
    ],
)
def test_contacts_and_links_are_not_published(text):
    assert has_personal_data(text)


def test_codes_and_standards_are_not_contacts():
    for text in ("Цукор ДК 021:2015-15830000-5", "Молоко 2,5% ДСТУ 2661:2010", "Сік 0,2 л, 0.95 л"):
        assert not has_personal_data(text)


def test_invisible_characters_are_removed():
    assert clean_text("Цукор\u202e білий\ud800\n") == "Цукор білий"


def test_failed_save_keeps_previous_store(tmp_path, monkeypatch):
    store = Store(tmp_path)
    store.add_day(DAY, [{"item_id": "a", "tender_id": "t"}], {"t"}, {})
    store.save()

    def broken(self, path, **_):
        path.write_bytes(b"")
        raise OSError("диск заповнено")

    monkeypatch.setattr(pd.DataFrame, "to_csv", broken)
    with pytest.raises(OSError):
        store.save()
    assert list(Store.load(tmp_path).items["item_id"]) == ["a"]


def test_every_model_feature_has_a_factor():
    assert {f for group in insight._FACTORS.values() for f in group} == set(FEATURES)
    contributions = [{"feature": "abs_z", "points": 40.4}, {"feature": "log_ratio", "points": 20.2}]
    contributions += [{"feature": "log_qty", "points": -5.0}, {"feature": "has_pack", "points": 0.4}]
    assert insight.factors(contributions) == [
        {"name": "price", "points": 61},
        {"name": "volume", "points": -5},
    ]
    assert insight.factors(None) == []


def test_histogram_survives_equal_and_wild_prices():
    same = insight.histogram(np.full(8, 35.0), 35.0, 35.0)
    assert same["from"] < 35 < same["to"] and sum(same["counts"]) == 8
    wild = insight.histogram(np.array([0.01, *[35.0] * 8, 9000.0]), 35.0, 70.0)
    assert (sum(wild["counts"]), wild["outside"]) == (8, 2)


def test_table_matches_site_and_never_runs_formulas(tmp_path):
    store = filled_store(tmp_path, [50.0 + i % 5 for i in range(300)] + [140.0])
    data = build(store)
    (a,) = data["anomalies"]
    a["entity"] = '=HYPERLINK("https://example.com")'
    write_table(data, tmp_path / "t.xlsx")
    wb = load_workbook(tmp_path / "t.xlsx")
    assert wb.sheetnames == ["Про таблицю", "Вищі за звичайні", "Звичайні ціни"]
    head, row = wb["Вищі за звичайні"].iter_rows()
    cells = dict(zip([c.value for c in head], row, strict=True))
    assert cells["Замовник"].data_type == "s"
    assert cells["Ціна, грн"].value == a["price"] and cells["Бал незвичності"].value == a["score"]
    assert cells["Prozorro"].value.endswith("UA-t300")
    assert wb["Звичайні ціни"].max_row == 1 + sum(len(p["prices"]) for p in data["typical"])


def test_buyers_show_usual_prices_and_only_checked_unusual_ones(tmp_path):
    store = filled_store(tmp_path, [50.0 + i % 5 for i in range(300)] + [140.0, 141.0, 5.0])
    data = build(store)
    shown = [a for a in data["anomalies"] if a["code"] == "UA-t300"]  # t301 не пройшов звірки
    found = finish(data["buyers"], shown)
    (product,) = found["products"]
    assert (product["name"], product["median"]) == ("Хліб житній", pytest.approx(52, abs=1))
    rows = {name: (total, hidden, prices) for name, _, total, hidden, prices, *_ in found["buyers"]}
    assert len(rows) == 40
    total, hidden, prices = rows["Ліцей 20"]  # t020, t060, … з ціною 50 і t300 з ціною 140
    assert (total, hidden) == (8, 0)
    assert sorted((p[1], len(p)) for p in prices) == [(50.0, 4), (140.0, 5)]
    assert (rows["Ліцей 21"][1], [p[1] for p in rows["Ліцей 21"][2]]) == (1, [51.0])
    assert (rows["Ліцей 22"][1], [p[1] for p in rows["Ліцей 22"][2]]) == (1, [52.0])


def test_hidden_purchase_disappears_from_buyers(tmp_path):
    store = filled_store(tmp_path, [50.0 + i % 5 for i in range(300)] + [140.0])
    data = build(store, hidden={"UA-t300"})
    assert "UA-t300" not in json.dumps(data["buyers"], ensure_ascii=False)


def test_price_that_failed_contract_check_is_not_shown_as_ordinary(tmp_path):
    store = filled_store(tmp_path, [50.0 + i % 5 for i in range(300)])
    data = build(store)
    row = next(p for b in data["buyers"]["buyers"] for p in b["prices"] if p["code"] == "UA-t007")
    found = finish(data["buyers"], [], {p["id"] for b in data["buyers"]["buyers"] for p in b["prices"]})
    assert row["check"] is False
    assert all(not b[4] for b in found["buyers"])
    # без цін лишаються назви товарів і посилання на закупівлі
    assert found["buyers"][0][6][0][0] == "Хліб житній"


def test_buyer_is_one_despite_letter_case_and_quotes(tmp_path):
    store = filled_store(tmp_path, [50.0 + i % 5 for i in range(300)])
    names = store.items["entity"].to_numpy(copy=True)
    names[0], names[40], names[80] = "ЛІЦЕЙ 0", "«Ліцей» 0", "Лiцей 0"  # остання — з латинською «i»
    store.items["entity"] = names
    found = {b["name"] for b in build(store)["buyers"]["buyers"]}
    assert len(found) == 40 and "Ліцей 0" in found


def words(text: str) -> frozenset[str]:
    return keywords(text, text.lower())


def test_meat_without_cut_is_too_vague():
    for text in ("Курятина", "М'ясо куряче охолоджене", "Свинина", "М'ясо свинини"):
        assert not words(text), text
    for text in ("Філе куряче", "Стегно куряче", "Свинина лопатка"):
        assert words(text), text


def test_bulk_and_packed_butter_differ_but_sugar_does_not():
    assert words("Масло солодковершкове вагове") != words("Масло солодковершкове фасоване")
    assert words("Цукор ваговий") == words("Цукор фасований")


async def test_day_with_food_tenders_but_no_items_is_not_accepted(monkeypatch):
    class Client:
        async def feed(self, *_, **__):
            yield SimpleNamespace(entries=[SimpleNamespace(id=str(i), status="complete") for i in range(40)])

        async def get_tenders(self, ids):
            return [{} for _ in ids]

    monkeypatch.setattr(collect_mod, "matches_filter", lambda *_: True)
    monkeypatch.setattr(collect_mod, "tender_rows", lambda *_: [])
    with pytest.raises(collect_mod.DayFailedError, match="жодної придатної"):
        await collect_mod.collect_day(Client(), DAY, ["15"], 1)


SITE_INDEX = Path(__file__).parents[2] / "frontend/site/index.html"


def product(name, median=100.0, buyers=10, **over) -> dict:
    price = {"unit": "KGM", "vat": False, "low": 90.0, "median": median, "high": 1234.5, "buyers": buyers}
    chart = {"from": 50.0, "to": 350.0, "counts": [1, 4, 3, *[0] * 21], "outside": 0}
    return {"name": name, "prices": [price | {"trend": None, "chart": chart} | over]}


def write_site(tmp_path, *products) -> dict[str, str]:
    (tmp_path / "index.html").write_text(SITE_INDEX.read_text(encoding="utf-8"), encoding="utf-8")
    write_pages({"typical": list(products), "from": "2026-10-27", "to": "2026-12-25"}, tmp_path)
    return {
        p.relative_to(tmp_path).as_posix(): p.read_text(encoding="utf-8")
        for p in tmp_path.rglob("*")
        if p.is_file()
    }


def test_pages_group_varieties_under_one_address(tmp_path):
    files = write_site(
        tmp_path,
        product("Масло солодковершкове 73%", 408.41, 36),
        product("Масло вершкове", 435.5, 413, trend=[430.0, 435.5]),
        product("Кутя"),
    )
    page = files["tsiny/maslo-vershkove.html"]
    assert "435,5 грн/кг" in page and "1\u00a0234,5" in page and "413 замовників" in page
    assert page.index("435,5") < page.index("408,41")
    assert "Попередні 30 днів: 430 грн" in page
    assert 'href="../#p=%D0%9C%D0%B0%D1%81%D0%BB%D0%BE%20' in page
    url = "https://tendoor.com.ua/tsiny/maslo-vershkove.html"
    assert f'<link rel="canonical" href="{url}"' in page and f"<loc>{url}</loc>" in files["sitemap.xml"]
    # без програми, але з темою й піктограмою сайту; шляхи – на рівень вище
    assert 'type="module"' not in page and "tendoor-theme" in page and 'href="../favicon.svg' in page
    assert "Кутя" in files["tsiny/index.html"] and "maslo-vershkove.html" in files["tsiny/index.html"]
    assert "404" not in files["sitemap.xml"]
    # графік у рядку: три непорожні стовпчики й риска звичайної ціни; стилі в атрибутах заборонила б CSP
    assert page.count("V28z") == 6 and "nan" not in page and "style=" not in page
    assert "noindex" in files["404.html"] and "canonical" not in files["404.html"]


def test_terms_page_is_linked_everywhere(tmp_path):
    files = write_site(tmp_path, product("Масло вершкове"))
    page = files["umovy.html"]
    assert 'id="umovy"' in page and 'id="pryvatnist"' in page and "https://tendoor.com.ua/umovy.html" in page
    assert "https://tendoor.com.ua/umovy.html" in files["sitemap.xml"]
    assert 'href="./favicon.svg' in page and 'href="./#check"' in page
    assert 'href="../umovy.html#pryvatnist"' in files["tsiny/maslo-vershkove.html"]
    # адреса для звернень та сама, що й на решті сайту
    config = SITE_INDEX.parents[1] / "src/site/config.ts"
    assert f"contactEmail: '{MAIL}'" in config.read_text(encoding="utf-8")


def test_pages_escape_descriptions(tmp_path):
    files = write_site(tmp_path, product('Масло <script>alert("x")</script>'))
    assert "<script>alert" not in files["tsiny/maslo-vershkove.html"]


def test_page_topics_are_unique_and_match_what_they_name():
    assert len({slug for slug, *_ in TOPICS}) == len(TOPICS)
    names = {
        "Крупа пшенична булгур": "bulhur",
        "Вафлі Артек": "pechyvo",
        "Печиво вівсяне": "pechyvo",
        "Крупа вівсяна": "vivsianka",
        "Суміш сухофруктів": "sukhofrukty",
        "Молоко згущене": "",
        "Ванільний цукор, до 30 г/мл": "",
        "Барбарис": "",
        "Філе оселедця": "oseledets",
        "М'ясо куряче філе": "kuriache-file",
        "Горошок зелений": "horoshok",
        "Маргарин": "marharyn",
    }
    found = {p["name"]: slug for slug, group in by_topic([product(n) for n in names]).items() for p in group}
    assert found == names


def test_page_of_different_goods_names_no_common_price(tmp_path):
    files = write_site(tmp_path, product("Родзинки", 230, 100), product("Курага", 294.66, 34))
    page = files["tsiny/sukhofrukty.html"]
    assert "Звичайні ціни: Родзинки – 230 грн/кг; Курага – 294,66 грн/кг." in page
    assert "Звичайна ціна – <strong" not in page
    assert "230–294,66" in files["tsiny/index.html"]


def test_charts_name_only_checked_records():
    n = 12
    items = pd.DataFrame(
        {
            "item_id": [f"i{i}" for i in range(n)],
            "tender_id": [f"t{i}" for i in range(n)],
            "entity": [f"Ліцей {i}" for i in range(n)],
            "region": ["Київська область"] + ["Одеська область"] * (n - 2) + [""],
            "description": ["Масло вершкове"] * n,
            "words": [frozenset({"масло", "вершкове"})] * n,
            "unit": ["KGM"] * n,
            "vat_included": ["False"] * n,
            "cpv_code": ["15530000-2"] * n,
            "day": ["2026-12-01"] * (n - 1) + ["2026-12-03"],
            "price": [400.0] * (n - 3) + [900.0, 950.0, 1000.0],
            "qty": [12.345] * (n - 1) + [np.nan],
            "is_anomaly": [True] + [False] * (n - 4) + [True] * 3,
        }
    )
    data = charts.chart_data(items, items)
    assert data["overview"]["days"] == [n - 1, 0, 1]
    assert data["overview"]["regions"] == [["Одеська область", n - 2], ["Київська область", 1]]
    done = charts.finish(data, [{"id": "i10"}], rejected={"i9"})
    (product,) = done["products"]
    assert (product["name"], product["category"], product["median"]) == ("Масло вершкове", "155", 400)
    rows = product["points"]
    assert len(rows) == n - 1  # запис, що не пройшов звірки, на графік не потрапляє
    assert rows[0] == [0, 400.0, 12.3, 0, 0]  # звичайна ціна, хоч модель її й позначила
    assert rows[-2] == [0, 950.0, 12.3, 1, 1, "i10"]
    assert rows[-1] == [2, 1000.0, None, -1, 1]
    assert "Ліцей" not in json.dumps(done, ensure_ascii=False)


@pytest.mark.parametrize(
    "entity",
    [
        'АКЦІОНЕРНЕ ТОВАРИСТВО "УКPНAФТА"',  # латинські P і A
        "Вiйськова частина",
        "Крижопільський виправний центр (№113)",
        "Коледж з посиленою війсьовою та фізичною підготовкою",
        "Обласний центр національного спротиву",
        "Харківські теплові мережі",
    ],
)
def test_screening_is_not_fooled_by_spelling(entity):
    assert is_military(entity)


def test_frontline_hospital_without_region_is_hidden():
    assert is_frontline_hospital('КНП "ЛIКАРНЯ"', "")
    assert is_frontline_hospital("Нікопольська міська лікарня", "Дніпропетровська область")
    assert not is_frontline_hospital("Дніпровська міська лікарня", "Дніпропетровська область")
    assert not is_frontline_hospital("Ліцей № 5", "")
    assert not is_military("Метеорологічний ліцей") and not is_military("Школа", description="Defrosted peas")
    for text in ("крупа фоп х", "Послуги фізична особа-підприємець Коваль", "РНОКПП 1234567890"):
        assert has_personal_data(text)


async def test_record_removed_from_prozorro_is_hidden():
    def api(request: httpx.Request) -> httpx.Response:
        return httpx.Response(410)

    record = {"id": "t1-i1", "code": "UA-1", "price": 50.0, "quantity": 10.0, "diff": 1500} | WHO
    async with ProzorroClient(base_url="https://api.test", transport=httpx.MockTransport(api)) as c:
        data, _, checked = await verify({"anomalies": [record]}, [], c, {"t1-i1": [50.0, 1.0]})
    assert data["anomalies"] == [] and not checked


async def test_quiet_day_is_accepted_later(tmp_path, monkeypatch):
    monkeypatch.setattr(collect_mod, "MIN_TENDERS", 2)
    api = Api({"2026-12-16": ["a", "b"], "2026-12-15": ["c"], "2026-12-14": ["d", "e"]})
    async with client(api) as c:
        assert await collect(Store.load(tmp_path), c, 60, today=date(2026, 12, 17), window_days=3) == 2
        api.feed["2026-12-17"] = api.feed["2026-12-18"] = ["f", "g"]
        await collect(Store.load(tmp_path), c, 60, today=date(2026, 12, 19), window_days=5)
    assert "2026-12-15" in Store.load(tmp_path).days


def test_same_goods_under_different_spelling_share_a_group():
    def words(text: str) -> frozenset[str]:
        return keywords(text, clean_description(text))

    assert words("Масло солодковершкове 73%") == words("Масло вершкове 73%")
    assert words("Огірки солені") == words("Огірки солоні")
    assert words("Цукор білий кристалічний") == words("Цукор")
    assert words("Макарони група А") != words("Макарони група Б")
    for one, other in [
        ("Борошно пшеничне", "Борошно"),
        ("Молоко коров'яче 2,5%", "Молоко питне 2,5%"),
        ("Молоко п/е 2,5%", "Молоко 2,5% плівка поліетиленова"),
        ("Олія соняшникова раф.", "Олія рафінована"),
        ("Масло вершкове", "Масло"),
        ("Творог", "Сир кисломолочний"),
        ("Горошок зелений заморожений", "Горошок заморожений"),
        ("Макарони твердих сортів", "Макарони т/с"),
        ("Хек с/м, тушка без голови", "Хек с/м б/г"),
        ("Цукор фас", "Цукор"),
        ("Борошно пшеничне, сорт вищий, ГСТУ 46.004", "Борошно в/г"),
        ("Молоко з масовою часткою жиру 2,5%", "Молоко 2,5%"),
        ("Молоко 2,5% жирності", "Молоко 2,5%"),
    ]:
        assert words(one) == words(other), one
    # тут слово справді позначає інший товар
    assert words("Борошно житнє") != words("Борошно")
    assert words("Чай зелений") != words("Чай чорний")
    assert words("Філе хека") != words("Хек тушка")
    # під цими назвами ціни різняться в рази
    assert not words("Сухарі") and not words("Ягоди заморожені")
    assert words("Сухарі панірувальні")


def test_one_supplier_price_is_not_usual():
    local = priced([50.0] * 6 + [40.0, 60.0, 45.0, 55.0], "молоко").assign(region="Житомирська область")
    assert is_local_price(local)
    assert not is_local_price(local.assign(region=[f"Область {i}" for i in range(10)]))


def test_product_names_have_no_standard_numbers():
    assert _tidy("Масло вершкове 73%, ДСТУ 4399:2005") == "Масло вершкове 73%"
    assert _tidy("Борошно пшеничне в/г,фасоване") == "Борошно пшеничне вищого ґатунку"
    assert _tidy("Молоко ДСТУ 2,5% жиру") == "Молоко 2,5% жиру"
    assert _tidy("Молоко 2,5%") == "Молоко 2,5%"


def test_general_title_is_a_doubt():
    assert is_general_title("Продукти харчування", "хек морожений")
    assert not is_general_title("Риба: хек, минтай", "Хек морожений")
    assert not is_general_title("", "Хек")
    assert not is_general_title("Фруктові та овочеві соки", "сік")
    assert not is_general_title("Закупівля цукру", "Цукор")


def test_places_hold_only_what_search_needs():
    data = {"buyers": [["Ліцей", "Одеська область", 5, 1, [[0, 50.0, "2026-12-01", "UA-1"]], "12345678"]]}
    assert buyers_mod.places(data) == {"places": [["Ліцей", "Одеська область", 1, "12345678"]]}


@pytest.mark.parametrize(
    "entity",
    [
        "КП «Здолбунівкомуненергія»",
        "КП «Володимиртепло»",
        "Прилукитепловодопостачання",
        'Приватне акціонерне товариство"Гадячгаз"',
        'КП "ПОЛТАВАВОДОКАНАЛ"',
        "Філія «Центр» АТ «Українська залізниця»",
    ],
)
def test_infrastructure_is_hidden(entity):
    assert is_military(entity)


def test_infrastructure_words_do_not_hide_schools_and_goods():
    for school in ("Дитячий будинок «Домашнє тепло»", "Залізничний ліцей", "Коледж енергетики", "Школа № 5"):
        assert not is_military(school) and not is_private_buyer(school)
    assert not is_military("Ліцей № 5", description="Вода мінеральна слабогаз. 1,5 л")
    assert is_private_buyer("ТОВАРИСТВО З ОБМЕЖЕНОЮ ВІДПОВІДАЛЬНІСТЮ «Кейтеринг»")
    assert is_private_buyer("Громадська організація «Безбар’єрні»")
