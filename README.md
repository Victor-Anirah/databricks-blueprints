# Databricks Blueprints

End-to-end lakehouse builds on real public data, one every two weeks. Each sprint takes a real question, lands the raw data, cleans it through a bronze, silver, and gold medallion, and ends with something a person can actually use.

Built on Databricks Free Edition. Public data only.

| Sprint | Question | Data | Live App |
| :--- | :--- | :--- | :--- |
| [01](us-grid-control-twin/) | Does the AI data-center energy story show up in real U.S. grid demand? | EIA Open Data API (EIA-930 + EIA-860M) | [Grid Control Twin](https://victor-anirah.github.io/databricks-blueprints/) |
| [02](sec-xbrl-semantic-layer/) | How much of the U.S. public market disappears when you query one US-GAAP XBRL tag? | SEC EDGAR XBRL Frames API (`CY2026Q1`) | [SEC XBRL Explorer](https://victor-anirah.github.io/databricks-blueprints/sec-xbrl/) |

## Setup

1. Copy `.env.example` to `.env` and add a free EIA API key from [eia.gov/opendata](https://www.eia.gov/opendata/register.php).
2. Each sprint folder has its own README with the run steps.
