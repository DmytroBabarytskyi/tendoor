"""Experiment 7 (revision): transfer to a held-out category on annotated relevance, and a temporal split.

    cd backend && uv run python ../research/experiments/exp_transfer.py

1. CPV 03 (agricultural products) with 200 annotated items (research/annotation/cpv03: strata by the v2
   screening decision, blind cards, three isolated annotators, majority labels). The ranking models trained on
   CPV 15 (isolated and blind-session labels) are applied without retraining; design-weighted AP and F1
   against the screening stage, v1 and the 3-sigma rule, with a stratified bootstrap of AP gains.
   -> results/transfer_cpv03.csv, transfer_cpv03_boot.csv
2. Temporal split within the CPV 15 annotation: the ranking model is trained on items published up to the
   median publication date of the annotated sample and evaluated on later items, and vice versa.
   -> results/temporal_split.csv
"""

import json

import numpy as np
import pandas as pd
from common import LABELS, OUT, _best_threshold, load_labels, load_selection, scores, stratum_weights
from sklearn.model_selection import StratifiedKFold

from baselines import sigma3_score
from tendoor.ml.calibration import FEATURES, Calibrator, load_calibrator
from tendoor.ml.pipeline import DetectionParams, run_detection
from tendoor.repositories.sql.analysis import AnalysisFilters

from datetime import date

CPV03 = AnalysisFilters(("03",), date(2026, 8, 1), date(2026, 9, 30))
V1 = DetectionParams(pack_normalize=False, calibrate=False, text_split_min=60, text_subgroup_min=10)


def _scores_table(df: pd.DataFrame) -> pd.DataFrame:
    base = run_detection(df, DetectionParams(calibrate=False)).items.set_index("item_id")
    v1 = run_detection(df, V1).items.set_index("item_id")
    t = base[FEATURES + ["risk", "is_anomaly"]].copy()
    t["v1"], t["v1_flag"] = v1["risk"], v1["is_anomaly"].astype(bool)
    s3 = sigma3_score(df).set_axis(df["item_id"])
    t = t.reindex(df["item_id"])
    t["sigma3"], t["sigma3_flag"] = s3, s3 > 3
    return t


def transfer() -> None:
    df = load_selection(CPV03)
    t = _scores_table(df)
    st = json.load(open(LABELS / "cpv03" / "strata.json", encoding="utf8"))
    cons = json.load(open(LABELS / "cpv03" / "consensus.json", encoding="utf8"))
    lab = pd.DataFrame({"item_id": [int(k) for k in cons], "status": list(cons.values())})
    lab = lab[lab["status"] != "needs_review"].reset_index(drop=True)
    lab["y"] = (lab["status"] == "confirmed").astype(int)
    lab["stratum"] = lab["item_id"].astype(str).map(st["strata"])
    pop = pd.Series(st["population"])
    w = lab["stratum"].map(pop / lab["stratum"].value_counts()).to_numpy(float)
    lab = lab.join(t, on="item_id")
    ok = lab["risk"].notna().to_numpy()
    y = lab["y"].to_numpy()
    methods = {
        "3σ, CPV class × unit": (lab["sigma3_flag"].to_numpy(bool), lab["sigma3"].fillna(-1).to_numpy(float)),
        "v1 (screening only)": (lab["v1_flag"].fillna(False).to_numpy(bool), lab["v1"].fillna(-1).to_numpy(float)),
        "CAPS screening stage": (lab["is_anomaly"].fillna(False).to_numpy(bool), lab["risk"].fillna(-1).to_numpy(float)),
    }
    for name, path in (("ranking model trained on CPV 15, 2,122 isolated labels", "calibrator_large.joblib"),
                       ("ranking model trained on CPV 15, isolated labels", "calibrator_isolated.joblib"),
                       ("ranking model trained on CPV 15, blind-session labels", "calibrator_blind.joblib")):
        cal = load_calibrator(OUT / path)
        p = np.zeros(len(lab))
        p[ok] = cal.predict_proba(lab[ok])
        flag = p >= cal.meta["threshold"]
        methods[name] = (flag, p)
        ext = lab["is_extreme"].fillna(0).astype(float).to_numpy() > 0
        methods[name.replace("ranking model", "hybrid (extremes + ranking model)")] = (flag | ext, p + ext)
    rows = {n: scores(y, f, s, w) for n, (f, s) in methods.items()}
    out = pd.DataFrame(rows).T
    out["n_labelled"], out["n_confirmed"] = len(lab), int(y.sum())
    out.round(4).to_csv(OUT / "transfer_cpv03.csv")
    print(out.round(3).to_string())
    rng = np.random.default_rng(0)
    groups = [np.flatnonzero(lab["stratum"].to_numpy() == s) for s in lab["stratum"].unique()]
    ref = "ranking model trained on CPV 15, 2,122 isolated labels"
    gains = {n: [] for n in methods if n != ref}
    for _ in range(2000):
        idx = np.concatenate([rng.choice(g, len(g), replace=True) for g in groups])
        a = scores(y[idx], methods[ref][0][idx], methods[ref][1][idx], w[idx])["ap"]
        for n in gains:
            gains[n].append(a - scores(y[idx], methods[n][0][idx], methods[n][1][idx], w[idx])["ap"])
    b = pd.DataFrame({n: {"gain_mean": np.mean(v), "lo": np.percentile(v, 2.5), "hi": np.percentile(v, 97.5),
                          "p_le_0": np.mean(np.array(v) <= 0)} for n, v in gains.items()}).T
    b.round(4).to_csv(OUT / "transfer_cpv03_boot.csv")
    print(b.round(3).to_string())


