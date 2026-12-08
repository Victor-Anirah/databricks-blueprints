"""FastAPI backend for the U.S. Grid Control Twin Databricks App.

Serves the compiled React/Three.js frontend plus a /api/grid-data endpoint that:
1. Queries the live Databricks Unity Catalog table / Metric View over Databricks SQL
   when DATABRICKS_SERVER_HOSTNAME, DATABRICKS_HTTP_PATH, and DATABRICKS_TOKEN
   are configured.
2. Falls back cleanly to the local EIA snapshot at app/public/data/grid_data.json
   for offline/local preview or when running without a SQL Warehouse attached.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

ROOT_DIR = Path(__file__).resolve().parent.parent
LOCAL_DATA_PATH = ROOT_DIR / "app" / "public" / "data" / "grid_data.json"
DIST_DIR = ROOT_DIR / "app" / "dist"
METRIC_VIEW_SQL_PATH = ROOT_DIR / "databricks" / "02_uc_metric_view.sql"

CORRIDORS = [
    {"from": "ERCO", "to": "SWPP"},
    {"from": "SWPP", "to": "MISO"},
    {"from": "MISO", "to": "PJM"},
    {"from": "PJM", "to": "NYIS"},
    {"from": "CISO", "to": "SWPP"},
    {"from": "MISO", "to": "ERCO"},
]

app = FastAPI(
    title="U.S. Grid Control Twin API",
    version="1.0.0",
    description="Databricks App backend powered by Unity Catalog Metric Views and EIA-930 telemetry.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET"],
    allow_headers=["*"],
)


def query_databricks_sql() -> dict[str, Any] | None:
    """Query live gold metrics from Databricks SQL Warehouse if credentials exist."""
    host = os.environ.get("DATABRICKS_SERVER_HOSTNAME", "").strip()
    http_path = os.environ.get("DATABRICKS_HTTP_PATH", "").strip()
    token = os.environ.get("DATABRICKS_TOKEN", "").strip()
    catalog = os.environ.get("UC_CATALOG", "workspace").strip()
    schema = os.environ.get("UC_SCHEMA", "grid_twin").strip()

    if not (host and http_path and token):
        return None

    try:
        from databricks import sql as dbsql  # type: ignore
    except ImportError:
        return None

    query = f"""
        SELECT
            region_id,
            region_name,
            x_coord,
            z_coord,
            capacity_gw,
            period,
            demand_gw,
            ramp_gw_hr,
            interchange_gw,
            gas_gw,
            wind_gw,
            solar_gw,
            nuclear_gw,
            other_gw,
            renewable_pct
        FROM {catalog}.{schema}.gold_grid_hourly_metrics
        WHERE period_ts >= current_timestamp() - INTERVAL 96 HOURS
        ORDER BY period ASC, region_id ASC
    """

    with dbsql.connect(
        server_hostname=host,
        http_path=http_path,
        access_token=token,
    ) as conn:
        with conn.cursor() as cur:
            cur.execute(query)
            rows = cur.fetchall()

    if not rows:
        return None

    regions_by_id: dict[str, dict[str, Any]] = {}
    periods_set: set[str] = set()

    for row in rows:
        rid = str(row[0])
        period = str(row[5])
        periods_set.add(period)

        if rid not in regions_by_id:
            regions_by_id[rid] = {
                "id": rid,
                "name": str(row[1]),
                "x": float(row[2]),
                "z": float(row[3]),
                "capacityGw": float(row[4]),
                "series": [],
            }

        regions_by_id[rid]["series"].append(
            {
                "period": period,
                "demandGw": round(float(row[6]), 2),
                "rampGwHr": round(float(row[7]), 2),
                "interchangeGw": round(float(row[8]), 2),
                "fuelsGw": {
                    "gas": round(float(row[9]), 2),
                    "wind": round(float(row[10]), 2),
                    "solar": round(float(row[11]), 2),
                    "nuclear": round(float(row[12]), 2),
                    "other": round(float(row[13]), 2),
                },
                "renewablePct": round(float(row[14]), 1),
            }
        )

    periods = sorted(periods_set)
    span = f"{periods[0]} to {periods[-1]} UTC" if periods else ""
    return {
        "source": "Databricks Unity Catalog Metric View (EIA Open Data API v2)",
        "fetchedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "span": span,
        "periods": periods,
        "regions": list(regions_by_id.values()),
        "corridors": CORRIDORS,
    }


def load_local_snapshot() -> dict[str, Any]:
    if not LOCAL_DATA_PATH.exists():
        raise HTTPException(
            status_code=503,
            detail="Local grid_data.json snapshot not found. Run scripts/fetch_eia_grid.py first.",
        )
    return json.loads(LOCAL_DATA_PATH.read_text(encoding="utf-8"))


@app.get("/api/health")
def health() -> dict[str, Any]:
    live_mode = bool(
        os.environ.get("DATABRICKS_SERVER_HOSTNAME")
        and os.environ.get("DATABRICKS_HTTP_PATH")
        and os.environ.get("DATABRICKS_TOKEN")
    )
    return {
        "status": "ok",
        "mode": "databricks_sql" if live_mode else "local_snapshot",
        "snapshotExists": LOCAL_DATA_PATH.exists(),
    }


@app.get("/api/grid-data")
def get_grid_data() -> JSONResponse:
    try:
        live_payload = query_databricks_sql()
        if live_payload is not None:
            return JSONResponse(content=live_payload)
    except Exception:
        # Gracefully fall back to the verified local EIA snapshot if the SQL Warehouse is paused
        pass

    return JSONResponse(content=load_local_snapshot())


@app.get("/api/semantic-sql")
def get_semantic_sql() -> dict[str, str]:
    if not METRIC_VIEW_SQL_PATH.exists():
        raise HTTPException(status_code=404, detail="Metric View SQL file not found.")
    return {
        "viewName": "workspace.grid_twin.mv_us_grid_telemetry",
        "sql": METRIC_VIEW_SQL_PATH.read_text(encoding="utf-8"),
    }


if DIST_DIR.exists():
    assets_dir = DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    data_dir = DIST_DIR / "data"
    if data_dir.exists():
        app.mount("/data", StaticFiles(directory=str(data_dir)), name="data")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str) -> FileResponse:
        candidate = DIST_DIR / full_path
        if full_path and candidate.exists() and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(DIST_DIR / "index.html"))
