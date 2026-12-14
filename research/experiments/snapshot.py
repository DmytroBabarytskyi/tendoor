"""Знімок вибірок статті з бази (CSV.gz), щоб експерименти відтворювались без PostgreSQL (локально чи на Kaggle).

    cd backend && uv run python ../research/experiments/snapshot.py

Пише research/data/selection_<cpv>_<from>_<to>.csv.gz. common.load_selection читає знімок, якщо він є
(TENDOOR_FROM_DB=1 — примусово з бази).
"""

from common import DATA, REFERENCE, snapshot_path, load_selection_db
from tendoor.repositories.sql.analysis import AnalysisFilters

from datetime import date

SELECTIONS = [REFERENCE, AnalysisFilters(("03",), date(2026, 8, 1), date(2026, 9, 30))]


def main() -> None:
    DATA.mkdir(exist_ok=True)
    for f in SELECTIONS:
        df = load_selection_db(f)
        path = snapshot_path(f)
        df.to_csv(path, index=False, compression="gzip")
        print(f"{path.name}: {len(df)}")


if __name__ == "__main__":
    main()
