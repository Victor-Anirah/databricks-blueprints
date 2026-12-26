-- Sprint 5: Unity Catalog Metric View for Federal Reserve + U.S. Treasury ASOF Lakehouse
-- Enforces point-in-time alignment (500/500 trading days vs. 17/500 under naive exact-date INNER JOIN).

CREATE OR REPLACE VIEW workspace.macro_treasury.mv_macro_yield_curve
WITH METRICS
LANGUAGE YAML
AS $$
version: 1.1
comment: >
  Governed daily Federal Reserve (NY Fed EFFR/SOFR) and U.S. Treasury Fiscal Data
  (Debt to the Penny + point-in-time ASOF Average Interest Rates).
  Prevents the 96.6% row drop from naive mixed-frequency date joins and enforces zero look-ahead bias.
source: workspace.macro_treasury.gold_macro_treasury_asof

dimensions:
  - name: Trade Date
    expr: trade_date
  - name: Trade Month
    expr: DATE_TRUNC('MONTH', trade_date)
  - name: As-Of Treasury Snapshot Date
    expr: asof_treasury_date
  - name: Exact Date Match
    expr: is_exact_date_match

measures:
  - name: Governed Trading Days
    expr: COUNT(*)
  - name: Naive Exact-Join Days
    expr: SUM(CASE WHEN is_exact_date_match THEN 1 ELSE 0 END)
  - name: Avg EFFR (%)
    expr: AVG(effr_rate)
  - name: Avg SOFR (%)
    expr: AVG(sofr_rate)
  - name: Avg SOFR-EFFR Spread (bps)
    expr: AVG(sofr_effr_spread_bps)
  - name: Avg Treasury Note Rate (%)
    expr: AVG(tnote_avg_rate)
  - name: Avg EFFR Minus Treasury Note (%)
    expr: AVG(effr_minus_tnote_pct)
  - name: Latest Public Debt ($T)
    expr: MAX(public_debt_trillions)
$$;
