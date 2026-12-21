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

## Finding 3: "the market was wrong" means nothing without saying which market

From the corrected 1,600-row, 95-family corpus:

| Family | n | Closed wrong side of 0.50 |
|---|---|---|
| KXTRUMPMENTION | 53 | **54.7%** |
| KXMVECROSSCATEGORY | 400 | 17.8% |
| KXWTIW (WTI oil) | 546 | 6.8% |
| KXEURUSD | 30 | 6.7% |
| KXSPOTIFY (5 families) | ~230 | **0.0%** |

The aggregate is 9.9%, and the aggregate is the least interesting number here. It is
an average across products whose real rates run from zero to over half.

Spotify chart markets essentially never close on the wrong side, because the outcome
is nearly determined by the time trading ends. Trump-mention markets are coin flips
dressed as prices.

This is the semantic layer argument in a different domain. "Percentage of markets that
closed wrong" is a measure that has no single correct value until someone decides what
population it covers, and that decision belongs in a governed definition rather than
in whoever wrote the query.
