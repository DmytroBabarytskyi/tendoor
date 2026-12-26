"""Наочність для читача: розподіл цін для графіка й пояснення, чому модель відібрала запис."""

import numpy as np
import pandas as pd

BINS = 24
SHARES = np.linspace(0, 1, 21)  # крок 5 %: досить, щоб сказати, скільки замовників платять менше

# Внески ознак (значення Шеплі) адитивні, тож споріднені ознаки складаємо в один зрозумілий чинник
_FACTORS = {
    "price": ("abs_z", "z", "log_ratio", "is_extreme"),
    "peers": ("group_spread", "log_group_size"),
    "text": ("text_dist", "desc_generic"),
    "unit": (
        *("unit_piece", "unit_weight", "unit_volume", "pack_converted", "pack_mismatch", "has_pack"),
        *("src_unit_value", "src_contract", "src_expected"),
    ),
    "volume": ("log_qty", "is_noise"),
}
_FACTOR_OF = {feature: factor for factor, features in _FACTORS.items() for feature in features}


def buyer_prices(purchases: pd.DataFrame) -> np.ndarray:
    """Одна ціна на замовника — та сама засада, що й для медіани в `price_range`."""
    return np.exp(np.log(purchases["price"]).groupby(purchases["entity"]).median()).to_numpy()


def histogram(prices: np.ndarray, median: float, top: float) -> dict:
    """Скільки замовників платять у кожному проміжку цін; поодинокі дуже далекі ціни — окремим числом."""
    start = max(float(prices.min()), median / 3)
    end = max(min(float(prices.max()), median * 3), top)
    if end <= start:  # в усіх та сама ціна
        start, end = median * 0.9, median * 1.1
    counts, _ = np.histogram(prices, bins=BINS, range=(start, end))
    return {
        "from": round(start, 4),
        "to": round(end, 4),
        "counts": counts.tolist(),
        "outside": int(len(prices) - counts.sum()),
    }


def quantiles(prices: np.ndarray) -> list[float]:
    # на логарифмічній шкалі, як і медіана в `price_range`: інакше середина не збігалася б із нею
    return [round(float(p), 2) for p in np.exp(np.quantile(np.log(prices), SHARES))]


def factors(contributions: list[dict] | None) -> list[dict]:
    """Чинники бала, найвагоміші — перші; менші за один пункт не показуємо."""
    total: dict[str, float] = {}
    for c in contributions or []:
        name = _FACTOR_OF[c["feature"]]
        total[name] = total.get(name, 0) + c["points"]
    found = [{"name": n, "points": round(p)} for n, p in total.items() if abs(p) >= 1]
    return sorted(found, key=lambda f: -abs(f["points"]))
