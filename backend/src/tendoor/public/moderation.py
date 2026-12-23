"""Виправлення вручну: `moderation.json` поруч із цим файлом.

hidden — коди закупівель (UA-…) або id позицій, які прибираються і зі списку, і з прикладів;
notes  — код закупівлі → пояснення замовника, яке показується біля запису.
Після зміни файла в main сайт перебудовується сам за кілька хвилин.
"""

import json
from dataclasses import dataclass, field
from pathlib import Path

PATH = Path(__file__).with_name("moderation.json")


@dataclass
class Moderation:
    hidden: set[str] = field(default_factory=set)
    notes: dict[str, str] = field(default_factory=dict)

    @classmethod
    def load(cls, path: Path = PATH) -> "Moderation":
        raw = json.loads(path.read_text(encoding="utf-8"))
        return cls(set(raw["hidden"]), dict(raw["notes"]))
