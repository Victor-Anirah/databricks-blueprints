# U.S. Grid Control Twin (Databricks Apps + Unity Catalog Metric Views)

**Live demo: https://victor-anirah.github.io/databricks-blueprints/**

An interactive 3D U.S. electric grid operational digital twin powered by live hourly telemetry from the **U.S. Energy Information Administration (EIA Open Data API v2)** and architected for **Databricks Apps** on top of a governed **Unity Catalog Metric View**.

Instead of splitting operational monitoring and executive BI into separate silos with drifting KPI formulas, a single Unity Catalog Metric View (`workspace.grid_twin.mv_us_grid_telemetry`) defines Net Demand GW, Hourly Ramp GW/hr, Renewable Share %, and Reserve Headroom % once and feeds dashboards, AI/BI Genie rooms, and this 3D control-room screen.

## Live EIA Telemetry Snapshot

- **Source:** U.S. Energy Information Administration (EIA Open Data API v2, EIA-930)
- **Window:** `2026-12-04T05 to 2026-12-08T04 UTC` (96 aligned hourly periods)
- **Balancing Authorities Covered:**

| Region ID | Balancing Authority | Capacity (GW) | Peak Demand (GW) | Max Hourly Ramp (GW/hr) | Avg Renewable Share (%) |
| :--- | :--- | ---: | ---: | ---: | ---: |
| `ERCO` | ERCOT Texas | 92.0 | 58.0 | 3.52 | 37.9% |
| `PJM` | PJM East | 165.0 | 104.7 | 6.60 | 9.3% |
| `CISO` | CAISO California | 56.0 | 30.1 | 3.93 | 45.3% |
| `MISO` | MISO Midcontinent | 132.0 | 81.9 | 5.71 | 22.0% |
| `SWPP` | SPP Plains | 62.0 | 37.2 | 2.34 | 39.6% |
| `NYIS` | NYISO New York | 38.0 | 19.1 | 1.42 | 31.8% |

Every figure above is generated from `app/public/data/grid_data.json`, the same file
the application reads, so the README cannot drift away from what the app shows.

## Architecture

1. **Ingestion (`scripts/fetch_eia_grid.py`)**: Pulls live hourly EIA-930 demand (`type=D`), total interchange (`type=TI`), and fuel-type generation (`NG`, `WND`, `SUN`, `NUC`, `COL`, `WAT`) across all 6 Balancing Authorities and emits an aligned hourly snapshot at `app/public/data/grid_data.json`.
2. **Medallion Lakehouse (`databricks/01_bronze_silver_gold_eia.py`)**: PySpark notebook building `bronze_eia_region_data`, `bronze_eia_fuel_type_data`, deduplicated `silver_eia_region_hourly` and `silver_eia_fuel_hourly`, and Z-ordered `gold_grid_hourly_metrics` in `workspace.grid_twin`.
3. **Governed Semantic Layer (`databricks/02_uc_metric_view.sql`)**: Unity Catalog Metric View (`workspace.grid_twin.mv_us_grid_telemetry`) defining `Net Demand GW`, `Hourly Ramp GW/hr`, `Renewable Share %`, `Reserve Headroom %`, `Peak Demand GW`, and `Net Interchange GW` in YAML metric syntax.
4. **Databricks App Backend (`backend/main.py` + `app.yaml`)**: FastAPI service that queries Databricks SQL when `DATABRICKS_SERVER_HOSTNAME`, `DATABRICKS_HTTP_PATH`, and `DATABRICKS_TOKEN` are present, or falls back cleanly to `app/public/data/grid_data.json` for local development and demos.
5. **3D Control-Room Frontend (`app/`)**: React 18, Vite, TailwindCSS, and React Three Fiber (`@react-three/fiber` / `@react-three/drei`) providing:
   - **Operations 3D** view: a daylight architectural model of the Lower 48 with one demand
     column per Balancing Authority (height is load against capacity), reserve-stress colour,
     and transmission corridors whose flow pulse tracks net interchange. Geography is kept
     deliberately: ERCOT and CAISO diverge because they are different places.
   - **Analytics 3D** view with per-region side-by-side fuel-mix columns (Gas, Wind, Solar, Nuclear).
   - **Test a Decision** What-If AI Data Center Load simulator (`0.0` to `+8.0 GW`) showing real-time demand, reserve margin, and ramp stress impact.
   - **Semantic SQL** inspector showing the exact Unity Catalog Metric View definition.

## Project Structure

```text
us-grid-control-twin/
|-- app.yaml                                # Databricks Apps manifest
|-- README.md
|-- scripts/
|   `-- fetch_eia_grid.py                   # Live EIA API v2 fetcher -> grid_data.json
|-- databricks/
|   |-- 01_bronze_silver_gold_eia.py        # PySpark medallion ETL notebook
|   `-- 02_uc_metric_view.sql               # Unity Catalog Metric View DDL + sample query
|-- backend/
|   `-- main.py                             # FastAPI backend (Databricks SQL + local fallback)
`-- app/
    |-- public/data/grid_data.json          # Live 96-hour EIA telemetry snapshot
    `-- src/                                # React + Three.js 3D control-room UI
```

## Quickstart

### 1. Refresh Live EIA Telemetry

Set `EIA_API_KEY` in your environment or `.env` file, then run:

```bash
python scripts/fetch_eia_grid.py --hours 96
```

### 2. Run the 3D Control-Room Frontend Locally

```bash
cd app
npm install
npm run dev
```

### 3. Deploy to Databricks Apps

1. Run `databricks/01_bronze_silver_gold_eia.py` in your Databricks workspace to build `workspace.grid_twin.gold_grid_hourly_metrics`.
2. Execute `databricks/02_uc_metric_view.sql` in a Databricks SQL Editor or Warehouse to publish `workspace.grid_twin.mv_us_grid_telemetry`.
3. Build the static frontend bundle (`cd app && npm run build`) and deploy the folder with `app.yaml` via Databricks Apps (`databricks apps deploy`), attaching a SQL Warehouse resource named `sql-warehouse`.
