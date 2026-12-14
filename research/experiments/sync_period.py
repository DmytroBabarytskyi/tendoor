"""Синхронізація додаткового періоду для перевірки в часі (temporal holdout) — без запуску worker.

    cd backend && uv run python ../research/experiments/sync_period.py 2026-11-01 2026-11-30 15 03
    cd backend && uv run python ../research/experiments/sync_period.py resume <job_id>   # продовжити з курсора

Знімки еталонних вибірок (research/data) зроблено ДО цієї синхронізації: нові зміни тендерів,
опублікованих у серпні–вересні, не змінюють результатів статті.
"""

import asyncio
import logging
import os
import sys
from datetime import date

from tendoor.config import get_settings
from tendoor.infra.container import Container
from tendoor.infra.prozorro import ProzorroClient
from tendoor.services.sync import NormalizationService, SyncService


async def main() -> None:
    settings = get_settings()
    c = Container.build(settings)
    await c.raw_tenders.ensure_indexes()
    if sys.argv[1] == "resume":
        job = await c.sync_jobs.get(int(sys.argv[2]))
    else:
        d0, d1 = date.fromisoformat(sys.argv[1]), date.fromisoformat(sys.argv[2])
        job = await c.sync_jobs.create(d0, d1, sys.argv[3:] or ["15", "03"], ["goods"])
    normalizer = NormalizationService(c.raw_tenders, c.procurement)
    # нижча паралельність і більше повторів: публічний API відповідає 429 при 16 одночасних запитах
    concurrency = int(os.environ.get("SYNC_CONCURRENCY", "6"))
    async with ProzorroClient(settings.prozorro_url, concurrency=concurrency, retries=8) as client:
        await SyncService(client, c.raw_tenders, c.sync_jobs, normalizer).run(job)
    await c.sync_jobs.finish(job.id, "done")
    print("done", await c.sync_jobs.get(job.id))
    await c.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    asyncio.run(main())
