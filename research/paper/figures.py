"""Figures for the paper. Reads the CSV tables in ../experiments/results; runs nothing itself.

    python figures.py   ->  figs/*.png, figs/*.pdf
"""

from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

HERE = Path(__file__).resolve().parent
RES = HERE.parent / "experiments" / "results"
FIGS = HERE / "figs"
FIGS.mkdir(exist_ok=True)

plt.rcParams.update({
    "font.size": 9,
    "axes.grid": True,
    "grid.alpha": 0.3,
    "figure.dpi": 200,
    "savefig.bbox": "tight",
})

FEATURE_EN = {
    "abs_z": "Strength of deviation, |z|",
    "text_dist": "Description distance to group",
    "log_ratio": "Log ratio to group median",
    "z": "Direction of deviation, z",
    "log_qty": "Log quantity",
    "log_group_size": "Group size",
    "group_spread": "Price spread in group",
    "unit_piece": "Piece-type unit",
    "src_contract": "Price from contract",
    "src_unit_value": "Price from item unit value",
    "unit_weight": "Weight unit (kg)",
    "pack_converted": "Price converted from pack size",
    "desc_generic": "Generic description",
    "has_pack": "Pack size in description",
    "unit_volume": "Volume unit (l)",
    "pack_mismatch": "Price resembles per-pack price",
    "is_extreme": "Extreme (3 IQR)",
    "is_noise": "Density outlier",
    "src_expected": "Price from expected value",
}


def save(fig, name: str) -> None:
    for ext in ("png", "pdf"):
        fig.savefig(FIGS / f"{name}.{ext}")
    plt.close(fig)
    print(f"  -> figs/{name}.png")


def legend(ax, loc: str = "best", *, fontsize: float = 7.0, ncol: int = 1) -> None:
    """Legend on an opaque white backing, so an unavoidable overlap stays readable."""
    ax.legend(loc=loc, fontsize=fontsize, ncol=ncol, frameon=True, framealpha=0.92, edgecolor="none",
              facecolor="white", borderpad=0.4, handlelength=1.6, labelspacing=0.35)


def fig_importance() -> None:
    """Global importance: mean |phi| over flagged items, in risk points."""
    t = pd.read_csv(RES / "importance.csv", encoding="utf-8-sig", index_col=0)["mean_abs_phi_points"]
    t.index = [FEATURE_EN.get(i.split(" — ")[0], i) for i in t.index]
    t = t[t >= 0.1].sort_values()
    fig, ax = plt.subplots(figsize=(4.6, 3.2))
    ax.barh(t.index, t.to_numpy(), color="#3b6ea5")
    ax.set_xlabel("Mean |Shapley value|, risk points")
    ax.grid(axis="y", visible=False)
    pad = t.max() * 0.012
    for y, v in enumerate(t.to_numpy()):
        ax.text(v + pad, y, f"{v:.1f}", va="center", fontsize=7)
    ax.set_xlim(0, t.max() * 1.1)
    ax.margins(y=0.02)
    save(fig, "fig_importance")


def fig_synthetic_recall() -> None:
    """Recall by injected error type for the main variants, both categories."""
    t = pd.read_csv(RES / "synthetic.csv", encoding="utf-8-sig")
    methods = {
        "перший етап v2": "CAPS screening",
        "v1": "v1",
        "v2, калібратор на розширеній ізольованій розмітці": "CAPS (ranking model)",
        "гібрид, калібратор на розширеній ізольованій розмітці": "Hybrid",
    }
    types = [("recall moderate", "Moderate\n(×2–3)"), ("recall strong", "Strong\n(×5–10)"),
             ("recall unit", "Unit scale\n(×1000 /\n×0.001)"), ("recall lot_total", "Lot total\n(×qty)")]
    colors = ["#5aa469", "#b0b0b0", "#3b6ea5", "#d98c4a"]
    fig, axes = plt.subplots(1, 2, figsize=(7.2, 2.8), sharey=True)
    for ax, (cat, title) in zip(axes, (("15", "CPV 15 (training category)"), ("03", "CPV 03 (held out)")),
                                strict=True):
        sub = t[t["категорія"].str.startswith(cat)].set_index("метод")
        x = np.arange(len(types))
        w = 0.2
        for k, (m, label) in enumerate(methods.items()):
            vals = [sub.loc[m, c] for c, _ in types]
            ax.bar(x + (k - 1.5) * w, vals, w, label=label, color=colors[k])
        ax.set_xticks(x, [lbl for _, lbl in types], fontsize=7.5)
        ax.set_ylim(0, 1.15)
        ax.set_title(title, fontsize=9)
        ax.grid(axis="x", visible=False)
    axes[0].set_ylabel("Recall")
    handles, labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, labels, loc="lower center", ncol=4, fontsize=7, frameon=False,
               bbox_to_anchor=(0.5, -0.04))
    fig.subplots_adjust(bottom=0.3)
    save(fig, "fig_synthetic_recall")


ANN = HERE.parent / "annotation"


