-- Databricks notebook source
-- MAGIC %md
-- MAGIC # Sprint 3: Unity Catalog Metric View for Kalshi Market Settlement
-- MAGIC
-- MAGIC Governed semantic layer over `workspace.market_settlement.gold_market_convergence`.
-- MAGIC Separates **Traded Wrong-at-Close Share %** (`is_traded = true`) from **Naive Unfiltered Wrong-at-Close Share %**
-- MAGIC so Genie and BI consumers cannot accidentally treat zero-volume `$0.00` contracts as traded market prices.

-- COMMAND ----------

CREATE OR REPLACE VIEW workspace.market_settlement.mv_market_convergence
WITH METRICS
LANGUAGE YAML
AS $$
version: 1.1
comment: "Governed Kalshi settled market convergence metrics distinguishing traded contracts from zero-volume ghost rows."
source: workspace.market_settlement.gold_market_convergence

dimensions:
  - name: Market Family
    expr: family
    comment: "Product family prefix from Kalshi ticker (e.g. KXMVECROSSCATEGORY, KXWTIW, KXTRUMPMENTION)."
  - name: Is Traded
    expr: "CASE WHEN is_traded THEN 'Traded (volume > 0)' ELSE 'Untraded (volume = 0)' END"
    comment: "Separates contracts with real trade volume from zero-volume contracts defaulted to $0.00."
  - name: Result
    expr: result
    comment: "Final binary settlement outcome (yes or no)."
  - name: Late Settlement (>15m)
    expr: "CASE WHEN is_late_settlement THEN 'Late (>15m)' ELSE 'On Time (<=15m)' END"
    comment: "Whether settlement_ts arrived more than 15 minutes after close_ts."
  - name: Ticker
    expr: ticker
  - name: Event Ticker
    expr: event_ticker

measures:
  - name: Settled Markets
    expr: COUNT(1)
    comment: "Deduplicated binary settled contracts."
  - name: Traded Markets
    expr: COUNT(1) FILTER (WHERE is_traded = true)
    comment: "Settled contracts with volume_fp > 0."
  - name: Untraded Ghost Markets
    expr: COUNT(1) FILTER (WHERE is_traded = false)
    comment: "Settled contracts with volume_fp = 0 and last_price_dollars = 0.0000."
  - name: Traded Wrong-at-Close Markets
    expr: COUNT(1) FILTER (WHERE traded_closed_wrong_side = true)
    comment: "Traded contracts whose last traded price was on the wrong side of 0.50 relative to final outcome."
  - name: Traded Wrong-at-Close Share %
    expr: "ROUND(100.0 * COUNT(1) FILTER (WHERE traded_closed_wrong_side = true) / NULLIF(COUNT(1) FILTER (WHERE is_traded = true), 0), 2)"
    comment: "Governed wrong-at-close rate computed strictly on traded markets (volume_fp > 0)."
  - name: Naive Unfiltered Wrong-at-Close Share %
    expr: "ROUND(100.0 * COUNT(1) FILTER (WHERE closed_wrong_side = true) / NULLIF(COUNT(1), 0), 2)"
    comment: "Unfiltered wrong-at-close rate including zero-volume $0.00 ghost markets (for reconciliation audit)."
  - name: Avg Traded Convergence Gap
    expr: "ROUND(AVG(convergence_gap) FILTER (WHERE is_traded = true), 4)"
    comment: "Mean absolute gap between last traded price and binary outcome (0 or 1) on traded markets."
  - name: Total Volume
    expr: "ROUND(SUM(volume_fp), 2)"
    comment: "Total contracts traded across selected settled markets."
  - name: Late Settlement Share %
    expr: "ROUND(100.0 * COUNT(1) FILTER (WHERE is_late_settlement = true) / NULLIF(COUNT(1), 0), 2)"
    comment: "Share of settled markets whose settlement_ts exceeded close_ts by more than 15 minutes."
$$;

-- COMMAND ----------

-- Verification query using governed MEASURE() expressions
SELECT
  `Market Family`,
  MEASURE(`Settled Markets`) AS settled_markets,
  MEASURE(`Traded Markets`) AS traded_markets,
  MEASURE(`Untraded Ghost Markets`) AS untraded_ghost_markets,
  MEASURE(`Traded Wrong-at-Close Share %`) AS traded_wrong_pct,
  MEASURE(`Naive Unfiltered Wrong-at-Close Share %`) AS naive_wrong_pct,
  MEASURE(`Avg Traded Convergence Gap`) AS avg_traded_gap,
  MEASURE(`Total Volume`) AS total_volume
FROM workspace.market_settlement.mv_market_convergence
GROUP BY `Market Family`
ORDER BY settled_markets DESC
LIMIT 15;
