"""Аудит ізоляції розмітників: які інструменти викликав кожен екземпляр моделі (з транскриптів субагентів).

    python audit.py <каталог subagents сесії>  →  tool_audit.json

Транскрипти не публікуються (містять системний контекст робочого середовища); публікується лише перелік
викликів: модель, прочитаний файл пакета (з offset/limit), записаний файл відповіді.
"""

import glob
import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def main() -> None:
    out = []
    for f in sorted(glob.glob(os.path.join(sys.argv[1], "agent-*.jsonl"))):
        calls, model = [], None
        for line in open(f, encoding="utf8"):
            try:
                m = json.loads(line).get("message") or {}
            except json.JSONDecodeError:
                continue
            model = model or m.get("model")
            for x in m.get("content") or []:
                if isinstance(x, dict) and x.get("type") == "tool_use" and x["name"] != "SubagentHandback":
                    i = x["input"]
                    calls.append({"tool": x["name"], "file": os.path.basename(i.get("file_path", "")) or None,
                                  **{k: i[k] for k in ("offset", "limit") if k in i},
                                  **({"other": str(i)[:200]} if "file_path" not in i else {})})
        files = {c["file"] for c in calls}
        if any("batch" in str(fl) for fl in files):
            out.append({"model": model, "calls": calls})
    out.sort(key=lambda r: r["calls"][0]["file"])
    json.dump(out, open(HERE / "tool_audit.json", "w", encoding="utf8"), indent=1)
    ok = all(c["tool"] in ("Read", "Write") and ("batch" in c["file"] or c["file"].startswith(("out_", "pairs_", "parser_")))
             for r in out for c in r["calls"])
    print(f"{len(out)} розмітників; лише Read свого пакета і Write відповіді: {ok}")


if __name__ == "__main__":
    main()
