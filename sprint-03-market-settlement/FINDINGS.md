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
