"""Черга з бюджетом (вимога R2): скільки підтверджених позицій і яка можлива переплата у верхніх k.

    cd backend && uv run python ../research/experiments/exp_budget.py [kind=large]

Для кожного методу позиції всієї еталонної вибірки впорядковуються за його скором; у верхні k (50, 100, 200,
400) потрапляють і розмічені, і нерозмічені. Точність@k — відношенний оцінювач Горвіца–Томпсона за
розміченими позиціями у верхніх k; підтверджених у верхніх k = точність × k. Для моделей з навчанням скори
розмічених позицій — поза фолдом, нерозмічених — середнє прогнозів моделей усіх фолдів (5 × 5).
Можлива переплата — для підтверджених з причиною overpriced (більшість розмітників): (ціна − медіана групи)
× обсяг, зважено. Інтервали — стратифікований бутстреп розмічених позицій (скори фіксовані).
Пише budget_<kind>.csv.
"""

import json
import os
import sys
from collections import Counter

os.environ.setdefault("OMP_NUM_THREADS", "1")

import numpy as np
import pandas as pd
from joblib import Parallel, delayed
from sklearn.model_selection import StratifiedKFold

from common import LABELS, OUT, load_labels, load_selection, stratum_weights
from exp_extended import FEATURES, SUPERVISED, label_free_scores

KIND = sys.argv[1] if len(sys.argv) > 1 else "large"
BUDGETS = (50, 100, 200, 400)
B = 1000
MODELS = {"ranking model (monotone GBM)": "monotone GBM, all features (v2 ranking model)",
          "random forest": "random forest"}
RULES = {"3σ, CPV class × unit": "sigma3", "v1 (screening only)": "v1", "v2 screening stage": "screening_v2"}


def reasons() -> pd.Series:
    """Причина більшості серед розмітників, що підтвердили позицію."""
    votes: dict[int, list[str]] = {}
    for d in (LABELS / "isolated", LABELS / "expand15"):
        for m in ("opus", "sonnet", "haiku"):
            f = d / f"{m}.json"
            if f.exists():
                for k, v in json.load(open(f, encoding="utf8")).items():
                    if v[0] == "confirmed":
                        votes.setdefault(int(k), []).append(v[1])
    return pd.Series({k: Counter(v).most_common(1)[0][0] for k, v in votes.items()})


def population_scores(name: str, lab: pd.DataFrame, pool: pd.DataFrame, seed: int) -> tuple[np.ndarray, np.ndarray]:
    fit = SUPERVISED[name]
    y = lab["y"].to_numpy()
    oof, rest = np.zeros(len(lab)), np.zeros(len(pool))
    for tr, te in StratifiedKFold(5, shuffle=True, random_state=seed).split(lab, y):
        pred = fit(lab.iloc[tr], y[tr], seed)
        oof[te] = pred(lab.iloc[te])
        rest += pred(pool) / 5
    return oof, rest


def main() -> None:
    df = load_selection()
    rules, base = label_free_scores(df)
    lab = load_labels(KIND)
    w = stratum_weights(lab)
    lab = lab.join(base[FEATURES + ["risk", "ratio"]], on="item_id").reset_index(drop=True)
    lab["w"] = w
    analysed = base.index[base["risk"].notna()]
    pool = base.loc[analysed.difference(lab["item_id"])].copy()
    lab = lab[lab["item_id"].isin(analysed)].reset_index(drop=True)

    q = df.set_index("item_id")
    reason = reasons()
    over = lab["item_id"].map(reason).eq("overpriced") & (lab["y"] == 1) & (lab["ratio"] > 1)
    price, qty = lab["item_id"].map(q["unit_price_base"]), lab["item_id"].map(q["quantity_base"])
    lab["excess"] = np.where(over, price * (1 - 1 / lab["ratio"]) * qty, 0.0)

    score = pd.DataFrame(index=analysed)
    for name, col in RULES.items():
        score[name] = rules[col].reindex(analysed)
    for name, key in MODELS.items():
        res = Parallel(n_jobs=5)(delayed(population_scores)(key, lab, pool, r) for r in range(5))
        s = pd.Series(np.nan, index=analysed)
        s.loc[lab["item_id"].to_numpy()] = np.mean([r[0] for r in res], axis=0)
        s.loc[pool.index] = np.mean([r[1] for r in res], axis=0)
        score[name] = s
        print("scored", name, flush=True)

    rng = np.random.default_rng(7)
    strata = lab.groupby("stratum").indices
    boot = [np.concatenate([rng.choice(ix, len(ix)) for ix in strata.values()]) for _ in range(B)]
    rows = []
    for name in score:
        s = score[name].fillna(-np.inf)
        order = s.sort_values(ascending=False, kind="stable")
        for k in BUDGETS:
            top = set(order.index[:k])
            inside = lab["item_id"].isin(top).to_numpy()

            def est(ix):
                m = inside[ix]
                ww, yy, ex = lab["w"].to_numpy()[ix][m], lab["y"].to_numpy()[ix][m], lab["excess"].to_numpy()[ix][m]
                if ww.sum() == 0:
                    return np.nan, np.nan
                return (ww * yy).sum() / ww.sum(), k * (ww * ex).sum() / ww.sum()

            p, money = est(np.arange(len(lab)))
            bs = np.array([est(ix) for ix in boot])
            rows.append({"method": name, "k": k, "labelled_in_top": int(inside.sum()),
                         "precision": p, "p_lo": np.nanquantile(bs[:, 0], 0.025), "p_hi": np.nanquantile(bs[:, 0], 0.975),
                         "confirmed": p * k, "overpayment_uah": money,
                         "m_lo": np.nanquantile(bs[:, 1], 0.025), "m_hi": np.nanquantile(bs[:, 1], 0.975)})
    out = pd.DataFrame(rows)
    out.round(4).to_csv(OUT / f"budget_{KIND}.csv", index=False)
    print(out.round(3).to_string())


if __name__ == "__main__":
    main()