def temporal() -> None:
    df = load_selection()
    t = _scores_table(df)
    rows = []
    for kind in ("large", "isolated", "blind"):
        lab = load_labels(kind)
        w = stratum_weights(lab)
        lab = lab.join(t, on="item_id").join(df.set_index("item_id")["date_published"], on="item_id")
        cut = lab["date_published"].median()
        for name, train_mask in (("train early, test late", lab["date_published"] <= cut),
                                 ("train late, test early", lab["date_published"] > cut)):
            tr = (train_mask & lab["risk"].notna()).to_numpy()
            te = (~train_mask).to_numpy()
            y = lab["y"].to_numpy()
            sub = lab[tr]
            inner = np.zeros(tr.sum())
            for a, b in StratifiedKFold(5, shuffle=True, random_state=0).split(sub, y[tr]):
                inner[b] = Calibrator.fit(sub.iloc[a], y[tr][a]).predict_proba(sub.iloc[b])
            thr = _best_threshold(y[tr], inner, w[tr])
            cal = Calibrator.fit(sub, y[tr])
            okte = te & lab["risk"].notna().to_numpy()
            p = np.zeros(len(lab))
            p[okte] = cal.predict_proba(lab[okte])
            yt, wt = y[te], w[te]
            res = {"labels": kind, "split": name, "cut": str(cut.date()), "n_train": int(tr.sum()),
                   "pos_train": int(y[tr].sum()), "n_test": int(te.sum()), "pos_test": int(yt.sum())}
            for m, (f, s) in {
                "ranking model": (p[te] >= thr, p[te]),
                "CAPS screening": (lab["is_anomaly"].fillna(False).to_numpy(bool)[te], lab["risk"].fillna(-1).to_numpy(float)[te]),
                "v1": (lab["v1_flag"].fillna(False).to_numpy(bool)[te], lab["v1"].fillna(-1).to_numpy(float)[te]),
                "3σ": (lab["sigma3_flag"].to_numpy(bool)[te], lab["sigma3"].fillna(-1).to_numpy(float)[te]),
            }.items():
                r = scores(yt, f, s, wt)
                res[f"{m} AP"], res[f"{m} F1"] = r["ap"], r["f1"]
            rows.append(res)
    out = pd.DataFrame(rows)
    out.round(4).to_csv(OUT / "temporal_split.csv", index=False)
    print(out.round(3).to_string())


if __name__ == "__main__":
    transfer()
    temporal()
