-- Unity Catalog Metric View for the U.S. Grid Control Twin
-- Defines one governed semantic layer powering BI dashboards, AI/BI Genie,
-- and the 3D operational control-room Databricks App.

CREATE OR REPLACE VIEW workspace.grid_twin.mv_us_grid_telemetry
WITH METRICS
LANGUAGE YAML
AS $$
version: 1.1
comment: >
  Governed semantic metrics for U.S. Balancing Authority hourly grid operations
  built on live EIA Open Data API v2 telemetry (EIA-930).
source: workspace.grid_twin.gold_grid_hourly_metrics

dimensions:
  - name: Balancing Authority
    expr: region_id
  - name: Region Name
    expr: region_name
  - name: Hour UTC
    expr: period_ts
  - name: Period Key
    expr: period
  - name: Grid Date
    expr: DATE(period_ts)

measures:
  - name: Net Demand GW
    expr: AVG(demand_gw)
  - name: Hourly Ramp GW/hr
    expr: AVG(ramp_gw_hr)
  - name: Renewable Share %
    expr: >
      100.0 * SUM(wind_gw + solar_gw + hydro_gw)
      / NULLIF(SUM(gas_gw + wind_gw + solar_gw + nuclear_gw + coal_gw + hydro_gw), 0)
  - name: Reserve Headroom %
    expr: >
      100.0 * SUM(capacity_gw - demand_gw)
      / NULLIF(SUM(capacity_gw), 0)
  - name: Peak Demand GW
    expr: MAX(demand_gw)
  - name: Net Interchange GW
    expr: AVG(interchange_gw)
$$;

-- Example governed query consumed by BI tools, Genie, and the Databricks App backend
SELECT
  `Balancing Authority`,
  `Region Name`,
  `Period Key`,
  ROUND(MEASURE(`Net Demand GW`), 2)        AS demand_gw,
  ROUND(MEASURE(`Hourly Ramp GW/hr`), 2)    AS ramp_gw_hr,
  ROUND(MEASURE(`Renewable Share %`), 1)    AS renewable_pct,
  ROUND(MEASURE(`Reserve Headroom %`), 1)   AS reserve_headroom_pct,
  ROUND(MEASURE(`Net Interchange GW`), 2)   AS interchange_gw
FROM workspace.grid_twin.mv_us_grid_telemetry
GROUP BY
  `Balancing Authority`,
  `Region Name`,
  `Period Key`
ORDER BY
  `Period Key` ASC,
  `Balancing Authority` ASC;
