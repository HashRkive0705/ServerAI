"""Train and serve a one-day-ahead forecast for one daily KPI series."""

import argparse
import csv
from datetime import date, timedelta
import json
import math
from pathlib import Path

import joblib
from sklearn import __version__ as sklearn_version
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, root_mean_squared_error

LAGS = (1, 7, 14, 28)
MIN_DAYS = 84
ARTIFACT_VERSION = 1


def read_series(path):
    with Path(path).open(encoding="utf-8-sig", newline="") as source:
        return parse_series(source)


def parse_series(source):
    reader = csv.DictReader(source)
    if reader.fieldnames != ["date", "value"]:
        raise ValueError("Expected exactly the columns date,value")
    rows = [(date.fromisoformat(row["date"]), float(row["value"])) for row in reader]
    if len(rows) < MIN_DAYS:
        raise ValueError(f"Expected at least {MIN_DAYS} consecutive daily observations")
    for index, (day, value) in enumerate(rows):
        if not math.isfinite(value) or value < 0:
            raise ValueError("Daily values must be finite and nonnegative")
        if index and day - rows[index - 1][0] != timedelta(days=1):
            raise ValueError("Dates must be consecutive and strictly increasing")
    return rows


def features(rows, index, day):
    return [day.weekday(), *(rows[index - lag][1] for lag in LAGS)]


def metrics(actual, predictions):
    return {
        "mae": float(mean_absolute_error(actual, predictions)),
        "rmse": float(root_mean_squared_error(actual, predictions)),
    }


def forest():
    return RandomForestRegressor(
        n_estimators=120, min_samples_leaf=3, random_state=42, n_jobs=1,
    )


def train(rows, series_kind, data_source):
    first = max(LAGS)
    split = len(rows) - 28
    x = [features(rows, i, rows[i][0]) for i in range(first, len(rows))]
    y = [value for _, value in rows[first:]]
    training_count = split - first

    challenger = forest().fit(x[:training_count], y[:training_count])
    validation = y[training_count:]
    scores = {
        "seasonal_naive": metrics(validation, [rows[i - 7][1] for i in range(split, len(rows))]),
        "random_forest": metrics(validation, challenger.predict(x[training_count:])),
    }
    # Keep the simpler seasonal baseline on a tie.
    selected = min(scores, key=lambda name: scores[name]["mae"])
    model = forest().fit(x, y) if selected == "random_forest" else None
    return {
        "version": ARTIFACT_VERSION,
        "sklearn_version": sklearn_version,
        "series_kind": series_kind,
        "data_source": data_source,
        "series_start": rows[0][0].isoformat(),
        "series_end": rows[-1][0].isoformat(),
        "validation_start": rows[split][0].isoformat(),
        "validation_days": len(validation),
        "protocol": "one-day-ahead, observed lag values, chronological holdout",
        "metrics": scores,
        "selected": selected,
        "history": rows[-max(LAGS):],
        "model": model,
    }


def forecast(bundle):
    if bundle["version"] != ARTIFACT_VERSION or bundle["sklearn_version"] != sklearn_version:
        raise ValueError("Retrain the artifact with this runtime and schema version")
    history = bundle["history"]
    day = history[-1][0] + timedelta(days=1)
    selected = bundle["selected"]
    if selected == "random_forest":
        prediction = float(bundle["model"].predict([features(history, len(history), day)])[0])
    elif selected == "seasonal_naive":
        prediction = history[-7][1]
    else:
        raise ValueError("Unknown forecasting model")
    return {
        "date": day.isoformat(),
        "value": prediction,
        "series_kind": bundle["series_kind"],
        "data_source": bundle["data_source"],
        "model": selected,
        "artifact_version": bundle["version"],
        "trained_through": bundle["series_end"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    trainer = actions.add_parser("train")
    trainer.add_argument("input", type=Path)
    trainer.add_argument("artifact", type=Path)
    trainer.add_argument("--kind", choices=["sales", "demand", "consumption"], required=True)
    trainer.add_argument("--source", choices=["synthetic", "observed"], required=True)
    predictor = actions.add_parser("predict", help="Load a locally generated trusted artifact")
    predictor.add_argument("artifact", type=Path)
    args = parser.parse_args()
    try:
        if args.action == "train":
            bundle = train(read_series(args.input), args.kind, args.source)
            # Exclusive creation preserves previous versions.
            with args.artifact.open("xb") as output:
                joblib.dump(bundle, output)
            report = {key: value for key, value in bundle.items() if key not in {"model", "history"}}
        else:
            report = forecast(joblib.load(args.artifact))
    except (OSError, ValueError, KeyError) as error:
        parser.exit(2, f"Forecasting failed: {error}\n")
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
