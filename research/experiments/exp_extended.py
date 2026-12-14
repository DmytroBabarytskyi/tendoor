"""Experiment 5 (revision): stronger baselines, feature-group ablation, human-standard evaluation with
two-phase weights, and a bootstrap that includes refitting.

    cd backend && uv run python ../research/experiments/exp_extended.py

Writes to results/:
  extended_<kind>.csv   for kind in isolated, blind, sighted: P, R, F1, AP of rules, the annotation-protocol rule,
                        supervised baselines and feature-group ablations (supervised models: nested CV);
  oof_<kind>.csv        out-of-fold scores of every supervised model for every labelled item;
  human_twophase.csv    all methods against the 78 human labels, with two-phase weights (phase 1: stratified
                        sample of 400 with Horvitz-Thompson weights; phase 2: 30 of 54 confirmed and 50 of 337
                        not-anomalous items of the blind session round, drawn at random within each class);
  human_twophase_boot.csv  bootstrap of AP gains under the human standard;
  refit_boot_<kind>.csv  out-of-bag bootstrap: every replicate refits the supervised models on the bootstrap
                        sample (threshold by inner CV) and evaluates on the items left out, so the intervals
                        include refitting variance; one-sided p-values with Holm correction;
  coverage.csv          share of the reference selection analysed by v1 and v2.
"""

import os

os.environ.setdefault("OMP_NUM_THREADS", "1")  # HistGradientBoosting on ~400 rows: threads only add overhead

import json

import numpy as np
import pandas as pd
from common import (
    LABELS,
    OUT,
    _best_threshold,
    load_labels,
    load_selection,
    scores,
    stratum_weights,
)
from joblib import Parallel, delayed
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score
from sklearn.model_selection import StratifiedKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from baselines import sigma3_score
from tendoor.ml.calibration import FEATURES, MONOTONE
from tendoor.ml.pipeline import DetectionParams, run_detection

KINDS = tuple(os.environ.get("KINDS", "isolated,blind,sighted").split(","))
B_REFIT = int(os.environ.get("B_REFIT", 400))
GROUPS = {
    "deviation": ["abs_z", "z", "log_ratio", "is_extreme", "is_noise"],
    "context": ["log_group_size", "group_spread", "text_dist", "desc_generic"],
    "units": ["pack_converted", "pack_mismatch", "has_pack", "unit_piece", "unit_weight", "unit_volume"],
    "source": ["src_unit_value", "src_contract", "src_expected", "log_qty"],
}


# ---------------------------------------------------------------- models: fit(X, y, seed) -> predict(X)
def _gbm(feats: list[str], monotone: bool):
    def fit(x: pd.DataFrame, y: np.ndarray, seed: int):
        m = HistGradientBoostingClassifier(
            max_depth=3, learning_rate=0.05, max_iter=300, l2_regularization=1.0, min_samples_leaf=10,
            class_weight="balanced", random_state=seed,
            monotonic_cst=[MONOTONE.get(f, 0) for f in feats] if monotone else None,
        ).fit(x[feats].astype(float), y)
        return lambda z: m.predict_proba(z[feats].astype(float))[:, 1]
    return fit


def _logreg(x, y, seed):
    m = make_pipeline(StandardScaler(), LogisticRegression(C=1.0, class_weight="balanced", max_iter=2000))
    m.fit(x[FEATURES].astype(float), y)
    return lambda z: m.predict_proba(z[FEATURES].astype(float))[:, 1]


def _forest(x, y, seed):
    m = RandomForestClassifier(500, min_samples_leaf=3, class_weight="balanced_subsample", random_state=seed, n_jobs=1)
    m.fit(x[FEATURES].astype(float), y)
    return lambda z: m.predict_proba(z[FEATURES].astype(float))[:, 1]


SUPERVISED = {
    "monotone GBM, all features (v2 ranking model)": _gbm(FEATURES, True),
    "GBM without monotone constraints": _gbm(FEATURES, False),
    "logistic regression": _logreg,
    "random forest": _forest,
    "monotone GBM: deviation features only": _gbm(GROUPS["deviation"], True),
    "monotone GBM: deviation + group context": _gbm(GROUPS["deviation"] + GROUPS["context"], True),
    "monotone GBM: deviation + context + units": _gbm(GROUPS["deviation"] + GROUPS["context"] + GROUPS["units"], True),
    "monotone GBM: |z| and description distance only": _gbm(["abs_z", "text_dist"], True),
    "monotone GBM: without 4 zero-attribution features": _gbm(
        [f for f in FEATURES if f not in ("is_extreme", "is_noise", "pack_mismatch", "src_expected")], True),
}
OURS = "monotone GBM, all features (v2 ranking model)"


