# Sprint 3: Real-Time Market Settlement & Convergence (Kalshi + Databricks Auto Loader)

**Thesis:** Systems where data has to be right *now* and being wrong moves money.

Built on **Databricks Free Edition (Serverless)** using real CFTC-regulated Kalshi settled market trade history (read-only market data; strictly market infrastructure, not trading advice or crypto).

## Architecture
- **Landing:** Raw UTC-stamped Kalshi settled market and trade JSON files in `/Volumes/workspace/market_settlement/landing/`
- **Bronze:** Incremental **Auto Loader (`cloudFiles`)** + **Structured Streaming (`trigger(availableNow=True)`)** with Unity Catalog Volume checkpoints and schema evolution
- **Silver:** Per-market interval series with explicit **watermarking** and **late-arrival handling**
- **Gold:** Per-market convergence table (final traded price vs settled outcome, convergence gap, and time-to-convergence) + Delta `CHECK` constraints
- **Semantic Layer:** One **Unity Catalog Metric View** (`workspace.market_settlement.mv_market_convergence`) consumed by Databricks Genie and the interactive Convergence Timeline Explorer

## Folder Structure
- `scripts/`: Read-only Kalshi market & trade fetchers (run against real settled markets; never publish demo sandbox data)
- `databricks/`: Auto Loader Bronze -> Silver (watermarking) -> Gold -> Unity Catalog Metric View SQL
- `app/`: Mobile-first (390px verified) Convergence Timeline Explorer
- `FINDINGS.md`: First-person engineering findings logged during the build
