"""Fetch live hourly U.S. grid demand, interchange, and fuel-type generation
from the U.S. Energy Information Administration (EIA Open Data API v2) for
six major U.S. Balancing Authorities and write app/public/data/grid_data.json.

Usage:
    python scripts/fetch_eia_grid.py
    python scripts/fetch_eia_grid.py --hours 72

Reads EIA_API_KEY from the environment or from the architect-os .env file.
Never prints or logs the API key.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

REGION_DATA_API = "https://api.eia.gov/v2/electricity/rto/region-data/data/"
FUEL_DATA_API = "https://api.eia.gov/v2/electricity/rto/fuel-type-data/data/"

REGIONS = [
    {"id": "ERCO", "name": "ERCOT Texas", "x": -1.4, "z": 2.4, "capacityGw": 92.0},
    {"id": "PJM", "name": "PJM East", "x": 3.2, "z": -0.4, "capacityGw": 165.0},
    {"id": "CISO", "name": "CAISO California", "x": -4.4, "z": 0.5, "capacityGw": 56.0},
    {"id": "MISO", "name": "MISO Midcontinent", "x": 1.0, "z": -0.8, "capacityGw": 132.0},
    {"id": "SWPP", "name": "SPP Plains", "x": -1.2, "z": -0.2, "capacityGw": 62.0},
    {"id": "NYIS", "name": "NYISO New York", "x": 4.4, "z": -1.6, "capacityGw": 38.0},
]

FUEL_CODES = ["NG", "WND", "SUN", "NUC", "COL", "WAT"]

CORRIDORS = [
    {"from": "ERCO", "to": "SWPP"},
    {"from": "SWPP", "to": "MISO"},
    {"from": "MISO", "to": "PJM"},
    {"from": "PJM", "to": "NYIS"},
    {"from": "CISO", "to": "SWPP"},
    {"from": "MISO", "to": "ERCO"},
]

PROJECT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_OUT = PROJECT_DIR / "app" / "public" / "data" / "grid_data.json"
DEFAULT_LANDING = PROJECT_DIR / "databricks" / "landing"

# Raw EIA-930 rows, kept as fetched. The app only needs the aggregated file, but the
# Databricks bronze layer lands these verbatim so the medallion starts from source
# records rather than from something already summarised.
RAW_REGION_ROWS: list[dict] = []
RAW_FUEL_ROWS: list[dict] = []

# The analysis window, decided here and published to the landing zone so the Databricks
# pipeline filters to exactly the same hours. Re-deriving the rule in the notebook would
# mean two copies of one decision, which is precisely how the app reported a 106.2 GW PJM
# peak while the lakehouse reported 111.1 from the same source.
SELECTED_PERIODS: list[str] = []


def load_api_key() -> str:
    """Resolve EIA_API_KEY from environment or ancestor .env files without logging it."""
    key = os.environ.get("EIA_API_KEY", "").strip()
    if key:
        return key

    candidates = [
        PROJECT_DIR.parent.parent.parent / ".env",  # architect-os/.env
        PROJECT_DIR.parent / ".env",                # databricks-blueprints/.env
        PROJECT_DIR / ".env",                       # us-grid-control-twin/.env
    ]
    for env_path in candidates:
        if not env_path.exists():
            continue
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#"):
                continue
            if line.startswith("EIA_API_KEY="):
                val = line.split("=", 1)[1].strip().strip('"').strip("'")
                if val:
                    return val

    sys.exit("EIA_API_KEY not found in environment or .env file.")


def fetch_eia_page(
    endpoint: str,
    api_key: str,
    params: list[tuple[str, str]],
    label: str,
) -> list[dict[str, Any]]:
    """Query EIA API v2 with retry and backoff. Never prints URLs or API keys."""
    full_params = [("api_key", api_key)] + params
    url = endpoint + "?" + urllib.parse.urlencode(full_params)

    for attempt in range(5):
        wait = 3 * (2 ** attempt)
        try:
            req = urllib.request.Request(
                url,
                headers={"User-Agent": "us-grid-control-twin/1.0"},
            )
            with urllib.request.urlopen(req, timeout=60) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
                return payload.get("response", {}).get("data", [])
        except urllib.error.HTTPError as exc:
            if exc.code in (429, 500, 502, 503, 504) and attempt < 4:
                print(f"  [{label}] HTTP {exc.code}, retrying in {wait}s...")
                time.sleep(wait)
                continue
            sys.exit(f"EIA API returned HTTP {exc.code} while fetching {label}.")
        except (urllib.error.URLError, TimeoutError) as exc:
            if attempt < 4:
                print(f"  [{label}] network error ({type(exc).__name__}), retrying in {wait}s...")
                time.sleep(wait)
                continue
            sys.exit(f"Network error fetching {label}: {type(exc).__name__}")

    return []


def parse_float(val: Any) -> float | None:
    if val is None or val == "":
        return None
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


def fetch_region_demand_and_interchange(
    api_key: str, region_id: str, fetch_hours: int
) -> tuple[dict[str, float], dict[str, float]]:
    """Fetch latest hourly demand (D) and total interchange (TI) for one BA."""
    params = [
        ("frequency", "hourly"),
        ("data[0]", "value"),
        ("facets[respondent][]", region_id),
        ("facets[type][]", "D"),
        ("facets[type][]", "TI"),
        ("sort[0][column]", "period"),
        ("sort[0][direction]", "desc"),
        ("offset", "0"),
        ("length", str(fetch_hours * 3)),
    ]
    rows = fetch_eia_page(REGION_DATA_API, api_key, params, f"{region_id} region-data")
    RAW_REGION_ROWS.extend(rows)
    demand: dict[str, float] = {}
    interchange: dict[str, float] = {}

    for row in rows:
        period = row.get("period")
        rtype = row.get("type")
        val = parse_float(row.get("value"))
        if not period or val is None:
            continue
        if rtype == "D" and val > 0:
            demand[period] = val
        elif rtype == "TI":
            interchange[period] = val

    return demand, interchange


def fetch_region_fuels(
    api_key: str, region_id: str, fetch_hours: int
) -> dict[str, dict[str, float]]:
    """Fetch latest hourly generation by fuel type for one BA."""
    params: list[tuple[str, str]] = [
        ("frequency", "hourly"),
        ("data[0]", "value"),
        ("facets[respondent][]", region_id),
        ("sort[0][column]", "period"),
        ("sort[0][direction]", "desc"),
        ("offset", "0"),
        ("length", str(fetch_hours * (len(FUEL_CODES) + 2))),
    ]
    for code in FUEL_CODES:
        params.append(("facets[fueltype][]", code))

    rows = fetch_eia_page(FUEL_DATA_API, api_key, params, f"{region_id} fuel-type-data")
    RAW_FUEL_ROWS.extend(rows)
    fuels_by_period: dict[str, dict[str, float]] = {}

    for row in rows:
        period = row.get("period")
        fuel = row.get("fueltype")
        val = parse_float(row.get("value"))
        if not period or not fuel or val is None:
            continue
        fuels_by_period.setdefault(period, {})[fuel] = val

    return fuels_by_period


def build_dataset(hours: int, fetch_buffer: int) -> dict[str, Any]:
    api_key = load_api_key()
    fetch_hours = hours + fetch_buffer

    demand_map: dict[str, dict[str, float]] = {}
    interchange_map: dict[str, dict[str, float]] = {}
    fuels_map: dict[str, dict[str, dict[str, float]]] = {}

    print(f"Fetching live EIA API v2 hourly telemetry for {len(REGIONS)} Balancing Authorities...")
    for idx, region in enumerate(REGIONS):
        rid = region["id"]
        d_map, ti_map = fetch_region_demand_and_interchange(api_key, rid, fetch_hours)
        time.sleep(0.15)
        f_map = fetch_region_fuels(api_key, rid, fetch_hours)
        if idx < len(REGIONS) - 1:
            time.sleep(0.15)

        demand_map[rid] = d_map
        interchange_map[rid] = ti_map
        fuels_map[rid] = f_map
        print(
            f"  {rid:<4} demand={len(d_map):>3}h  interchange={len(ti_map):>3}h  "
            f"fuels={len(f_map):>3}h"
        )

    # Intersect periods where all 6 regions have non-null demand and at least 1 fuel reading
    common_periods: set[str] | None = None
    for region in REGIONS:
        rid = region["id"]
        valid = set(demand_map[rid].keys()) & set(fuels_map[rid].keys())
        common_periods = valid if common_periods is None else (common_periods & valid)

    sorted_common = sorted(common_periods or [])
    if len(sorted_common) < hours:
        sys.exit(
            f"Only {len(sorted_common)} aligned hours available across all 6 regions "
            f"(requested {hours})."
        )

    # Keep the latest `hours` aligned periods, plus 1 prior period if available for hour-0 ramp
    selected_periods = sorted_common[-hours:]
    SELECTED_PERIODS[:] = selected_periods
    prior_period = sorted_common[-hours - 1] if len(sorted_common) > hours else None

    regions_out: list[dict[str, Any]] = []
    for region in REGIONS:
        rid = region["id"]
        series: list[dict[str, Any]] = []
        prev_demand_gw: float | None = None
        if prior_period and prior_period in demand_map[rid]:
            prev_demand_gw = demand_map[rid][prior_period] / 1000.0

        for period in selected_periods:
            demand_gw = round(demand_map[rid][period] / 1000.0, 2)
            if prev_demand_gw is None:
                ramp_gw_hr = 0.0
            else:
                ramp_gw_hr = round(demand_gw - prev_demand_gw, 2)
            prev_demand_gw = demand_gw

            ti_mw = interchange_map[rid].get(period, 0.0)
            interchange_gw = round(ti_mw / 1000.0, 2)

            f_raw = fuels_map[rid].get(period, {})
            gas_gw = round(max(f_raw.get("NG", 0.0), 0.0) / 1000.0, 2)
            wind_gw = round(max(f_raw.get("WND", 0.0), 0.0) / 1000.0, 2)
            solar_gw = round(max(f_raw.get("SUN", 0.0), 0.0) / 1000.0, 2)
            nuclear_gw = round(max(f_raw.get("NUC", 0.0), 0.0) / 1000.0, 2)
            coal_gw = max(f_raw.get("COL", 0.0), 0.0) / 1000.0
            hydro_gw = max(f_raw.get("WAT", 0.0), 0.0) / 1000.0
            other_gw = round(coal_gw + hydro_gw, 2)

            total_gen_gw = gas_gw + wind_gw + solar_gw + nuclear_gw + other_gw
            renewable_gw = wind_gw + solar_gw + round(hydro_gw, 2)
            if total_gen_gw > 0:
                renewable_pct = round(min(100.0, (renewable_gw / total_gen_gw) * 100.0), 1)
            else:
                renewable_pct = 0.0

            series.append(
                {
                    "period": period,
                    "demandGw": demand_gw,
                    "rampGwHr": ramp_gw_hr,
                    "interchangeGw": interchange_gw,
                    "fuelsGw": {
                        "gas": gas_gw,
                        "wind": wind_gw,
                        "solar": solar_gw,
                        "nuclear": nuclear_gw,
                        "other": other_gw,
                    },
                    "renewablePct": renewable_pct,
                }
            )

        regions_out.append(
            {
                "id": rid,
                "name": region["name"],
                "x": region["x"],
                "z": region["z"],
                "capacityGw": region["capacityGw"],
                "series": series,
            }
        )

    span = f"{selected_periods[0]} to {selected_periods[-1]} UTC"
    return {
        "source": "U.S. Energy Information Administration (EIA Open Data API v2)",
        "fetchedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "span": span,
        "periods": selected_periods,
        "regions": regions_out,
        "corridors": CORRIDORS,
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Fetch live hourly EIA API v2 grid telemetry for 6 U.S. Balancing Authorities."
    )
    parser.add_argument(
        "--hours",
        type=int,
        default=96,
        help="Number of aligned hourly periods to output (minimum 72, default 96).",
    )
    parser.add_argument(
        "--buffer",
        type=int,
        default=48,
        help="Extra hours to request to guarantee clean cross-BA alignment (default 48).",
    )
    parser.add_argument(
        "--out",
        default=str(DEFAULT_OUT),
        help="Output JSON path (default: app/public/data/grid_data.json).",
    )
    parser.add_argument(
        "--landing",
        nargs="?",
        const=str(DEFAULT_LANDING),
        default=None,
        help=(
            "Also write the raw EIA rows as JSONL for the Databricks bronze layer "
            "(default: databricks/landing). Upload these to "
            "/Volumes/workspace/grid_twin/landing before running notebook 01."
        ),
    )
    args = parser.parse_args()

    if args.hours < 72:
        sys.exit("--hours must be at least 72.")

    dataset = build_dataset(hours=args.hours, fetch_buffer=args.buffer)
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(dataset, indent=2), encoding="utf-8")

    if args.landing:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        landing = Path(args.landing)
        landing.mkdir(parents=True, exist_ok=True)
        for name, rows in (
            ("eia_region_data", RAW_REGION_ROWS),
            ("eia_fuel_type_data", RAW_FUEL_ROWS),
        ):
            f = landing / f"{name}_{stamp}.jsonl"
            with f.open("w", encoding="utf-8") as fh:
                for row in rows:
                    fh.write(json.dumps(row, separators=(",", ":")) + chr(10))
            print(f"Landing: {f}  ({len(rows)} raw rows)")

        manifest = landing / "window.json"
        manifest.write_text(
            json.dumps(
                {
                    "generatedAt": datetime.now(timezone.utc).isoformat(),
                    "hours": len(SELECTED_PERIODS),
                    "start": SELECTED_PERIODS[0] if SELECTED_PERIODS else None,
                    "end": SELECTED_PERIODS[-1] if SELECTED_PERIODS else None,
                    "periods": SELECTED_PERIODS,
                    "note": (
                        "The aligned analysis window: hours where all six balancing "
                        "authorities reported both demand and fuel mix. Chosen once here "
                        "and consumed by both the web app and the Databricks pipeline."
                    ),
                },
                separators=(",", ":"),
            ),
            encoding="utf-8",
        )
        print(f"Landing: {manifest}  ({len(SELECTED_PERIODS)} aligned hours)")

    print(f"\nWrote {out_path}")
    print(f"Span: {dataset['span']} ({len(dataset['periods'])} hours)")
    for reg in dataset["regions"]:
        peak = max(pt["demandGw"] for pt in reg["series"])
        avg_ren = sum(pt["renewablePct"] for pt in reg["series"]) / len(reg["series"])
        max_ramp = max(abs(pt["rampGwHr"]) for pt in reg["series"])
        print(
            f"  {reg['id']:<4} ({reg['name']:<17}) "
            f"peak={peak:6.2f} GW  cap={reg['capacityGw']:5.1f} GW  "
            f"max|ramp|={max_ramp:5.2f} GW/hr  avg_ren={avg_ren:4.1f}%"
        )


if __name__ == "__main__":
    main()