def _labels(pattern: str) -> dict[int, tuple[str, str]]:
    import glob
    import json

    out = {}
    for f in sorted(glob.glob(str(ANN / pattern))):
        for k, v in json.load(open(f, encoding="utf8")).items():
            out[int(k)] = ("not_anomaly" if v[0] == "false_positive" else v[0], v[1])
    return out


def fig_ablation() -> None:
    """AP of the screening stage and its ablations under the three label variants."""
    rows = {
        "v1": "v1 (перший етап, як у v1) — власний поріг",
        "+ pack sizes": "+ перерахунок фасовки — власний поріг",
        "+ finer split\n(CAPS screening)": "+ дрібніший текстовий поділ (перший етап v2) — власний поріг",
        "CAPS screening\nw/o CPV\ngrouping": "перший етап v2 без групування за ДК 021 — власний поріг",
        "CAPS screening\nw/o semantic\nsplit": "перший етап v2 без текстового поділу — власний поріг",
        "CAPS + ranking\nmodel": "v2: перший етап + калібратор (вкладена CV)",
    }
    variants = [("large", "Isolated, 2,122 items", "#3b6ea5"), ("isolated", "Isolated, first 400", "#d98c4a"),
                ("blind", "Blind session, first 400", "#8fb3d9"), ("sighted", "Sighted, first 400", "#b0b0b0")]
    fig, ax = plt.subplots(figsize=(7.2, 2.6))
    x = np.arange(len(rows))
    w = 0.2
    for k, (kind, label, color) in enumerate(variants):
        t = pd.read_csv(RES / f"labels_{kind}.csv", encoding="utf-8-sig", index_col=0)
        vals = [t.loc[key, "ap"] for key in rows.values()]
        ax.bar(x + (k - 1.5) * w, vals, w, label=label, color=color)
    ax.set_xticks(x, list(rows), fontsize=7.5)
    ax.set_ylabel("Average precision (weighted)")
    ax.set_ylim(0, 1)
    ax.grid(axis="x", visible=False)
    legend(ax, loc="upper left", ncol=4)
    save(fig, "fig_ablation")


def fig_agreement() -> None:
    """Confusion matrices between annotation rounds."""
    import json

    sighted, blind = _labels("decisions*.json"), _labels("blind_decisions_*.json")
    human = {int(k): v for k, v in json.load(open(ANN / "human_labels.json", encoding="utf8")).items()}
    iso = {int(k): v for k, v in json.load(open(ANN / "isolated" / "consensus.json", encoding="utf8")).items()}
    cls = ["confirmed", "not_anomaly", "needs_review"]
    names = ["confirmed", "not\nanomalous", "cannot\njudge"]

    def matrix(a: dict, b: dict) -> np.ndarray:
        m = np.zeros((3, 3), int)
        for i in set(a) & set(b):
            m[cls.index(a[i] if isinstance(a[i], str) else a[i][0]),
              cls.index(b[i] if isinstance(b[i], str) else b[i][0])] += 1
        return m

    pairs = [(matrix(sighted, blind), "Sighted (rows) vs blind (columns)", "n = 400, κ = 0.82 (binary)"),
             (matrix(human, iso), "Human (rows) vs isolated majority (columns)", "n = 80, κ = 0.62 (binary, 75 judged)")]
    fig, axes = plt.subplots(1, 2, figsize=(7.0, 3.0))
    fig.subplots_adjust(wspace=0.55)
    for ax, (m, title, note) in zip(axes, pairs, strict=True):
        ax.imshow(np.log1p(m), cmap="Blues")
        for (r, c), v in np.ndenumerate(m):
            ax.text(c, r, str(v), ha="center", va="center", fontsize=8,
                    color="white" if v > m.max() / 3 else "black")
        ax.set_xticks(range(3), names, fontsize=7)
        ax.set_yticks(range(3), names, fontsize=7)
        ax.set_title(f"{title}\n{note}", fontsize=8)
        ax.grid(False)
    save(fig, "fig_agreement")


def _large_labels() -> dict[str, tuple[str, str]]:
    """Isolated majority on all 2,122 items, with the majority reason among the agreeing models."""
    import json
    from collections import Counter

    per = {}
    for m in ("opus", "sonnet", "haiku"):
        d = json.load(open(ANN / "isolated" / f"{m}.json", encoding="utf8"))
        d.update(json.load(open(ANN / "expand15" / f"{m}.json", encoding="utf8")))
        per[m] = d
    cons = json.load(open(ANN / "isolated" / "consensus.json", encoding="utf8"))
    cons.update(json.load(open(ANN / "expand15" / "consensus.json", encoding="utf8")))
    out = {}
    for k, st in cons.items():
        rs = [per[m][k][1] for m in per if per[m][k][0] == st] or ["other"]
        out[k] = (st, Counter(rs).most_common(1)[0][0] if st != "needs_review" else "other")
    return out


def _category(status: str, reason: str) -> str:
    if status == "not_anomaly":
        return "justified"
    if status != "confirmed":
        return "other"
    return reason if reason in ("overpriced", "underpriced", "unit_error", "data_error") else "data_error"


