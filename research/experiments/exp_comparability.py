"""Experiment 6 (revision): direct evaluation of the comparability layer.

    cd backend && uv run python ../research/experiments/exp_comparability.py tasks <dir>   # annotation batches
    cd backend && uv run python ../research/experiments/exp_comparability.py eval           # parser + pair results
    cd backend && uv run python ../research/experiments/exp_comparability.py grid           # sensitivity
    cd backend && uv run --with sentence-transformers python ../research/experiments/exp_comparability.py embed

1. Pack-size parser: 300 descriptions (200 with piece-type units, 100 with kg / l units), net content per unit
   labelled by isolated language-model annotators (research/annotation/comparability/); precision and recall
   of detection, accuracy of the extracted size.
2. Comparability of groups: 100 random within-group pairs from each of three grouping schemes (v2 groups;
   v2 without the semantic split; CPV class x unit, as for the 3-sigma baseline), pooled and shuffled, judged
   by the same annotators without knowing the scheme; share of comparable pairs per scheme.
3. Sensitivity of the semantic split (silhouette threshold, k_max, split size) and TF-IDF vs. sentence
   embeddings: AP of the screening stage and of the ranking model (nested CV) on the isolated labels.
"""

import json
import random
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from common import LABELS, OUT, load_labels, load_selection, nested_cv, scores, stratum_weights

from tendoor.ml import pipeline
from tendoor.ml.calibration import FEATURES
from tendoor.ml.packaging import PIECE_UNITS, parse_pack
from tendoor.ml.pipeline import DetectionParams, run_detection

CMP = LABELS / "comparability"
SCHEMES = {
    "v2 groups": DetectionParams(calibrate=False),
    "v2 without semantic split": DetectionParams(calibrate=False, text_split=False),
}

PARSER_ROLE = """Ти — аналітик даних публічних закупівель. Для кожного опису товару визнач фасовку: вміст однієї
одиниці товару (однієї штуки, пачки, пляшки, банки, упаковки) в кілограмах або літрах, якщо він явно зазначений в
описі. Якщо в описі кілька упаковок в одній одиниці (наприклад, «10×10 г» або «20 пакетиків по 2 г»), вкажи загальний
вміст однієї одиниці. Якщо фасовка не зазначена або описано лише вимогу до якості (наприклад, «жирність 2,5%»), відповідь — null.

ВІДПОВІДЬ: JSON-об'єкт {"<id>": [<число або null>, "<kg|l|null>"], ...} для всіх описів.

ОПИСИ
"""

PAIR_ROLE = """Ти — аудитор, що порівнює ціни за одиницю в публічних закупівлях. Для кожної пари товарних позицій
вирішити, чи коректно порівнювати їхні ціни за одиницю (за вказаною базовою одиницею) як ціни на той самий товар:
- comparable — той самий товар або взаємозамінні товари; різниця в ціні за одиницю означала б різну ціну за те саме;
- partly — подібні товари, але сорт, жирність, обробка, фасовка чи призначення можуть суттєво змінити ціну за одиницю
  (наприклад, у півтора-два рази);
- not_comparable — різні товари, порівняння цін за одиницю не має сенсу.

ВІДПОВІДЬ: JSON-об'єкт {"<id>": "<comparable|partly|not_comparable>", ...} для всіх пар.

ПАРИ (опис; код ДК 021; базова одиниця)
"""


def _class_groups(d: pd.DataFrame) -> pd.Series:
    return d["base_unit_code"] + "|" + d["cpv_code"].fillna("").str[:4]


