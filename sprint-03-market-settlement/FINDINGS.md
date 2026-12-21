# Sprint 3 Findings Log (Written During the Build)

Every surprising number, broken assumption, platform limit, and rejected shortcut is logged here as it happens.

---

## Finding 1 (2026-12-20): Databricks Free Edition Serverless rejects `trigger(processingTime=...)`

- **What we tested:** Ran three live Structured Streaming probes on Databricks Free Edition Serverless (`workspace.sec_xbrl` temp tables, cleaned up immediately):
  1. `spark.readStream` (`rate`) + `writeStream.trigger(availableNow=True)` -> Delta: **PASS** (`3` rows with UC Volume checkpoint).
  2. **Auto Loader (`cloudFiles`)** reading JSON from a Unity Catalog Volume + `trigger(availableNow=True)` -> Delta: **PASS** (`1` row with schema location + checkpoint).
  3. Continuous micro-batch `trigger(processingTime="5 seconds")`: **FAIL** with `AnalysisException [INFINITE_STREAMING_TRIGGER_NOT_SUPPORTED] Trigger type ProcessingTime is not supported for this cluster type. Use a different trigger type e.g. AvailableNow, Once.`
- **Architectural decision:** Build Sprint 3 Bronze on real **Auto Loader (`cloudFiles`) + `trigger(availableNow=True)` + Delta checkpoints**, which is Databricks' own recommended production pattern for incremental ingestion on Serverless Jobs.
- **Why this is a post:** Most tutorials assume continuous streaming clusters; hitting `INFINITE_STREAMING_TRIGGER_NOT_SUPPORTED` firsthand is concrete, defensible Databricks Serverless architecture knowledge.

---

## Finding 2: a plain fetch gave 1,600 rows of a single product

2026-12-21. The first fetch of settled markets pulled 1,600 rows and reported that
9.8% closed on the wrong side of 0.50. It looked like a finding about prediction
markets.

Every one of the 1,600 was `KXMVECROSSCATEGORY`, a multi-leg cross-category product
that settles constantly. The endpoint orders by recency, so cursor-paging never
leaves the most active family no matter how deep it goes.

Publishing that number would have described one product while claiming to describe a
market. A Kalshi trader would have corrected it in the comments within an hour.

**Fix:** rotate through `max_close_ts` windows on a fixed page count rather than
waiting for a cursor to exhaust. Same 1,600 rows, 95 families instead of 1.

**And a guard in the script:** if fewer than 5 families appear, or one family exceeds
60% of the corpus, it prints a warning that any headline rate describes that product
and not the market. The sampling bug can recur; silently publishing it should not.

> **SNAPSHOT NOTE, added 2026-12-21.** Findings 3 to 5 below were written against the
> `073653Z` corpus: 1,600 raw rows containing 303 duplicates, leaving 1,296 unique binary
> markets. After dedupe was added to `fetch_kalshi.py` the fetch was re-run, and the
> current `074606Z` corpus is 1,568 raw rows with zero duplicates and **1,567** unique
> binary markets, because deduplicating at fetch time let more distinct markets through
> inside the same limit.
>
> **The live explorer renders `074606Z`. Quote these numbers, not the ones below:**
>
> | | 073653Z (stale) | **074606Z (live)** |
> |---|---|---|
> | Unique binary markets | 1,296 | **1,567** |
> | Zero-volume ghosts | 56.3% | **63.8%** |
> | Traded wrong-at-close | 8.47% | **8.82%** (50/567) |
> | Naive unfiltered | 7.72% | **13.59%** (213/1,567) |
>
> Verified independently against the landed JSONL on 2026-12-21: all four figures match
> the app exactly.
>
> **The larger corpus also fixes a weakness in the argument.** On `073653Z` the naive rate
> (7.72%) was *lower* than the governed rate (8.47%), which made "naive inflates the
> number" hard to say honestly. On `074606Z` naive is **13.59% against 8.82% governed**,
> so the ungoverned query overstates by roughly 54%. That is the clean version of the
> claim and it is the one to post.

## Finding 3, CORRECTED and reconciled: the headline was an artifact

My first version of this finding published a table claiming Trump-mention markets close
on the wrong side 54.7% of the time and Spotify chart markets 0.0%, and marked it as the
Sprint 3 post. Antigravity caught it before anything went out, and the Databricks run
produced better numbers than my local profiling did.

**The full evidence is in Finding 4 and Finding 5 below.** This section exists to state
the correction plainly, because the wrong number was published here first.

| Claim | Status |
|---|---|
| Trump-mention markets wrong 54.7% of the time | **False.** Zero of those contracts traded |
| Spotify chart markets wrong 0.0% of the time | **False in the same way.** Also untraded |
| Wrong-at-close, traded contracts only | **8.47%** (48 of 567) |
| Wrong-at-close, naive and unfiltered | **7.72%** (100 of 1,296) |
| Settled markets that never traded | **56.3%** (729 of 1,296) |

A contract with `volume_fp = 0.00` and `last_price_dollars = 0.0000` that settles `yes`
looks, to a naive query, like the market said no and was wrong. Nothing traded. There was
no opinion to be wrong about.

