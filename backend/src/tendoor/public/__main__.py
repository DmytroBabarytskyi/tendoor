"""Публічна версія без сервера:

python -m tendoor.public collect --store DIR [--budget-min 30]   # зібрати доби, яких бракує
python -m tendoor.public build   --store DIR --out data.json     # проаналізувати й записати дані сайту
"""

import argparse
import asyncio
import logging
from pathlib import Path

from tendoor.infra.prozorro import ProzorroClient
from tendoor.public import build, collect
from tendoor.public.store import Store


async def _collect(store: Store, budget_min: float) -> None:
    async with ProzorroClient(rate=15, retries=6) as client:
        done = await collect.collect(store, client, budget_min)
    logging.info("Зібрано діб: %s, позицій у сховищі: %s", done, len(store.items))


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
        build.write(data, args.out)
        if args.evidence:
            build.write(evidence, args.evidence)
        logging.info("Позицій: %s, показано: %s", data["items"], len(data["anomalies"]))


if __name__ == "__main__":
    main()
