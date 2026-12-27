-- Sprint 4: Unity Catalog Metric View (One Metric, Three Surfaces)
-- Enforces volume-weighted ratio-of-sums so Databricks Genie, Power BI, and Web Apps
-- return the exact same penny ($170.89 billed / $39.16 paid / 4.36x markup).

CREATE OR REPLACE VIEW workspace.cms_pricing.mv_cms_provider_pricing
WITH METRICS
LANGUAGE YAML
AS $$
version: 1.1
comment: >
  Governed Medicare physician and practitioner pricing metrics from CMS data.cms.gov.
  Eliminates the +189.7% unweighted AVG-of-AVG distortion by aggregating additive
  dollar numerators divided by total service volume.
source: workspace.cms_pricing.gold_cms_provider_pricing

dimensions:
  - name: State
    expr: state
  - name: Specialty
    expr: specialty
  - name: Place of Service
    expr: place_of_service
  - name: HCPCS Code
    expr: hcpcs_code
  - name: Provider Name
    expr: provider_name

measures:
  - name: Total Services
    expr: SUM(total_services)
  - name: Total Billed ($M)
    expr: SUM(total_billed_usd) / 1e6
  - name: Total Medicare Paid ($M)
    expr: SUM(total_medicare_paid_usd) / 1e6
  - name: Governed Avg Billed ($)
    expr: SUM(total_billed_usd) / NULLIF(SUM(total_services), 0)
  - name: Naive Unweighted Avg Billed ($)
    expr: AVG(avg_submitted_charge)
  - name: Governed Avg Medicare Paid ($)
    expr: SUM(total_medicare_paid_usd) / NULLIF(SUM(total_services), 0)
  - name: Naive Unweighted Avg Paid ($)
    expr: AVG(avg_medicare_paid)
  - name: Governed Charge-to-Payment Ratio (x)
    expr: SUM(total_billed_usd) / NULLIF(SUM(total_medicare_paid_usd), 0)
$$;
