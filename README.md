# Databricks Blueprints

Five end-to-end lakehouse builds on real public data, built on **Databricks Free Edition Serverless** with Unity Catalog Metric Views, Power BI DAX parity, and live AI/BI Genie Spaces. Each sprint exposes a real analytical failure mode, lands raw public API data through a Bronze -> Silver -> Gold medallion architecture, and ships a public interactive web app.

Public data only. Every number is reproducible from source.

---

### 01: U.S. Grid Control Twin

Live 3D control twin and AI data-center load simulator across 6 U.S. balancing authorities (96 real EIA-930 hours, 103.5 GW PJM peak).

**Stack:** Databricks Apps, Unity Catalog Metric Views, EIA Open Data API v2
**Live app:** [Grid Control Twin](https://victor-anirah.github.io/databricks-blueprints/) · **Code:** [us-grid-control-twin/](us-grid-control-twin/)

### 02: SEC XBRL Semantic Layer

Querying `us-gaap:Revenues` alone silently drops **59.7% of U.S. public filers** (2,528 of 4,236, including Amazon, Apple, Microsoft, Meta). Ships the full 2,528-filer CSV download.

**Stack:** Unity Catalog Metric View (`mv_sec_financial_metrics`), AI/BI Genie, SEC EDGAR XBRL Frames API (CY2026Q1)
**Live app:** [SEC XBRL Explorer](https://victor-anirah.github.io/databricks-blueprints/sec-xbrl/) · **Code:** [sec-xbrl-semantic-layer/](sec-xbrl-semantic-layer/)

### 03: Market Settlement

**63.8% zero-volume ghost contracts** (1,000 of 1,567) overstate naive wrong-at-close SQL by **54%**: 13.59% naive against 8.82% governed. Automated weekly Kalshi refresh.

**Stack:** Auto Loader (`cloudFiles` + `availableNow=True`), 15m watermark, Liquid Clustering, 4 Delta `CHECK` constraints, UC Metric View and Genie
**Live app:** [Market Settlement](https://victor-anirah.github.io/databricks-blueprints/market-settlement/) · **Code:** [sprint-03-market-settlement/](sprint-03-market-settlement/)

### 04: CMS Medicare Provider Pricing

One metric, three surfaces. Naive `AVG(charge)` overstates Medicare billed charges by **+189.7%**: $495.15 against $170.89 governed, across 1.05M services in 50 states. Exact penny parity across Genie, Power BI DAX, and the web app.

**Stack:** Auto Loader, Delta `CHECK` constraints, UC Metric View (`mv_cms_provider_pricing`), Power BI DAX parity, CMS `data.cms.gov` API
**Live app:** [CMS Pricing](https://victor-anirah.github.io/databricks-blueprints/cms-pricing/) · **Code:** [sprint-04-cms-pricing/](sprint-04-cms-pricing/)

### 05: Federal Reserve and U.S. Treasury

A naive exact-date `INNER JOIN` erases **96.6% of trading days** (483 of 500 dropped) across daily NY Fed EFFR (4.14%), SOFR (4.19%), and public debt ($40.834T) joined to monthly Treasury rates (3.451%). Solved with a Point-in-Time ASOF join.

**Stack:** Point-in-Time ASOF join, zero look-ahead `CHECK` constraint, UC Metric View (`mv_macro_yield_curve`), NY Fed Markets and U.S. Treasury Fiscal Data APIs
**Live app:** [Macro Treasury](https://victor-anirah.github.io/databricks-blueprints/macro-treasury/) · **Code:** [sprint-05-macro-treasury/](sprint-05-macro-treasury/)

---

## Setup

1. Sprint 2 (SEC EDGAR), Sprint 3 (Kalshi), Sprint 4 (CMS Medicare), and Sprint 5 (NY Fed + U.S. Treasury) require **zero API keys**.
2. For Sprint 1 (EIA), copy `.env.example` to `.env` and add a free key from [eia.gov/opendata](https://www.eia.gov/opendata/register.php).
3. Each sprint folder contains its Databricks notebooks/SQL, `FINDINGS.md`, ingestion script, and frontend app.
