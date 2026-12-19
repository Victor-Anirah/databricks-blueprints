# SEC XBRL Semantic Layer (Databricks Free Edition + Unity Catalog)

Real-world proof of why governed semantic layers exist across Financial Services.

Thousands of public U.S. companies file Revenue, Capital Expenditure, and Cash with the SEC every quarter, and they do not use one US-GAAP XBRL tag to do it. Querying a single tag misses trillions of dollars. Summing across multiple tags without a governed resolution rule double-counts trillions more.

## Verified Findings (`CY2026Q1` / `CY2026Q1I`, 22 SEC EDGAR XBRL Frame Files)

| Concept | Active US-GAAP Tags | Unique Filers | Naive Single Tag | Governed Metric View | Missed by Naive | Unreconciled Multi-Tag Over-Count |
|---|---:|---:|---:|---:|---:|---:|
| **Revenue** (`CY2026Q1`) | 7 | 4,236 | $3,289.0B (`Revenues`) | **$5,881.9B** | -$2,592.9B (**44.1%**, 2,528 filers) | +$1,709.0B (+29.1%, 1,228 overlap filers) |
| **Capital Expenditure** (`CY2026Q1`) | 8 | 3,032 | $261.3B (`PaymentsToAcquirePropertyPlantAndEquipment`) | **$376.8B** | -$115.5B (**30.7%**, 590 filers) | +$11.0B (+2.9%, 184 overlap filers) |
| **Cash & Equivalents** (`CY2026Q1I`) | 7 | 5,563 | $2,750.1B (`CashAndCashEquivalentsAtCarryingValue`) | **$4,361.2B** | -$1,611.1B (**36.9%**, 1,214 filers) | +$4,959.4B (**+113.7%**, 5,132 overlap filers) |

*Accounting notes: (1) `CapitalExpendituresIncurredButNotYetPaid` is deliberately excluded from Cash CapEx because it is a non-cash supplemental accrual disclosure, not a cash investing outflow. (2) `CY2026Q1` is used so Cash Flow statements (which are reported cumulative YTD in Q2/Q3 10-Qs) align with standalone quarterly Revenue and quarter-end Cash. (3) Several multi-tag overlaps (such as `CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents` vs `CashAndCashEquivalentsAtCarryingValue`) are nested by design across cash-flow and balance-sheet schedules; the unreconciled multi-tag column demonstrates the exact failure mode of naive `WHERE tag IN (...)` aggregation without semantic priority rules. (4) Dollar totals can shift slightly (~0.05%) across fetches due to ongoing SEC restatements; filer counts and missed-filer shares are the stable primary metrics.*

## Architecture

1. **Fetch (`scripts/fetch_sec_frames.py`):** Pulls official SEC EDGAR XBRL Frames JSON (`data.sec.gov/api/xbrl/frames/us-gaap/...`), lands UTC-stamped raw files locally, and generates `app/public/data/sec_xbrl_data.json`.
   - **Privacy rule:** No contact address is hardcoded anywhere in this repository. Set `SEC_CONTACT=you@example.com` in your local `.env` before running the fetch script (SEC EDGAR requires a contact User-Agent).
2. **Medallion Pipeline (`databricks/01_bronze_silver_gold_sec.py`):** Runs on Databricks Free Edition against `/Volumes/workspace/sec_xbrl/landing/`.
   - **Bronze:** Raw exploded SEC XBRL facts with `_source_file` lineage preserved.
   - **Silver:** Deduplicated on newest `_source_file DESC` per `(concept_id, frame_period, tag, cik)` so SEC restatements resolve deterministically.
   - **Gold:** Reconciles one row per `(concept_id, frame_period, cik)` using an explicit, auditable `dim_concept_tag_map` priority table.
3. **Unity Catalog Metric View (`databricks/02_uc_metric_view.sql`):** Defines `workspace.sec_xbrl.mv_sec_financial_metrics` once so BI dashboards, Genie, and the web explorer all read the exact same reconciled measures.
4. **Editorial Reconciliation Explorer (`app/`):** Warm editorial React + Vite app with an interactive **Unity Catalog Metric View ON/OFF** toggle, tag fragmentation breakdown, and public filer tag auditor.

## Run Locally

```bash
# 1. Set your SEC EDGAR contact in builds/databricks-blueprints/.env
#    SEC_CONTACT=you@example.com
python sec-xbrl-semantic-layer/scripts/fetch_sec_frames.py

# 2. Launch the Reconciliation Explorer
cd sec-xbrl-semantic-layer/app
npm install
npm run dev
```
