"""Збирає ізольовану розмітку трьох моделей, будує мітки більшістю і рахує узгодженість.

    python collect.py <каталог з out_<seed>_<k>.json> [каталог_результату кількість]   # напр. ../cpv03 200

seed 1 — Claude Opus 5.5, 2 — Claude Sonnet 5.5, 3 — Claude Haiku 5.5 (пакети: make_batches.py з тим самим seed).
Пише opus.json, sonnet.json, haiku.json, consensus.json (більшість із трьох; без більшості — needs_review)
та agreement.csv (κ Коена між розмітниками на позиціях, оцінених обома).
"""

import glob
import json
import sys
from collections import Counter
from itertools import combinations
from pathlib import Path

HERE = Path(__file__).resolve().parent
ANN = HERE.parent
MODELS = {"opus": 1, "sonnet": 2, "haiku": 3}
VALID = {"confirmed", "not_anomaly", "needs_review"}


def kappa(a: dict, b: dict) -> tuple[float, int, float]:
    ids = [k for k in a if k in b and a[k] != "needs_review" and b[k] != "needs_review"]
    n = len(ids)
    po = sum(a[k] == b[k] for k in ids) / n
    pa = Counter(a[k] for k in ids)
    pb = Counter(b[k] for k in ids)
    pe = sum(pa[c] * pb[c] for c in pa) / n / n
    return (po - pe) / (1 - pe), n, po


def status_map(path_glob: str, human: bool = False) -> dict:
    out = {}
    for f in sorted(glob.glob(path_glob)):
        for k, v in json.load(open(f, encoding="utf8")).items():
            s = v if human else v[0]
            out[str(k)] = "not_anomaly" if s == "false_positive" else s
    return out


def main() -> None:
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE
    dst = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else HERE
    expected = int(sys.argv[3]) if len(sys.argv) > 3 else 400
    labels = {}
    for name, seed in MODELS.items():
        d = {}
        for f in sorted(src.glob(f"out_{seed}_*.json")):
            d.update(json.load(open(f, encoding="utf8")))
        assert len(d) == expected and all(v[0] in VALID for v in d.values()), (name, len(d))
        json.dump(d, open(dst / f"{name}.json", "w", encoding="utf8"), ensure_ascii=False, indent=0)
        labels[name] = {k: v[0] for k, v in d.items()}
    cons = {}
    for k in labels["opus"]:
        c = Counter(labels[m][k] for m in MODELS)
        top, n = c.most_common(1)[0]
        cons[k] = top if n >= 2 else "needs_review"
    json.dump(cons, open(dst / "consensus.json", "w", encoding="utf8"), ensure_ascii=False, indent=0)
    labels["consensus"] = cons
    if dst == HERE:
        labels["blind (session)"] = status_map(str(ANN / "blind_decisions_*.json"))
        labels["sighted (session)"] = status_map(str(ANN / "decisions*.json"))
        labels["human (80)"] = status_map(str(ANN / "human_labels.json"), human=True)
    rows = ["a,b,kappa,n,raw_agreement"]
    for a, b in combinations(labels, 2):
        k, n, po = kappa(labels[a], labels[b])
        rows.append(f"{a},{b},{k:.3f},{n},{po:.3f}")
    (dst / "agreement.csv").write_text("\n".join(rows) + "\n", encoding="utf8")
    print("\n".join(rows))
    for m, d in labels.items():
        print(m, dict(Counter(d.values())))


if __name__ == "__main__":
    main()
