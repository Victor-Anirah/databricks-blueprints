# Sprint 5 Findings: Why Naive Date Joins Erase 96.6% of Macro Trading Days

- **Sources (Public Read-Only APIs, Zero Credentials):**
  - **Federal Reserve Bank of New York Markets API:** Daily `EFFR` (Effective Federal Funds Rate) and `SOFR` (`500` business days, `2024-12-26` through `2026-12-23`).
  - **U.S. Treasury Fiscal Data API:** Daily `Debt to the Penny` (`$40.834T` total public debt on `2026-12-23`) + Monthly `Average Interest Rates on U.S. Treasury Securities` (`30` month-end snapshots).

## The Core Failure Mode: Mixed-Frequency Temporal Join Loss

| Metric | Naive Exact `INNER JOIN` | Governed Point-in-Time ASOF Join | Impact |
| :--- | :---: | :---: | :---: |
| **Matched Trading Days** | `17 / 500` | **`500 / 500`** | **96.6% of trading days silently dropped** |
| **Look-Ahead Bias Guard** | None | **`CHECK (asof_treasury_date <= trade_date)`** | **Zero future data leakage** |
| **Latest EFFR / SOFR (`2026-12-23`)** | Missing (not month-end!) | **`4.14%` EFFR / `4.19%` SOFR (`$3.24T` vol)** | Full live policy visibility |
| **Latest Treasury Notes Avg Rate** | Missing | **`3.451%` (`+68.9 bps` EFFR spread)** | Live debt-cost benchmark |
| **Latest U.S. Public Debt** | Missing | **`$40.834T`** | Live daily fiscal anchor |