def make_tasks(out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    CMP.mkdir(exist_ok=True)
    df = load_selection()
    rng = random.Random(2026)
    # 1) parser sample
    piece = df[df["base_unit_code"].isin(PIECE_UNITS)]
    weight = df[df["base_unit_code"].isin(["KGM", "LTR"])]
    sample = pd.concat([piece.sample(200, random_state=1), weight.sample(100, random_state=2)])
    sample = sample.sample(frac=1, random_state=3)
    parser = [{"id": int(r.item_id), "desc": r.description, "unit": r.base_unit_code} for r in sample.itertuples()]
    json.dump(parser, open(CMP / "parser_sample.json", "w", encoding="utf8"), ensure_ascii=False, indent=0)
    text = PARSER_ROLE + "\n".join(f"id {p['id']} | {p['desc']}" for p in parser) + "\n"
    (out / "parser_batch.txt").write_text(text, encoding="utf8")
    # 2) pairs
    pairs = []
    for scheme, params in SCHEMES.items():
        items = run_detection(df, params).items
        items = items[items["risk"].notna()]
        d = df.set_index("item_id").loc[items["item_id"]]
        groups = items.set_index("item_id")["group"]
        _add_pairs(pairs, scheme, groups, d, rng)
    d = df.set_index("item_id")
    _add_pairs(pairs, "CPV class x unit", _class_groups(df).set_axis(df["item_id"]), d, rng)
    rng.shuffle(pairs)
    for k, p in enumerate(pairs):
        p["id"] = k + 1
    json.dump(pairs, open(CMP / "pairs.json", "w", encoding="utf8"), ensure_ascii=False, indent=0)
    for b in range(2):
        part = pairs[b * 150:(b + 1) * 150]
        text = PAIR_ROLE + "\n".join(
            f"id {p['id']} | A: {p['a_desc']}; {p['a_cpv']}; {p['unit']} | B: {p['b_desc']}; {p['b_cpv']}; {p['unit']}"
            for p in part) + "\n"
        (out / f"pairs_batch_{b}.txt").write_text(text, encoding="utf8")
    print(f"parser {len(parser)}, pairs {len(pairs)} -> {out}")


def _add_pairs(pairs: list, scheme: str, groups: pd.Series, d: pd.DataFrame, rng: random.Random, n: int = 100) -> None:
    members = groups.groupby(groups).groups
    ids = [i for i in groups.index if len(members[groups[i]]) >= 10]
    for _ in range(n):
        a = rng.choice(ids)
        b = rng.choice([j for j in members[groups[a]] if j != a])
        pairs.append({"scheme": scheme, "a": int(a), "b": int(b), "unit": d.loc[a, "base_unit_code"],
                      "a_desc": d.loc[a, "description"], "b_desc": d.loc[b, "description"],
                      "a_cpv": d.loc[a, "cpv_code"], "b_cpv": d.loc[b, "cpv_code"]})


def evaluate() -> None:
    rows = {}
    # parser
    sample = json.load(open(CMP / "parser_sample.json", encoding="utf8"))
    for ann in ("opus", "sonnet"):
        path = CMP / f"parser_{ann}.json"
        if not path.exists():
            continue
        lab = json.load(open(path, encoding="utf8"))
        tp = fp = fn = tn = exact = 0
        for s in sample:
            truth = lab.get(str(s["id"]), [None, None])
            t = truth[0] if truth and truth[0] not in (None, "null") else None
            p = parse_pack(s["desc"])
            if p and t:
                tp += 1
                exact += abs(p[0] - float(t)) <= 0.01 * float(t) + 1e-9 and p[1] == truth[1]
            elif p and not t:
                fp += 1
            elif t and not p:
                fn += 1
            else:
                tn += 1
        rows[f"parser vs {ann}"] = {"tp": tp, "fp": fp, "fn": fn, "tn": tn, "precision": tp / (tp + fp),
                                    "recall": tp / (tp + fn), "size_exact_among_tp": exact / tp if tp else np.nan}
    pd.DataFrame(rows).T.round(4).to_csv(OUT / "parser_eval.csv")
    print(pd.DataFrame(rows).T.round(3).to_string())
    # pairs
    pairs = pd.DataFrame(json.load(open(CMP / "pairs.json", encoding="utf8"))).set_index("id")
    res = {}
    for ann in ("opus", "sonnet"):
        path = CMP / f"pairs_{ann}.json"
        if path.exists():
            pairs[ann] = pd.Series({int(k): v for k, v in json.load(open(path, encoding="utf8")).items()})
    anns = [a for a in ("opus", "sonnet") if a in pairs]
    for scheme, g in pairs.groupby("scheme"):
        r = {}
        for a in anns:
            r[f"comparable_{a}"] = (g[a] == "comparable").mean()
            r[f"not_comparable_{a}"] = (g[a] == "not_comparable").mean()
        if len(anns) == 2:
            both = g[anns[0]] == g[anns[1]]
            r["raw_agreement"] = both.mean()
        res[scheme] = r
    pd.DataFrame(res).T.round(4).to_csv(OUT / "pairs_eval.csv")
    print(pd.DataFrame(res).T.round(3).to_string())


def _quality(df: pd.DataFrame, params: DetectionParams, lab: pd.DataFrame, w: np.ndarray, with_cal: bool) -> dict:
    items = run_detection(df, params).items.set_index("item_id")
    t = lab.join(items[FEATURES + ["risk", "is_anomaly"]], on="item_id")
    y = t["y"].to_numpy()
    r = {"groups_analysed": int(items.loc[items["risk"].notna(), "group"].nunique()),
         "share_analysed": float(items["risk"].notna().mean()),
         "ap_screening": scores(y, t["is_anomaly"].fillna(False).to_numpy(bool),
                                t["risk"].fillna(-1).to_numpy(float), w)["ap"]}
    if with_cal:
        t["analysed"] = t["risk"].notna()
        prob, flag = nested_cv(t, w, repeats=2)
        r["ap_ranking_model"] = scores(y, flag, prob, w)["ap"]
    return r


def grid() -> None:
    df = load_selection()
    lab = load_labels("isolated")
    w = stratum_weights(lab)
    rows = []
    for sil in (0.05, 0.10, 0.15, 0.20, 0.25, 0.30):
        rows.append({"parameter": "silhouette_min", "value": sil,
                     **_quality(df, DetectionParams(calibrate=False, silhouette_min=sil), lab, w, True)})
        print(rows[-1], flush=True)
    for k in (3, 4, 6, 12):
        rows.append({"parameter": "k_max", "value": k, **_quality(df, DetectionParams(calibrate=False, k_max=k), lab, w, True)})
        print(rows[-1], flush=True)
    for m in (20, 60, 100):
        rows.append({"parameter": "text_split_min", "value": m,
                     **_quality(df, DetectionParams(calibrate=False, text_split_min=m), lab, w, True)})
        print(rows[-1], flush=True)
    for m in (5, 20):
        rows.append({"parameter": "min_group_size", "value": m,
                     **_quality(df, DetectionParams(calibrate=False, min_group_size=m), lab, w, True)})
        print(rows[-1], flush=True)
    pd.DataFrame(rows).round(4).to_csv(OUT / "split_sensitivity.csv", index=False)


def embed() -> None:
    """Semantic split with multilingual sentence embeddings instead of TF-IDF (same k-means and silhouette rule)."""
    from sentence_transformers import SentenceTransformer
    from sklearn.cluster import KMeans
    from sklearn.metrics import silhouette_score

    df = load_selection()
    lab = load_labels("isolated")
    w = stratum_weights(lab)
    model = SentenceTransformer("sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2")
    vec: dict[str, np.ndarray] = {}  # embeddings of the lemmatised group texts, computed on demand
    original = pipeline.split_by_text

    def split_embed(texts_s: pd.Series, p: DetectionParams):
        labels0, terms, sil0 = original(texts_s, DetectionParams(**{**p.as_dict(), "text_split": False}))
        n = len(texts_s)
        k_max = min(p.k_max, n // p.text_subgroup_min)
        if not p.text_split or n < p.text_split_min or k_max < 2:
            return labels0, terms, None
        raw = texts_s.fillna("").tolist()
        missing = [t for t in set(raw) if t not in vec]
        if missing:
            vec.update(zip(missing, model.encode(missing, batch_size=256, normalize_embeddings=True,
                                                 show_progress_bar=False)))
        x = np.vstack([vec[t] for t in raw])
        best = None
        for k in range(2, k_max + 1):
            labels = KMeans(n_clusters=k, n_init=3, random_state=p.random_state).fit_predict(x)
            if np.bincount(labels, minlength=k).min() < p.text_subgroup_min or len(set(labels)) < 2:
                continue
            score = silhouette_score(x, labels)
            if best is None or score > best[1]:
                best = (labels, score)
        if best is None or best[1] < p.silhouette_min:
            return labels0, terms, None
        return best[0], [[] for _ in range(best[0].max() + 1)], float(best[1])

    rows = [{"text_representation": "TF-IDF (v2)", **_quality(df, DetectionParams(calibrate=False), lab, w, True)}]
    pipeline.split_by_text = split_embed
    try:
        for sil in (0.05, 0.10, 0.15):
            rows.append({"text_representation": f"sentence embeddings, silhouette > {sil}",
                         **_quality(df, DetectionParams(calibrate=False, silhouette_min=sil), lab, w, True)})
            print(rows[-1], flush=True)
    finally:
        pipeline.split_by_text = original
    pd.DataFrame(rows).round(4).to_csv(OUT / "embeddings.csv", index=False)
    print(pd.DataFrame(rows).round(3).to_string())


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "tasks":
        make_tasks(Path(sys.argv[2]))
    elif cmd == "eval":
        evaluate()
    elif cmd == "grid":
        grid()
    elif cmd == "embed":
        embed()
