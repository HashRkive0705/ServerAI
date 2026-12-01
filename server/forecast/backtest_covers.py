"""Evaluate the served covers forecast against last week's observed covers."""

import argparse
from collections import Counter
import json
from pathlib import Path

from forecast import MIN_DAYS, forecast, metrics, read_series, train


def evaluate(rows, days):
    if not 1 <= days <= 90 or len(rows) < MIN_DAYS + days:
        raise ValueError(f"Choose 1 to 90 evaluation days with {MIN_DAYS} prior days")

    observed, predictions, seasonal = [], [], []
    selections = Counter()
    for target in range(len(rows) - days, len(rows)):
        history = rows[target - MIN_DAYS:target]
        report = forecast(train(history, "demand", "observed"))
        observed.append(rows[target][1])
        predictions.append(report["value"])
        seasonal.append(history[-7][1])
        selections[report["model"]] += 1

    served = metrics(observed, predictions)
    baseline = metrics(observed, seasonal)
    return {
        "evaluation_start": rows[-days][0].isoformat(),
        "evaluation_end": rows[-1][0].isoformat(),
        "days": days,
        "history_days_per_forecast": MIN_DAYS,
        "selections": dict(selections),
        "served": served,
        "seasonal_naive": baseline,
        "mae_change_vs_seasonal": served["mae"] - baseline["mae"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--days", type=int, default=14)
    args = parser.parse_args()
    try:
        report = evaluate(read_series(args.input), args.days)
    except (OSError, ValueError) as error:
        parser.exit(2, f"Backtest could not run: {error}\n")
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
