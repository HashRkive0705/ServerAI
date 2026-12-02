"""Run the rolling-origin demand benchmark for the pinned YAZ release."""

import argparse
import csv
from datetime import date, timedelta
from hashlib import sha256
import io
import json
from pathlib import Path

from backtest_covers import evaluate
from forecast import ARTIFACT_VERSION, LAGS, sklearn_version


REVISION = "fad8f7f319ad1afb96fe7962cd146cb423d178be"
DATE_HASH = "fc857e32e4338817a7c184d157cd884f63866347d2efc02dd96c8cd2877d75d9"
TARGET_HASH = "961f9202379aacb941ccc480a9ca33d56682646518a70a78e6bdf361e306b657"
ITEMS = ("calamari", "fish", "shrimp", "chicken", "koefte", "lamb", "steak")


def verified_rows(path, expected_hash):
    snapshot = path.read_bytes()
    if sha256(snapshot).hexdigest() != expected_hash:
        raise ValueError(f"{path.name} does not match the pinned benchmark input")
    return list(csv.DictReader(io.StringIO(snapshot.decode("utf-8"), newline="")))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dates_csv", type=Path)
    parser.add_argument("targets_csv", type=Path)
    parser.add_argument("--item", choices=ITEMS, required=True)
    parser.add_argument("--days", type=int, default=28)
    args = parser.parse_args()
    try:
        dates = verified_rows(args.dates_csv, DATE_HASH)
        targets = verified_rows(args.targets_csv, TARGET_HASH)
        rows = [
            (date.fromisoformat(features["date"]), int(target[args.item]))
            for features, target in zip(dates, targets, strict=True)
        ]
        if any(value < 0 for _, value in rows) or any(
            current - previous != timedelta(days=1)
            for (previous, _), (current, _) in zip(rows, rows[1:])
        ):
            raise ValueError("Expected consecutive daily observations with nonnegative servings")
        report = evaluate(rows, args.days)
    except (OSError, ValueError, KeyError) as error:
        parser.exit(2, f"YAZ benchmark could not run: {error}\n")
    report["reproducibility"] = {
        "source": "public_restaurant_benchmark",
        "source_doi": "10.17632/xv5kp6mxv7.1",
        "revision": REVISION,
        "date_file_sha256": DATE_HASH,
        "target_file_sha256": TARGET_HASH,
        "item": args.item,
        "source_days": len(rows),
        "scikit_learn_version": sklearn_version,
        "artifact_version": ARTIFACT_VERSION,
        "lag_days": list(LAGS),
    }
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
