"""Приклад двох сигналів (Discussion, P2): три класи CPV зі знімка вибірки, розгорнута модель.

    cd backend && uv run python ../research/experiments/exp_example_classes.py  ->  results/example_classes.csv

Класи 1553 (масло), 1551 (молоко), 1542 (рафіновані олії). Високий ризик = позначка моделі ранжування;
ймовірна помилка даних = екстремум (зовнішні межі Тьюкі); третя величина — екстремуми, які не потрапили б
у чергу лише через модель ранжування.
"""

import pandas as pd
from common import OUT, load_selection

from tendoor.ml.pipeline import DetectionParams, run_detection

CLASSES = ["1553", "1551", "1542"]


def main() -> None:
    df = load_selection()
    sub = df[df["cpv_code"].astype(str).str[:4].isin(CLASSES)]
    it = run_detection(sub, DetectionParams()).items
    flag = it["is_anomaly"].fillna(False).astype(bool)
    ext = it["is_extreme"].fillna(False).astype(bool)
    out = pd.Series({"items": len(sub), "analysed": int(it["risk"].notna().sum()), "high_risk": int(flag.sum()),
                     "likely_data_error": int(ext.sum()), "data_error_not_high_risk": int((ext & ~flag).sum())})
    out.to_csv(OUT / "example_classes.csv", header=["value"])
    print(out.to_string())


if __name__ == "__main__":
    main()
