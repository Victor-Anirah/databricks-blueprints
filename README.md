# Databricks Blueprints

End-to-end lakehouse builds on real public data, built on **Databricks Free Edition Serverless** with Unity Catalog Metric Views and live AI/BI Genie Spaces. Each sprint takes a real analytical failure mode, lands the raw public API data, cleans and governs it through a Bronze -> Silver -> Gold medallion architecture, and ships a public interactive web app.

Public data only. Every number is reproducible from source.

| Sprint | Question & Key Finding | Stack & Public Data | Live App |
| :--- | :--- | :--- | :--- |
| [01: U.S. Grid Control Twin](us-grid-control-twin/) | Does the AI data-center energy story show up in real U.S. grid demand? Live 3D control twin + what-if AI campus load simulator across 6 U.S. balancing authorities. | Databricks Apps, Unity Catalog Metric Views, EIA Open Data API v2 (`EIA-930` + `EIA-860M`) | [Grid Control Twin](https://victor-anirah.github.io/databricks-blueprints/) |
| [02: SEC XBRL Semantic Layer](sec-xbrl-semantic-layer/) | How much of the U.S. public market disappears when you query one US-GAAP tag? Naive `us-gaap:Revenues` silently drops **59.7% of U.S. public filers** (`2,528 / 4,236`). | Unity Catalog Metric View (`mv_sec_financial_metrics`), AI/BI Genie, SEC EDGAR XBRL Frames API (`CY2026Q1`) | [SEC XBRL Explorer](https://victor-anirah.github.io/databricks-blueprints/sec-xbrl/) |
| [03: Market Settlement](sprint-03-market-settlement/) | Why do **63.8% zero-volume ghost contracts** (`1,000 / 1,567`) overstate naive wrong-at-close settlement SQL by **54%** (`13.59%` naive vs. `8.82%` governed)? | Auto Loader (`cloudFiles` + `availableNow=True`), 15m Event-Time Watermarking, Liquid Clustering, 4 Delta `CHECK` Constraints, UC Metric View + Genie, CFTC-regulated Kalshi public API | [Market Settlement](https://victor-anirah.github.io/databricks-blueprints/market-settlement/) |

## Setup

1. Copy `.env.example` to `.env` and add a free EIA API key from [eia.gov/opendata](https://www.eia.gov/opendata/register.php) (Sprint 2 SEC EDGAR and Sprint 3 Kalshi require no API key).
2. Each sprint folder contains its own README, Databricks notebooks/SQL, `FINDINGS.md`, and frontend app build instructions.
