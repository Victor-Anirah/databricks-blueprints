# Databricks Blueprints

Five end-to-end lakehouse builds on real public data, built on **Databricks Free Edition Serverless** with Unity Catalog Metric Views, Power BI DAX parity, and live AI/BI Genie Spaces. Each sprint exposes a real analytical failure mode, lands raw public API data through a Bronze -> Silver -> Gold medallion architecture, and ships a public interactive web app.

Public data only. Every number is reproducible from source.

| Sprint | Failure Mode & Verified Finding | Stack & Public Data | Live App |
| :--- | :--- | :--- | :--- |
| [01: U.S. Grid Control Twin](us-grid-control-twin/) | Live 3D control twin + AI data-center load simulator across 6 U.S. balancing authorities (`96` real EIA-930 hours, `103.5 GW` PJM peak). | Databricks Apps, Unity Catalog Metric Views, EIA Open Data API v2 | [Grid Control Twin](https://victor-anirah.github.io/databricks-blueprints/) |
| [02: SEC XBRL Semantic Layer](sec-xbrl-semantic-layer/) | Querying `us-gaap:Revenues` alone silently drops **59.7% of U.S. public filers** (`2,528 / 4,236`, including Amazon, Apple, Microsoft, Meta) + full 2,528-filer CSV download. | Unity Catalog Metric View (`mv_sec_financial_metrics`), AI/BI Genie, SEC EDGAR XBRL Frames API (`CY2026Q1`) | [SEC XBRL Explorer](https://victor-anirah.github.io/databricks-blueprints/sec-xbrl/) |
| [03: Market Settlement](sprint-03-market-settlement/) | **63.8% zero-volume ghost contracts** (`1,000 / 1,567`) overstate naive wrong-at-close SQL by **54%** (`13.59%` naive vs. `8.82%` governed). Automated weekly Kalshi refresh. | Auto Loader (`cloudFiles` + `availableNow=True`), 15m Watermark, Liquid Clustering, 4 Delta `CHECK` Constraints, UC Metric View + Genie | [Market Settlement](https://victor-anirah.github.io/databricks-blueprints/market-settlement/) |
| [04: CMS Medicare Provider Pricing](sprint-04-cms-pricing/) | **One Metric, Three Surfaces:** Naive `AVG(charge)` overstates Medicare billed charges by **+189.7%** (`$495.15` vs. `$170.89` governed across `1.05M` services, `50` states). Exact penny parity across Genie, Power BI DAX, and Web App. | Auto Loader, Delta `CHECK` Constraints, UC Metric View (`mv_cms_provider_pricing`), Power BI DAX Parity, CMS `data.cms.gov` API | [CMS Pricing](https://victor-anirah.github.io/databricks-blueprints/cms-pricing/) |
| [05: Federal Reserve & U.S. Treasury](sprint-05-macro-treasury/) | Naive exact-date `INNER JOIN` erases **96.6% of trading days** (`483 / 500` dropped) across daily NY Fed EFFR (`4.14%`) / SOFR (`4.19%`) / Debt (`$40.834T`) vs. monthly Treasury rates (`3.451%`). Solved via Point-in-Time ASOF Join. | Point-in-Time ASOF Join, Zero Look-Ahead `CHECK` Constraint, UC Metric View (`mv_macro_yield_curve`), NY Fed Markets + U.S. Treasury Fiscal Data APIs | [Macro Treasury](https://victor-anirah.github.io/databricks-blueprints/macro-treasury/) |

## Setup

1. Sprint 2 (SEC EDGAR), Sprint 3 (Kalshi), Sprint 4 (CMS Medicare), and Sprint 5 (NY Fed + U.S. Treasury) require **zero API keys**.
2. For Sprint 1 (EIA), copy `.env.example` to `.env` and add a free key from [eia.gov/opendata](https://www.eia.gov/opendata/register.php).
3. Each sprint folder contains its Databricks notebooks/SQL, `FINDINGS.md`, ingestion script, and frontend app.
