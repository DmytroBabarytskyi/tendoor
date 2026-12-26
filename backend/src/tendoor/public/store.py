"""Сховище публічної версії: два файли в каталозі — позиції (CSV.gz) і стан збору (JSON).

Між запусками GitHub Actions файли лежать у приватному репозиторії, тому база даних не потрібна.
"""

import json
import os
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

import pandas as pd

COLUMNS = [
    "item_id",
    "tender_id",
    "tender_code",
    "entity",
    "region",
    "description",
    "description_clean",
    "cpv_code",
    "base_unit_code",
    "unit_price_base",
    "quantity_base",
    "price_source",
    "vat_included",
    "date_published",
    "day",  # київська доба останньої зміни тендера (для завершених — доба завершення)
    "entity_code",  # ЄДРПОУ замовника; порожньо в добах, зібраних до появи цього стовпця
]
TEXT = {c: "string" for c in COLUMNS if c not in ("unit_price_base", "quantity_base")}


@dataclass
class Store:
    path: Path
    items: pd.DataFrame = field(default_factory=lambda: pd.DataFrame(columns=COLUMNS))
    days: dict[str, dict] = field(default_factory=dict)  # доба → підсумок збору

    @classmethod
    def load(cls, path: Path) -> "Store":
        items, state = path / "items.csv.gz", path / "state.json"
        if not items.exists() and not state.exists():
            return cls(path)  # перший запуск
        # наявність лише одного файла — пошкоджене сховище: краще зупинитися, ніж мовчки почати спочатку
        saved = pd.read_csv(items, dtype=TEXT, keep_default_na=False, na_values={"unit_price_base": [""]})
        if "entity_code" not in saved:
            saved["entity_code"] = pd.Series("", index=saved.index, dtype="string")
        return cls(
            path,
            saved,
            json.loads(state.read_text(encoding="utf-8"))["days"],
        )

    def add_day(self, day: date, rows: list[dict], tender_ids: set[str], summary: dict) -> None:
        """Записує добу; попередні версії тих самих тендерів замінюються новими."""
        new = pd.DataFrame(rows, columns=COLUMNS)
        old = self.items[~self.items["tender_id"].isin(tender_ids)]
        self.items = new if old.empty else (old if new.empty else pd.concat([old, new], ignore_index=True))
        self.days[day.isoformat()] = summary

    def prune(self, first_day: date) -> None:
        first = first_day.isoformat()
        self.items = self.items[self.items["day"] >= first].reset_index(drop=True)
        self.days = {d: s for d, s in self.days.items() if d >= first}

    def save(self) -> None:
        self.path.mkdir(parents=True, exist_ok=True)
        # спершу тимчасові файли: збій посеред запису не зіпсує вже зібраного
        items, state_tmp = self.path / "items.tmp.csv.gz", self.path / "state.tmp.json"
        self.items.sort_values("item_id").to_csv(items, index=False)
        state = {"days": dict(sorted(self.days.items()))}
        state_tmp.write_text(json.dumps(state, indent=1), encoding="utf-8")
        os.replace(items, self.path / "items.csv.gz")
        os.replace(state_tmp, self.path / "state.json")