def fig_label_composition() -> None:
    """Isolated majority labels by stratum: share of each reason."""
    import json

    lab = _large_labels()
    strata = json.load(open(ANN / "expand15" / "strata.json", encoding="utf8"))["strata"]
    reasons = [("overpriced", "over-priced", "#c0504d"), ("underpriced", "under-priced", "#4f81bd"),
               ("unit_error", "unit error", "#f0a04b"), ("data_error", "other data error", "#9b6fb0"),
               ("justified", "not anomalous", "#cfcfcf"), ("other", "cannot judge", "#7f7f7f")]
    order = [("top", "Top-50 flagged by v1"), ("mid", "Other flagged by v1"),
             ("normal_hi", "Not flagged, |z| ≥ 2"), ("normal_lo", "Not flagged, other")]
    fig, ax = plt.subplots(figsize=(3.5, 2.2))
    ticks = []
    for y, (s, label) in enumerate(order):
        items = [lab[i] for i in lab if strata.get(i) == s]
        left = 0.0
        for key, _, color in reasons:
            share = sum(1 for st, rs in items if _category(st, rs) == key) / len(items)
            ax.barh(y, share, height=0.7, left=left, color=color, edgecolor="white", linewidth=0.5)
            left += share
        ticks.append(f"{label}\n(n = {len(items)})")
    ax.set_yticks(range(len(order)), ticks, fontsize=7)
    ax.tick_params(axis="x", labelsize=7)
    ax.invert_yaxis()
    ax.set_xlim(0, 1)
    ax.set_xlabel("Share of annotated items", fontsize=7.5)
    ax.grid(axis="y", visible=False)
    handles = [plt.Rectangle((0, 0), 1, 1, color=c) for _, _, c in reasons]
    ax.legend(handles, [n for _, n, _ in reasons], fontsize=6.5, ncol=3, loc="upper center",
              bbox_to_anchor=(0.5, -0.28), frameon=False, columnspacing=1.0, handlelength=1.2,
              labelspacing=0.3, borderaxespad=0.0)
    save(fig, "fig_labels")


def fig_pr_curves() -> None:
    """Design-weighted precision–recall curves on the 2,122 isolated labels."""
    path = RES / "scores_large.csv"
    if not path.exists():
        print("  (scores_large.csv missing: run exp_labels.py large)")
        return
    t = pd.read_csv(path)
    y, w = t["y"].to_numpy(), t["weight"].to_numpy()
    curves = [("sigma3", "3σ, CPV class", "#8c8c8c", "--"), ("iforest_groups", "Isolation Forest in groups", "#d98c4a", "--"),
              ("v1", "v1 screening", "#b0b0b0", "-"), ("screening_v2", "CAPS screening", "#5aa469", "-"),
              ("calibrator", "CAPS + ranking model (nested CV)", "#3b6ea5", "-")]
    fig, ax = plt.subplots(figsize=(3.5, 3.1))
    for col, label, color, ls in curves:
        s = t[col].fillna(-1e9).to_numpy()
        order = np.argsort(-s, kind="stable")
        tp = np.cumsum(w[order] * y[order])
        fp = np.cumsum(w[order] * (1 - y[order]))
        prec, rec = tp / (tp + fp), tp / tp[-1]
        ax.plot(rec, prec, ls, color=color, label=label, linewidth=1.4)
    ax.set_xlabel("Recall (weighted)")
    ax.set_ylabel("Precision (weighted)")
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1.02)
    # легенда під графіком: усередині вона закривала криві
    ax.legend(loc="upper center", bbox_to_anchor=(0.45, -0.17), ncol=2, fontsize=6.5, frameon=False,
              handlelength=1.8, columnspacing=1.2, labelspacing=0.35)
    save(fig, "fig_pr")


if __name__ == "__main__":
    fig_importance()
    fig_synthetic_recall()
    fig_ablation()
    fig_agreement()
    fig_label_composition()
    fig_pr_curves()


def fig_reliability() -> None:
    """Reliability of the ranking scores: mean score vs observed rate per bin (weighted)."""
    t = pd.read_csv(RES / "reliability_large.csv")
    fig, ax = plt.subplots(figsize=(3.2, 2.6))
    ax.plot([0, 1], [0, 1], ":", color="#8c8c8c", linewidth=1)
    ax.plot(t["mean_score"], t["observed_rate"], "o-", color="#3b6ea5")
    for _, r in t.iterrows():
        # пологі точки підписані знизу, круті — ліворуч угорі, щоб підпис не перетинав лінію
        low = r["mean_score"] < 0.5
        ax.annotate(f"n={int(r['n'])}", (r["mean_score"], r["observed_rate"]), textcoords="offset points",
                    xytext=(0, -11) if low else (-5, 3), ha="center" if low else "right", fontsize=6.5)
    ax.set_xlabel("Mean score in bin")
    ax.set_ylabel("Observed confirmation rate")
    ax.set_xlim(-0.1, 1.05)
    ax.set_ylim(-0.13, 1.1)
    save(fig, "fig_reliability")


if __name__ == "__main__":
    fig_reliability()
