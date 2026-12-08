#!/usr/bin/env python3
"""
Real U.S. power plant locations, from EIA Form 860M.

Why this exists: the national view shows hourly demand per balancing authority, which
is the level that demand is actually measured at. To let someone zoom into their own
city we need real things with real coordinates, not invented city-level demand. EIA-860M
publishes every operating generator in the country with latitude, longitude, nameplate
capacity, technology, county and the balancing authority it sits in. That is a genuine
join onto the national model: the same six operators, now as the physical plant behind
the curve.

Nothing here is modelled or estimated. If a generator has no coordinates it is dropped
rather than placed somewhere plausible.

Output: app/public/data/plants.json

Usage:
    python scripts/fetch_eia_plants.py            # newest published month
    python scripts/fetch_eia_plants.py --month october --year 2026
"""

import argparse
import json
import re
import sys
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path

try:
    import openpyxl
except ImportError:
    sys.exit("openpyxl is required:  pip install openpyxl")

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "app" / "public" / "data" / "plants.json"
INDEX = "https://www.eia.gov/electricity/data/eia860m/"
BASE = "https://www.eia.gov"

# The six balancing authorities the national view tracks.
BALANCING_AUTHORITIES = {"ERCO", "PJM", "CISO", "MISO", "SWPP", "NYIS"}

# EIA serves the spreadsheet only to clients that look like browsers; a bare urllib
# request is answered with the HTML landing page instead, which fails as a silent
# 56 KB "xlsx". A generic client string, with no personal detail in it.
HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}

# Collapse EIA's long technology names into the handful of categories the UI colours by.
TECH_GROUPS = [
    ("nuclear", ("nuclear",)),
    ("coal", ("coal",)),
    ("gas", ("natural gas", "combined cycle", "combustion turbine", "gas turbine")),
    ("oil", ("petroleum", "diesel")),
    ("wind", ("wind",)),
    ("solar", ("solar", "photovoltaic")),
    ("hydro", ("hydro", "hydroelectric")),
    ("storage", ("battery", "storage", "flywheel")),
    ("geothermal", ("geothermal",)),
    ("biomass", ("biomass", "wood", "landfill", "digester", "municipal")),
]


def group_tech(name: str) -> str:
    low = (name or "").lower()
    for group, needles in TECH_GROUPS:
        if any(n in low for n in needles):
            return group
    return "other"


def get(url: str, timeout: int = 240) -> bytes:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def newest_workbook() -> tuple[str, bytes]:
    """Find the most recent month that actually downloads as a spreadsheet.

    The index lists next month's file before it exists; requesting it returns the HTML
    landing page with a 200, so "did the download succeed" is not a usable check. Verify
    the magic bytes instead and fall back a month at a time.
    """
    html = get(INDEX, timeout=90).decode("utf-8", "replace")
    links = re.findall(r'href="([^"]*generator\d{4}\.xlsx)"', html)
    seen, ordered = set(), []
    for href in links:
        if href not in seen:
            seen.add(href)
            ordered.append(href)
    for href in ordered:
        url = BASE + href if href.startswith("/") else href
        try:
            blob = get(url)
        except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError) as err:
            print(f"[skip] {href}: {type(err).__name__}")
            continue
        if blob[:2] != b"PK":  # a real xlsx is a zip
            print(f"[skip] {href}: not yet published (served HTML)")
            continue
        print(f"[ok] {href} ({len(blob) / 1_048_576:.1f} MB)")
        return href, blob
    raise SystemExit("No published EIA-860M workbook found.")


def build(blob: bytes) -> list[dict]:
    tmp = ROOT / ".eia860m.tmp.xlsx"
    tmp.write_bytes(blob)
    wb = None
    try:
        wb = openpyxl.load_workbook(tmp, read_only=True)
        ws = wb["Operating"]
        header_row = None
        for row in ws.iter_rows(min_row=1, max_row=6, values_only=True):
            if row and "Plant ID" in [str(c) for c in row if c is not None]:
                header_row = [str(c) if c is not None else "" for c in row]
                break
        if not header_row:
            raise SystemExit("Could not locate the header row in the Operating sheet.")
        col = {name: i for i, name in enumerate(header_row)}

        def cell(row, name):
            i = col.get(name)
            return row[i] if i is not None and i < len(row) else None

        # One row per generator; roll them up to one point per plant.
        plants: dict = defaultdict(lambda: {"mw": 0.0, "tech": defaultdict(float)})
        dropped_no_coords = 0
        for row in ws.iter_rows(min_row=4, values_only=True):
            pid = cell(row, "Plant ID")
            if pid is None:
                continue
            ba = (cell(row, "Balancing Authority Code") or "").strip()
            if ba not in BALANCING_AUTHORITIES:
                continue
            lat, lon = cell(row, "Latitude"), cell(row, "Longitude")
            if not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)):
                dropped_no_coords += 1
                continue
            mw = cell(row, "Nameplate Capacity (MW)")
            mw = float(mw) if isinstance(mw, (int, float)) else 0.0
            p = plants[pid]
            p.update(
                name=str(cell(row, "Plant Name") or "").strip(),
                state=str(cell(row, "Plant State") or "").strip(),
                county=str(cell(row, "County") or "").strip(),
                ba=ba,
                lat=round(float(lat), 5),
                lon=round(float(lon), 5),
            )
            p["mw"] += mw
            p["tech"][group_tech(str(cell(row, "Technology") or ""))] += mw
    finally:
        # read_only keeps the handle open, and Windows refuses to unlink an open file.
        if wb is not None:
            wb.close()
        tmp.unlink(missing_ok=True)

    out = []
    for pid, p in plants.items():
        if "lat" not in p:
            continue
        out.append(
            {
                "id": pid,
                "name": p["name"],
                "state": p["state"],
                "county": p["county"],
                "ba": p["ba"],
                "lat": p["lat"],
                "lon": p["lon"],
                "mw": round(p["mw"], 1),
                "tech": max(p["tech"].items(), key=lambda kv: kv[1])[0],
            }
        )
    out.sort(key=lambda d: -d["mw"])
    if dropped_no_coords:
        print(f"[note] dropped {dropped_no_coords} generator rows with no coordinates")
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--month")
    ap.add_argument("--year")
    args = ap.parse_args()

    if args.month and args.year:
        href = f"/electricity/data/eia860m/xls/{args.month.lower()}_generator{args.year}.xlsx"
        blob = get(BASE + href)
        if blob[:2] != b"PK":
            raise SystemExit(f"{href} is not published yet.")
        source = href
    else:
        source, blob = newest_workbook()

    plants = build(blob)
    by_ba: dict = defaultdict(int)
    for p in plants:
        by_ba[p["ba"]] += 1

    payload = {
        "source": "U.S. Energy Information Administration, Form EIA-860M (operating generators)",
        "sourceFile": source,
        "note": "Plant locations are as reported to EIA. Generators are rolled up to one point per plant.",
        "plants": plants,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(plants)} plants to {OUT} ({OUT.stat().st_size / 1024:.0f} KB)")
    print("  " + "  ".join(f"{k}:{v}" for k, v in sorted(by_ba.items())))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
