"""Forecast observed reservation covers from the private server's CSV stream."""

import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from forecast import forecast, read_series, train


def main():
    with TemporaryDirectory() as directory:
        series = Path(directory) / "covers.csv"
        series.write_text(sys.stdin.read(8192), encoding="utf-8")
        bundle = train(read_series(series), "demand", "observed")
    report = forecast(bundle)
    report["mae"] = bundle["metrics"][bundle["selected"]]["mae"]
    print(json.dumps(report, allow_nan=False))


if __name__ == "__main__":
    main()
