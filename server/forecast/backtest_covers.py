"""Evaluate the served covers forecast against last week's observed covers."""

import argparse
from collections import Counter
from datetime import date
import hashlib
import io
import json
import calendar
from math import ceil, isfinite
from pathlib import Path
from statistics import mean

from forecast import ARTIFACT_VERSION, LAGS, MIN_DAYS, forecast, metrics, parse_series, sklearn_version, train


def evaluate(rows, days):
    if not 1 <= days <= 90 or len(rows) < MIN_DAYS + days:
        raise ValueError(f"Choose 1 to 90 evaluation days with {MIN_DAYS} prior days")

    observed, predictions, seasonal, weekday_average, selected_models = [], [], [], [], []
    selections = Counter()
    for target in range(len(rows) - days, len(rows)):
        history = rows[target - MIN_DAYS:target]
        report = forecast(train(history, "demand", "observed"))
        observed.append(rows[target][1])
        predictions.append(report["value"])
        seasonal.append(history[-7][1])
        weekday_average.append(mean(history[-lag][1] for lag in (7, 14, 21, 28)))
        selected_models.append(report["model"])
        selections[report["model"]] += 1

    served = metrics(observed, predictions)
    baseline = metrics(observed, seasonal)
    errors = [predicted - actual for predicted, actual in zip(predictions, observed, strict=True)]
    baseline_errors = [predicted - actual for predicted, actual in zip(seasonal, observed, strict=True)]
    absolute_error_tail = {}
    for name, signed in (("served", errors), ("seasonal_naive", baseline_errors)):
        ordered = sorted(abs(error) for error in signed)
        absolute_error_tail[name] = {
            "sample_count": len(ordered),
            "p90": ordered[ceil(0.9 * len(ordered)) - 1],
            "maximum": ordered[-1],
        }
    by_selection = {}
    for model, count in selections.items():
        selected_days = [index for index, selection in enumerate(selected_models) if selection == model]
        by_selection[model] = {
            "days": count,
            "served_mae": mean(abs(errors[index]) for index in selected_days),
            "seasonal_naive_mae": mean(abs(baseline_errors[index]) for index in selected_days),
        }
    comparisons = Counter(
        "better" if abs(error) < abs(reference) else "worse" if abs(error) > abs(reference) else "tied"
        for error, reference in zip(errors, baseline_errors, strict=True)
    )
    by_weekday = []
    weekdays = [day.weekday() for day, _ in rows[-days:]]
    for weekday, label in enumerate(calendar.day_name):
        indices = [index for index, value in enumerate(weekdays) if value == weekday]
        by_weekday.append({
            "weekday": weekday + 1,
            "label": label,
            "days": len(indices),
            "served_mae": mean(abs(errors[index]) for index in indices) if indices else None,
            "seasonal_naive_mae": mean(abs(baseline_errors[index]) for index in indices) if indices else None,
        })
    return {
        "evaluation_start": rows[-days][0].isoformat(),
        "evaluation_end": rows[-1][0].isoformat(),
        "days": days,
        "history_days_per_forecast": MIN_DAYS,
        "selections": dict(selections),
        "served": served,
        "seasonal_naive": baseline,
        "four_weekday_average": metrics(observed, weekday_average),
        "by_selection": by_selection,
        "mae_change_vs_seasonal": served["mae"] - baseline["mae"],
        "paired_days": {key: comparisons[key] for key in ("better", "tied", "worse")},
        "mean_signed_error": {"served": mean(errors), "seasonal_naive": mean(baseline_errors)},
        "absolute_error_tail": absolute_error_tail,
        "by_weekday": by_weekday,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--days", type=int, default=14)
    parser.add_argument("--through", type=date.fromisoformat, help="End the holdout on this verified observation date")
    parser.add_argument("--reference-through", type=date.fromisoformat, help="Compare with an earlier disjoint holdout")
    parser.add_argument("--mae-drift-threshold", type=float, help="Flag an increase in served-model MAE larger than this value")
    parser.add_argument("--source", choices=["observed", "synthetic"], help="Identify the supplied evaluation series")
    args = parser.parse_args()
    try:
        snapshot = args.input.read_bytes()
        source_rows = parse_series(io.StringIO(snapshot.decode("utf-8-sig"), newline=""))
        rows = source_rows
        if args.mae_drift_threshold is not None and (
            args.reference_through is None or not isfinite(args.mae_drift_threshold) or args.mae_drift_threshold < 0
        ):
            raise ValueError("A nonnegative finite drift threshold requires a reference holdout")
        if args.through is not None:
            rows = [row for row in rows if row[0] <= args.through]
            if not rows or rows[-1][0] != args.through:
                raise ValueError("Evaluation end date is outside the observed series")
        report = evaluate(rows, args.days)
        if args.reference_through is not None:
            reference = [row for row in source_rows if row[0] <= args.reference_through]
            if not reference or reference[-1][0] != args.reference_through or args.reference_through >= rows[-args.days][0]:
                raise ValueError("Reference holdout must end on an observed date before the current holdout starts")
            previous = evaluate(reference, args.days)
            served_delta = report["served"]["mae"] - previous["served"]["mae"]
            reference_delta = report["seasonal_naive"]["mae"] - previous["seasonal_naive"]["mae"]
            report["drift_comparison"] = {
                "reference": previous,
                "served_mae_change": served_delta,
                "seasonal_naive_mae_change": reference_delta,
                "threshold": args.mae_drift_threshold,
                "threshold_exceeded": None if args.mae_drift_threshold is None else served_delta > args.mae_drift_threshold,
            }
        report["reproducibility"] = {
            "input_sha256": hashlib.sha256(snapshot).hexdigest(),
            "declared_source": args.source or "unspecified",
            "observations_through": rows[-1][0].isoformat(),
            "observations_used": len(rows),
            "scikit_learn_version": sklearn_version,
            "artifact_version": ARTIFACT_VERSION,
            "lag_days": list(LAGS),
        }
    except (OSError, ValueError) as error:
        parser.exit(2, f"Backtest could not run: {error}\n")
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
