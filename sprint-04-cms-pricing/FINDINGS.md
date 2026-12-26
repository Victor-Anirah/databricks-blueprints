# Sprint 4 Findings: Why Naive `AVG()` Overstates CMS Hospital Charges by +189.7%

- **Source:** Official CMS Medicare Physician & Other Practitioners by Provider and Service (`data.cms.gov`, dataset `92396110-2aed-4d63-a6a2-5d6207d46a29`, read-only public API, zero credentials).
- **Sample Size:** `5,000` real provider-service rows covering `460` unique providers across `50` U.S. states and `1,051,537.5` total Medicare services (`$179.70M` total billed vs. `$41.18M` total Medicare paid).

## The Core Failure Mode: Unweighted Average-of-Averages

| Metric | Naive SQL (`AVG(...)`) | Governed UC Metric View (`SUM / SUM`) | Distortion |
| :--- | :---: | :---: | :---: |
| **Average Billed Charge** | `$495.15` | **`$170.89`** | **+189.7% overstated** |
| **Average Medicare Paid** | `$87.96` | **`$39.16`** | **+124.6% overstated** |
| **Chargemaster Markup Ratio** | `5.63x` | **`4.36x`** | **+1.27x overstated** |

## One Metric, Three Surfaces (Parity Proof)
1. **Surface 1 (Databricks AI/BI Genie):** Queries `workspace.cms_pricing.mv_cms_hospital_pricing` -> `$170.89` billed, `$39.16` paid, `4.36x` markup.
2. **Surface 2 (Power BI DirectQuery / DAX):** Evaluates `DIVIDE(SUM(total_billed_usd), SUM(total_services))` (`03_powerbi_dax_parity.dax`) -> `$170.89` billed, `$39.16` paid, `4.36x` markup.
3. **Surface 3 (Public Web App):** Renders the exact same reconciled Gold output at `/cms-pricing/`.