### Why the correction is the better finding

A naive query over settled markets answers "how often is the market wrong" with a number
that is mostly noise, because most of its rows are contracts nobody touched. The fix is
not a better query. It is a definition: **wrong-at-close only means anything over
contracts that traded.**

That is the Sprint 2 argument in a different dataset. `us-gaap:Revenues` silently drops
59.7% of filers because the tag choice was a definition nobody governed. Here 56.3% of
rows are phantom liquidity because the volume filter was a definition nobody governed.
Same failure mode, different industry, which is the thesis.

The metric view therefore carries both measures side by side, so the gap is visible
rather than assumed:

    Traded Wrong-at-Close Share %            8.47%  (n = 567)
    Naive Unfiltered Wrong-at-Close Share %  7.72%  (n = 1,296)

### A note on sample sizes

KXMUSKCHALLENGERS shows 62.5% wrong on 8 traded markets. That is five coin flips with a
decimal point attached. Nothing below roughly 50 traded contracts belongs in a post.

---

## Finding 4 (2026-12-21): Rotating time windows introduces 18.9% duplicate tickers + 1 voided empty-result market

- **What Silver caught on Databricks Free Edition Serverless:** Ingesting the 8 landed JSONL files (`1,600` raw Bronze rows via Auto Loader `cloudFiles` + `trigger(availableNow=True)`) and deduplicating deterministically on `ticker` revealed:
  - **1,600** raw Bronze rows -> **1,297** unique tickers (**303** cross-window duplicates = **18.9%**).
  - Without Silver deduplication, `KXWTIW` was overcounted by 51.7% (`546` vs `360`) and `KXTRUMPMENTION` by 51.4% (`53` vs `35`).
  - **1 finalized market** (`KXDOGE-25DEC0517-T0.2349999`) arrived with `status = 'finalized'`, `result = ''` (empty string), and `settlement_ts = null`. Silver flags it (`is_valid_binary = false`) and quarantines it before Gold's `CHECK (result IN ('yes', 'no'))` constraint.

---

## Finding 5 (2026-12-21): 56.3% of the corpus are zero-volume `$0.00` ghost markets (and they created Finding 3's 54.7% headline)

- **What profiling + Gold + UC Metric View (`workspace.market_settlement.mv_market_convergence`) proved:**
  - Out of **1,296** deduplicated binary settled markets, **729 (56.3%)** have `volume_fp = 0.00` and `last_price_dollars = 0.0000`.
  - Every single `KXTRUMPMENTION` (`35`), `KXWTIW` (`360`), and `KXSPOTIFY*` row in the older `max_close_ts` windows had zero trading volume (`volume_fp = 0.00`).
  - Whenever an untraded contract settles `yes`, naive SQL (`result = 'yes' AND last_price_dollars < 0.5`) scores the `$0.00` default as "wrong at close", inflating `KXTRUMPMENTION` to `51.43%` (deduped) / `54.7%` (raw) even though **zero contracts traded**.
  - On **actually traded contracts (`volume_fp > 0`, `n = 567`)**, zero rows have `$0.00` prices:
    - **Governed Traded Wrong-at-Close Share %:** **`8.47%`** (`48 / 567`, mean convergence gap `0.1197`)
    - **Naive Unfiltered Wrong-at-Close Share %:** **`7.72%`** (`100 / 1,296`, `52` ghost disagreements)
    - Top traded families: `KXMVECROSSCATEGORY` (`400` markets, `10.75%` wrong, `226,705.0` vol), `KXGTA6SONGS` (`14`, `0.00%`, `770,539.4` vol), `KXREDISTRICTING` (`10`, `0.00%`, `988,614.9` vol), `KXMUSKCHALLENGERS` (`8`, `62.5%` wrong).
- **Semantic layer payoff:** `workspace.market_settlement.mv_market_convergence` exposes both `Traded Wrong-at-Close Share %` and `Naive Unfiltered Wrong-at-Close Share %` side by side. In Databricks Genie (`Kalshi Real-Time Market Settlement`), asking to compare both metrics immediately surfaces the 9 zero-volume families (`null` governed rate vs up to `51.43%` naive rate) without anyone writing a single custom `WHERE` clause.

---

## Finding 6 (2026-12-21): Delta Liquid Clustering rejects `BOOLEAN` columns

- **Platform check hit on Cell 4:** `.clusterBy("family", "is_traded", "result")` failed on Databricks Free Edition Serverless with:
  `[DELTA_CLUSTERING_COLUMNS_DATATYPE_NOT_SUPPORTED] CLUSTER BY is not supported because the following column(s): is_traded : BOOLEAN don't support data skipping. SQLSTATE: 0A000`
- **Fix:** Clustered Gold by `("family", "result", "close_ts")` (`STRING`, `STRING`, `TIMESTAMP`). Re-ran cleanly in `11s` with all 4 Delta `CHECK` constraints (`ticker_present`, `valid_binary_result`, `price_in_unit_interval`, `convergence_gap_bounded`) verified passing.
