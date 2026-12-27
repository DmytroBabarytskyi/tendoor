"""Публічна версія без сервера:

python -m tendoor.public collect --store DIR [--budget-min 30]   # зібрати доби, яких бракує
python -m tendoor.public build   --store DIR --out data.json     # дані сайту, ще два JSON і таблиця Excel

Якщо поруч із data.json лежить зібрана сторінка (index.html), додає ще сторінки з цінами для пошуковиків.
"""

import argparse
import asyncio
import json
import logging
from pathlib import Path

from tendoor.infra.prozorro import ProzorroClient
from tendoor.public import build, buyers, charts, collect, pages, table, verify
from tendoor.public.store import Store


async def _collect(store: Store, budget_min: float) -> None:
    async with ProzorroClient(rate=15, retries=6) as client:
        done = await collect.collect(store, client, budget_min)
    logging.info("Зібрано діб: %s, позицій у сховищі: %s", done, len(store.items))


async def _verify(data: dict, evidence: list[dict], path: Path) -> tuple[dict, list[dict]]:
    known = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    async with ProzorroClient(rate=15, retries=4) as client:
        data, evidence, checked = await verify.verify(data, evidence, client, known)
    build.write(checked, path)
    return data, evidence


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    c = sub.add_parser("collect")
    c.add_argument("--store", type=Path, required=True)
    c.add_argument("--budget-min", type=float, default=30)
    b = sub.add_parser("build")
    b.add_argument("--store", type=Path, required=True)
    b.add_argument("--out", type=Path, required=True)
    b.add_argument("--evidence", type=Path, help="куди записати, з чим порівняно кожен запис")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)

    store = Store.load(args.store)
    if args.command == "collect":
        asyncio.run(_collect(store, args.budget_min))
    else:
        data, evidence = build.build(store)
        found = {a["id"] for a in data["anomalies"]}
        data, evidence = asyncio.run(_verify(data, evidence, args.store / "verified.json"))
        rejected = found - {a["id"] for a in data["anomalies"]}
        found_buyers = buyers.finish(data.pop("buyers"), data["anomalies"], rejected)
        points = charts.finish(data.pop("charts"), data["anomalies"], rejected)
        build.write(points, args.out.with_name("charts.json"))
        build.write(found_buyers, args.out.with_name("buyers.json"))
        build.write(buyers.places(found_buyers), args.out.with_name("places.json"))
        build.write(data, args.out)
        table.write_table(data, args.out.with_name("tendoor.xlsx"))
        if args.out.with_name("index.html").exists():
            logging.info("Сторінок із цінами: %s", pages.write_pages(data, args.out.parent))
        if args.evidence:
            build.write(build.compact(evidence), args.evidence)
        logging.info(
            "Позицій: %s, знайдено: %s, показано: %s", data["items"], len(found), len(data["anomalies"])
        )


if __name__ == "__main__":
    main()