def nested_cv(sub: pd.DataFrame, y: np.ndarray, w: np.ndarray, fit, folds=5, repeats=5):
    """Out-of-fold scores and decisions; threshold of each outer fold from an inner CV (max weighted F1)."""
    prob = np.zeros((repeats, len(sub)))
    flag = np.zeros((repeats, len(sub)))
    for rep in range(repeats):
        for tr, te in StratifiedKFold(folds, shuffle=True, random_state=rep).split(sub, y):
            inner = np.zeros(len(tr))
            for itr, ite in StratifiedKFold(folds, shuffle=True, random_state=100 + rep).split(tr, y[tr]):
                inner[ite] = fit(sub.iloc[tr[itr]], y[tr[itr]], rep)(sub.iloc[tr[ite]])
            t = _best_threshold(y[tr], inner, w[tr])
            p = fit(sub.iloc[tr], y[tr], rep)(sub.iloc[te])
            prob[rep, te], flag[rep, te] = p, p >= t
    return prob.mean(0), flag.mean(0) >= 0.5


# ---------------------------------------------------------------- unsupervised scores (label-independent)
def label_free_scores(df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Per item: score and own-threshold flag of the rules; also the v2 screening items with features."""
    v1 = run_detection(df, DetectionParams(pack_normalize=False, calibrate=False, text_split_min=60,
                                           text_subgroup_min=10)).items.set_index("item_id")
    base = run_detection(df, DetectionParams(calibrate=False)).items.set_index("item_id")
    s3 = sigma3_score(df).set_axis(df["item_id"])
    cards = {c["item_id"]: c for f in (LABELS / "blind_cards.json", LABELS / "expand15" / "blind_cards.json")
             if f.exists() for c in json.load(open(f, encoding="utf8"))}
    # the protocol's guide values applied mechanically to the card's reference median (annotated items only)
    ratio = pd.Series({i: c["price_base"] / c["peers"]["median"] if c["peers"]["median"] else 1.0
                       for i, c in cards.items()})
    t = pd.DataFrame(index=df["item_id"])
    t["sigma3"], t["sigma3_flag"] = s3, s3 > 3
    t["v1"], t["v1_flag"] = v1["risk"], v1["is_anomaly"].astype(bool)
    t["screening_v2"], t["screening_v2_flag"] = base["risk"], base["is_anomaly"].astype(bool)
    t["protocol_rule"] = np.abs(np.log(ratio)).reindex(t.index)
    t["protocol_rule_flag"] = ((ratio > 2) | (ratio < 0.4)).reindex(t.index)
    return t, base


RULES = {"3σ, CPV class × unit": "sigma3", "v1 (screening only)": "v1", "v2 screening stage": "screening_v2",
         "annotation-protocol rule (|log price/reference median|)": "protocol_rule"}


def evaluate_kind(kind: str, rules: pd.DataFrame, base: pd.DataFrame) -> pd.DataFrame:
    lab = load_labels(kind)
    w = stratum_weights(lab)
    lab = lab.join(base[FEATURES + ["risk"]], on="item_id").join(rules, on="item_id")
    y = lab["y"].to_numpy()
    ok = lab["risk"].notna().to_numpy()
    rows = []
    for name, col in RULES.items():
        s = lab[col].fillna(-1e9).to_numpy(float)
        rows.append({"method": name, "family": "rule", **scores(y, lab[col + "_flag"].fillna(False).to_numpy(bool), s, w)})
    oof = pd.DataFrame({"item_id": lab["item_id"], "y": y, "stratum": lab["stratum"], "weight": w})
    for col in RULES.values():
        oof[col] = lab[col].to_numpy(float)
    sub = lab[ok].reset_index(drop=True)
    res = Parallel(n_jobs=len(SUPERVISED))(delayed(nested_cv)(sub, y[ok], w[ok], fit) for fit in SUPERVISED.values())
    for name, (p, f) in zip(SUPERVISED, res, strict=True):
        prob, flag = np.zeros(len(lab)), np.zeros(len(lab), bool)
        prob[ok], flag[ok] = p, f
        oof[name] = prob
        rows.append({"method": name, "family": "supervised (nested CV)", **scores(y, flag, prob, w)})
        print(f"  {kind}: {name}: AP {rows[-1]['ap']:.3f}", flush=True)
    oof.to_csv(OUT / f"oof_{kind}.csv", index=False)
    table = pd.DataFrame(rows).set_index("method")
    table.round(4).to_csv(OUT / f"extended_{kind}.csv")
    return table


# ---------------------------------------------------------------- human standard, two-phase weights
def human_twophase(kind: str) -> None:
    human = {int(k): v for k, v in json.load(open(LABELS / "human_labels.json", encoding="utf8")).items()}
    session = load_labels("blind")  # phase-2 sampling frame: classes of the blind session round
    oof = pd.read_csv(OUT / f"oof_{kind}.csv").set_index("item_id")
    pop = pd.Series(json.load(open(LABELS / "strata.json", encoding="utf8"))["population"])
    n1 = pd.Series(json.load(open(LABELS / "strata.json", encoding="utf8"))["strata"]).value_counts()
    sess = session.set_index("item_id")["status"]
    cls_n1 = sess.value_counts()  # confirmed 54, not_anomaly 337
    h = pd.DataFrame({"status": pd.Series(human)})
    h = h[h["status"] != "needs_review"]
    # items without a usable label in this label set have no out-of-fold score: they are dropped (reported)
    h = h[h.index.isin(oof.index)]
    h["y"] = (h["status"] == "confirmed").astype(int)
    h["cls"] = sess.reindex(h.index)
    strata = pd.Series(json.load(open(LABELS / "strata.json", encoding="utf8"))["strata"]).rename(int)
    h["stratum"] = strata.reindex(h.index)
    cls_n2 = pd.Series(json.load(open(LABELS / "human_sample.json", encoding="utf8"))).map(sess).value_counts()
    h["w"] = h["stratum"].map(pop / n1).to_numpy() * h["cls"].map(cls_n1 / cls_n2).to_numpy()
    cols = [c for c in oof.columns if c not in ("y", "stratum", "weight")]
    y, w = h["y"].to_numpy(), h["w"].to_numpy()
    res = {c: average_precision_score(y, oof.loc[h.index, c].fillna(-1e9), sample_weight=w) for c in cols}
    prev_h = np.average(y, weights=w)
    llm = oof.loc[h.index, "y"].to_numpy()
    out = pd.DataFrame({"ap_human_standard": res})
    out.loc["_n_items", "ap_human_standard"] = len(h)
    out.loc["_prevalence_human_two_phase", "ap_human_standard"] = prev_h
    out.loc["_prevalence_annotator_full_sample", "ap_human_standard"] = np.average(oof["y"], weights=oof["weight"])
    out.loc["_llm_sensitivity_vs_human (weighted)", "ap_human_standard"] = np.average(llm[y == 1], weights=w[y == 1])
    out.loc["_llm_specificity_vs_human (weighted)", "ap_human_standard"] = np.average(1 - llm[y == 0], weights=w[y == 0])
    out.round(4).to_csv(OUT / f"human_twophase_{kind}.csv")
    print(out.round(3).to_string())
    # bootstrap within phase-2 cells (blind class) of the AP gain of the ranking model
    rng = np.random.default_rng(0)
    cells = [np.flatnonzero(h["cls"].to_numpy() == c) for c in h["cls"].unique()]
    s = {c: oof.loc[h.index, c].fillna(-1e9).to_numpy() for c in cols}
    gains = {c: [] for c in cols if c != OURS}
    for _ in range(2000):
        idx = np.concatenate([rng.choice(g, len(g), replace=True) for g in cells])
        if y[idx].sum() == 0:
            continue
        a = average_precision_score(y[idx], s[OURS][idx], sample_weight=w[idx])
        for c in gains:
            gains[c].append(a - average_precision_score(y[idx], s[c][idx], sample_weight=w[idx]))
    b = pd.DataFrame({c: {"gain_mean": np.mean(v), "lo": np.percentile(v, 2.5), "hi": np.percentile(v, 97.5),
                          "p_le_0": np.mean(np.array(v) <= 0)} for c, v in gains.items()}).T
    b.round(4).to_csv(OUT / f"human_twophase_boot_{kind}.csv")
    print(b.round(3).to_string())


# ---------------------------------------------------------------- bootstrap with refitting (out-of-bag)
REFIT_MODELS = {OURS: SUPERVISED[OURS], "GBM without monotone constraints": SUPERVISED["GBM without monotone constraints"],
                "logistic regression": _logreg}


def _one_replicate(b: int, lab: pd.DataFrame, w: np.ndarray) -> dict:
    rng = np.random.default_rng(10_000 + b)
    strata = lab["stratum"].to_numpy()
    bag = np.concatenate([rng.choice(np.flatnonzero(strata == s), (strata == s).sum(), replace=True)
                          for s in np.unique(strata)])
    oob = np.setdiff1d(np.arange(len(lab)), bag)
    y = lab["y"].to_numpy()
    ok = lab["risk"].notna().to_numpy()
    bag_ok = bag[ok[bag]]
    out = {}
    if y[oob].sum() == 0 or y[bag_ok].sum() < 5:
        return out
    yb, xb, wb = y[bag_ok], lab.iloc[bag_ok], w[bag_ok]
    for name, fit in REFIT_MODELS.items():
        inner = np.zeros(len(bag_ok))
        for tr, te in StratifiedKFold(3, shuffle=True, random_state=b).split(xb, yb):
            inner[te] = fit(xb.iloc[tr], yb[tr], b)(xb.iloc[te])
        thr = _best_threshold(yb, inner, wb)
        pred = fit(xb, yb, b)
        s = np.zeros(len(oob))
        m = ok[oob]
        s[m] = pred(lab.iloc[oob[m]])
        r = scores(y[oob], s >= thr, s, w[oob])
        out[f"{name}|ap"], out[f"{name}|f1"] = r["ap"], r["f1"]
    for name, col in RULES.items():
        r = scores(y[oob], lab[col + "_flag"].fillna(False).to_numpy(bool)[oob],
                   lab[col].fillna(-1e9).to_numpy(float)[oob], w[oob])
        out[f"{name}|ap"], out[f"{name}|f1"] = r["ap"], r["f1"]
    return out


def refit_bootstrap(kind: str, rules: pd.DataFrame, base: pd.DataFrame) -> None:
    lab = load_labels(kind)
    w = stratum_weights(lab)
    lab = lab.join(base[FEATURES + ["risk"]], on="item_id").join(rules, on="item_id").reset_index(drop=True)
    reps = Parallel(n_jobs=-1)(delayed(_one_replicate)(b, lab, w) for b in range(B_REFIT))
    t = pd.DataFrame([r for r in reps if r])
    t.round(5).to_csv(OUT / f"refit_replicates_{kind}.csv", index=False)
    rows = {}
    for metric in ("ap", "f1"):
        ours = t[f"{OURS}|{metric}"]
        others = [c.rsplit("|", 1)[0] for c in t.columns if c.endswith("|" + metric) and not c.startswith(OURS)]
        pvals = {}
        for o in others:
            d = ours - t[f"{o}|{metric}"]
            pvals[o] = (d <= 0).mean()
            rows[(metric, o)] = {"oob_mean_ours": ours.mean(), "oob_mean_other": t[f"{o}|{metric}"].mean(),
                                 "gain_mean": d.mean(), "lo": d.quantile(0.025), "hi": d.quantile(0.975),
                                 "p_le_0": pvals[o]}
        # Holm correction over the comparisons of this metric
        order = sorted(pvals, key=pvals.get)
        running = 0.0
        for i, o in enumerate(order):
            running = max(running, min(1.0, (len(order) - i) * pvals[o]))
            rows[(metric, o)]["p_holm"] = running
    out = pd.DataFrame(rows).T
    out.index.names = ["metric", "baseline"]
    out.attrs["replicates"] = len(t)
    out.round(4).to_csv(OUT / f"refit_boot_{kind}.csv")
    print(f"refit bootstrap {kind}: {len(t)} replicates")
    print(out.round(3).to_string())


def main() -> None:
    df = load_selection()
    rules, base = label_free_scores(df)
    cov = pd.Series({"items": len(df), "analysed_v1": int(rules["v1"].notna().sum()),
                     "analysed_v2": int(rules["screening_v2"].notna().sum())})
    cov["share_unanalysed_v2"] = 1 - cov["analysed_v2"] / cov["items"]
    cov.to_csv(OUT / "coverage.csv", header=["value"])
    print(cov.to_string())
    for kind in KINDS:
        if os.environ.get("SKIP_EXTENDED") and (OUT / f"oof_{kind}.csv").exists():
            continue  # reuse the nested-CV results of an earlier run
        print(evaluate_kind(kind, rules, base).round(3).to_string(), flush=True)
    for kind in ("isolated", "blind"):
        if not os.environ.get("SKIP_EXTENDED") and kind in KINDS:
            human_twophase(kind)
    for kind in KINDS:
        if kind != "sighted":
            refit_bootstrap(kind, rules, base)


if __name__ == "__main__":
    main()
