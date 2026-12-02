"""Forecast observed reservation covers from the private server's CSV stream."""

import hashlib
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from forecast import forecast, read_series, train


def main():
    raw = sys.stdin.buffer.read(8193)
    if len(raw) > 8192:
        raise ValueError("Forecast input exceeds the configured size limit")
    with TemporaryDirectory() as directory:
        series = Path(directory) / "covers.csv"
        series.write_bytes(raw)
        bundle = train(read_series(series), "demand", "observed")
    report = forecast(bundle)
    report["input_sha256"] = hashlib.sha256(raw).hexdigest()
    selected = bundle["metrics"][bundle["selected"]]
    report["mae"] = selected["mae"]
    report["evaluation"] = {
        "from": bundle["validation_start"],
        "days": bundle["validation_days"],
        "rmse": selected["rmse"],
        "weekly_baseline_mae": bundle["metrics"]["seasonal_naive"]["mae"],
    }
    print(json.dumps(report, allow_nan=False))


if __name__ == "__main__":
    main()
