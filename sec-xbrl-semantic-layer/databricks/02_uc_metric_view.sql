-- Unity Catalog Metric View for SEC EDGAR XBRL Tag Fragmentation
-- Defines naive single-tag vs governed reconciled financial measures ONCE
-- across AI/BI dashboards, Genie, and the Reconciliation Explorer web app.

CREATE OR REPLACE VIEW workspace.sec_xbrl.mv_sec_financial_metrics
WITH METRICS
LANGUAGE YAML
AS $$
version: 1.1
comment: >
  Governed semantic metrics reconciling fragmented US-GAAP XBRL tags across
  public SEC EDGAR filers (Revenue, Capital Expenditure, Cash and Equivalents).
source: workspace.sec_xbrl.gold_sec_reconciled_filers

dimensions:
  - name: Concept
    expr: concept_id
  - name: Frame Period
    expr: frame_period
  - name: Primary US-GAAP Tag
    expr: primary_tag
  - name: Entity Name
    expr: entity
  - name: CIK
    expr: cik
  - name: Location
    expr: loc
  - name: Captured By Naive Tag
    expr: in_naive_tag

measures:
  - name: Unique Filers
    expr: COUNT(DISTINCT cik)
  - name: Reconciled Total ($B)
    expr: SUM(reconciled_usd) / 1e9
  - name: Naive Single-Tag Total ($B)
    expr: SUM(naive_usd) / 1e9
  - name: Missed Dollars ($B)
    expr: (SUM(reconciled_usd) - SUM(naive_usd)) / 1e9
  - name: Missed Dollar Share %
    expr: >
      100.0 * (SUM(reconciled_usd) - SUM(naive_usd))
      / NULLIF(SUM(reconciled_usd), 0)
  - name: Missed Filer Share %
    expr: >
      100.0 * SUM(CASE WHEN NOT in_naive_tag THEN 1 ELSE 0 END)
      / NULLIF(COUNT(*), 0)
  - name: Multi-Tag Overlap Filers
    expr: SUM(CASE WHEN is_multi_tag THEN 1 ELSE 0 END)
$$;

-- Example governed query consumed by AI/BI, Genie, and the reconciliation explorer
SELECT
  `Concept`,
  `Frame Period`,
  MEASURE(`Unique Filers`) AS unique_filers,
  ROUND(MEASURE(`Naive Single-Tag Total ($B)`), 1) AS naive_bn,
  ROUND(MEASURE(`Reconciled Total ($B)`), 1) AS reconciled_bn,
  ROUND(MEASURE(`Missed Dollars ($B)`), 1) AS missed_bn,
  ROUND(MEASURE(`Missed Dollar Share %`), 1) AS missed_usd_pct,
  ROUND(MEASURE(`Missed Filer Share %`), 1) AS missed_filer_pct
FROM workspace.sec_xbrl.mv_sec_financial_metrics
GROUP BY `Concept`, `Frame Period`
ORDER BY `Concept`;
