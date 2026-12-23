import json
from datetime import UTC, date, datetime

import httpx
import numpy as np
import pandas as pd
import pytest

from tendoor.infra.prozorro import ProzorroClient
from tendoor.public import build as build_mod
from tendoor.public.collect import collect, tender_rows
from tendoor.public.comparable import is_specific, keywords
from tendoor.public.moderation import Moderation
from tendoor.public.screening import has_personal_data, is_military
from tendoor.public.store import Store
from tendoor.services.normalization import clean_description

DAY = date(2026, 12, 16)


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


def test_store_with_missing_file_is_an_error(tmp_path):
    (tmp_path / "state.json").write_text('{"days": {}}', encoding="utf-8")
    with pytest.raises(FileNotFoundError):
        Store.load(tmp_path)


def filled_store(tmp_path, prices: list[float]) -> Store:
    rows = [
        tender_rows(tender(f"t{i:03}", qty=100, amount=p * 100), DAY, ["15"])[0]
        | {"entity": f"Ліцей {i % 40}"}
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
    prices = [round(float(p), 2) for p in rng.normal(50, 2.5, 300)] + [160.0, 50_000.0, 5.0]
    store = filled_store(tmp_path, prices)
    data, evidence = build_mod.build(store, moderation=Moderation(notes={"UA-t300": "Органічний"}))
    # UA-t301 — помилка в даних, UA-t302 — дешевше за медіану
    (a,) = data["anomalies"]
    assert a["code"] == "UA-t300"
    assert a["note"] == "Органічний"
    assert a["median"] == pytest.approx(50, rel=0.05)
    assert a["diff"] == pytest.approx((160 - a["median"]) * 100, rel=0.01)
    assert a["low"] < a["median"] < a["high"]
    assert a["compared"] == 39  # усі замовники, крім самого
    assert len({p["entity"] for p in a["peers"]}) == len(a["peers"]) == build_mod.PEERS
    assert len({p["entity"] for p in evidence[0]["compared_with"]}) == 39
    out = tmp_path / "site" / "data.json"
    build_mod.write(data, out)
    assert json.loads(out.read_text(encoding="utf-8"))["items"] == 303


def test_hidden_purchase_disappears_everywhere(tmp_path):
    store = filled_store(tmp_path, [50.0 + i % 5 for i in range(300)] + [160.0])
    (a,) = build(store)["anomalies"]
    peer = a["peers"][0]["code"]
    (b,) = build(store, hidden={peer})["anomalies"]
    assert peer not in {p["code"] for p in b["peers"]}
    assert build(store, hidden={"UA-t300"})["anomalies"] == []


def test_prices_with_and_without_vat_are_not_mixed(tmp_path):
    store = filled_store(tmp_path, [50.0 + i % 5 for i in range(300)] + [160.0])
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
        ("Філе хека", "Хек морожений", False),
        ("М’ясо куряче", "м'ясо куряче", True),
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
        ("Обласний клінічний госпіталь ветеранів війни", False),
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
    prices = [50.0 + i % 5 for i in range(300)] + [160.0]
    store = filled_store(tmp_path, prices)
    last = store.items["tender_id"] == "t300"
    store.items.loc[last, ["description", "description_clean"]] = ["Хліб сублімований", "хліб сублімований"]
    assert build(store)["anomalies"] == []


def test_sea_fish_without_species_is_generic():
    assert not keywords("Риба заморожена морська", "риба заморожена морська")
    assert keywords("Риба заморожена хек", "риба заморожена хек")
