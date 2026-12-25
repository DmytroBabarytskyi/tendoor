"""Клієнт публічного API Prozorro 2.5: фід змін тендерів і завантаження документів."""

import asyncio
import logging
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import datetime

import httpx

log = logging.getLogger(__name__)

DEFAULT_BASE_URL = "https://public-api.prozorro.gov.ua/api/2.5"


@dataclass(slots=True)
class FeedEntry:
    id: str
    date_modified: datetime
    status: str | None = None  # є лише за opt_fields="status"


@dataclass(slots=True)
class FeedPage:
    entries: list[FeedEntry]
    next_offset: str


class ProzorroClient:
    """Фід упорядкований за dateModified; offset — непрозорий курсор або unix-час початку."""

    def __init__(
        self,
        base_url: str = DEFAULT_BASE_URL,
        concurrency: int = 8,
        retries: int = 4,
        rate: float | None = None,  # межа запитів за секунду (None — без обмеження)
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._http = httpx.AsyncClient(
            base_url=base_url,
            timeout=httpx.Timeout(30.0),
            headers={"User-Agent": "Tendoor/0.1 (diploma research)"},
            transport=transport,
        )
        self._sem = asyncio.Semaphore(concurrency)
        self._retries = retries
        self._interval = 1 / rate if rate else 0.0
        self._next_slot = 0.0

    async def __aenter__(self) -> "ProzorroClient":
        return self

    async def __aexit__(self, *exc) -> None:
        await self.close()

    async def close(self) -> None:
        await self._http.aclose()

    async def _throttle(self) -> None:
        """Рівномірні інтервали між запитами: на сплески API відповідає 429."""
        if not self._interval:
            return
        now = asyncio.get_running_loop().time()
        slot = max(now, self._next_slot)
        self._next_slot = slot + self._interval
        if slot > now:
            await asyncio.sleep(slot - now)

    async def _get(self, url: str, params: dict | None = None) -> dict:
        delay = 1.0
        for attempt in range(self._retries + 1):
            try:
                async with self._sem:
                    await self._throttle()
                    resp = await self._http.get(url, params=params)
                if resp.status_code == 429 or resp.status_code >= 500:
                    raise httpx.HTTPStatusError("retryable", request=resp.request, response=resp)
                resp.raise_for_status()
                return resp.json()
            except (httpx.TransportError, httpx.HTTPStatusError) as exc:
                retryable = not isinstance(exc, httpx.HTTPStatusError) or (
                    exc.response.status_code == 429 or exc.response.status_code >= 500
                )
                if not retryable or attempt == self._retries:
                    raise
                log.warning("Prozorro %s: %s, повтор через %.0f с", url, exc, delay)
                await asyncio.sleep(delay)
                delay *= 2
        raise RuntimeError("unreachable")

    async def feed_page(self, offset: str, limit: int = 500, opt_fields: str = "") -> FeedPage:
        params = {"offset": offset, "limit": limit} | ({"opt_fields": opt_fields} if opt_fields else {})
        data = await self._get("/tenders", params=params)
        entries = [
            FeedEntry(e["id"], datetime.fromisoformat(e["dateModified"]), e.get("status"))
            for e in data["data"]
        ]
        return FeedPage(entries, data["next_page"]["offset"])

    async def feed(
        self,
        start: datetime,
        until: datetime,
        offset: str | None = None,
        limit: int = 500,
        opt_fields: str = "",
    ) -> AsyncIterator[FeedPage]:
        """Сторінки фіду від start (або збереженого offset) до until включно."""
        cursor = offset or f"{start.timestamp():.0f}"
        while True:
            page = await self.feed_page(cursor, limit, opt_fields)
            entries = [e for e in page.entries if e.date_modified <= until]
            done = not page.entries or len(entries) < len(page.entries)
            yield FeedPage(entries, page.next_offset)
            if done:
                return
            cursor = page.next_offset

    async def get_tender(self, tender_id: str) -> dict:
        return (await self._get(f"/tenders/{tender_id}"))["data"]

    async def get_contract(self, contract_id: str) -> dict:
        return (await self._get(f"/contracts/{contract_id}"))["data"]

    async def get_contracts(self, ids: list[str]) -> list[dict | Exception]:
        return await asyncio.gather(*(self.get_contract(i) for i in ids), return_exceptions=True)

    async def get_tenders(self, ids: list[str]) -> list[dict | Exception]:
        """Паралельне завантаження; помилка окремого документа не зупиняє пакет."""
        return await asyncio.gather(*(self.get_tender(i) for i in ids), return_exceptions=True)
