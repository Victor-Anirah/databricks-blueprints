-- =============================================================================
-- 03: Incremental load, restatement history, and data quality constraints
-- =============================================================================
--
-- WHY THIS EXISTS
--
-- Notebook 01 ends with `mode("overwrite")`. Every run throws away the previous
-- gold table and rebuilds it. That is fine for a demo and wrong for anything
-- that runs twice, for one specific reason:
--
--   SEC restates filings after publication.
--
-- This is not hypothetical. On 2026-12-20 the same CY2026Q1 Revenues frame was
-- pulled twice, hours apart. The filer count matched exactly, 1,708 both times.
-- The dollar total differed by $1.7B. Nothing in the pipeline was wrong. A filer
-- amended a filing, and `data.sec.gov` served the corrected number.
--
-- With `overwrite`, that correction is silent. Yesterday's number is gone, no
-- record it ever existed, and anyone who screenshotted a dashboard on Tuesday
-- cannot reconcile it on Wednesday. In financial reporting that is the whole
-- ballgame. "Why did last month's number change" is the question, and a pipeline
-- that cannot answer it does not get to be the source of truth.
--
-- So: MERGE on the natural grain, and keep an append-only record of every value
-- that ever changed.
--
-- Run after 01 and 02. Idempotent, safe to re-run.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Liquid clustering on the gold table
-- -----------------------------------------------------------------------------
-- Every query in the Explorer, Genie, and the metric view filters or groups on
-- concept_id and frame_period. Clustering on those two means the engine skips
-- files instead of reading them.
--
-- CLUSTER BY, not PARTITIONED BY, deliberately. Partitioning on concept_id would
-- make exactly 3 directories (Revenues, CapEx, Cash) across ~4,200 rows each,
-- which is both too few partitions to help and the kind of choice that is
-- expensive to undo later. Liquid clustering is changeable with ALTER, so a
-- wrong guess here costs one statement instead of a rewrite.

ALTER TABLE workspace.sec_xbrl.gold_sec_reconciled_filers
  CLUSTER BY (concept_id, frame_period);

OPTIMIZE workspace.sec_xbrl.gold_sec_reconciled_filers;


-- -----------------------------------------------------------------------------
-- 2. Data quality constraints, enforced by the table itself
-- -----------------------------------------------------------------------------
-- These are Delta CHECK constraints rather than DLT expectations, on purpose.
-- DLT is not available on Databricks Free Edition, and a constraint that lives
-- on the table keeps holding when someone writes to it from a notebook, a job,
-- or by hand. An expectation only runs inside the pipeline that declares it.
--
-- Each one encodes something that was actually learned while building this.

-- Reconciled can never be less than naive. Naive is a strict subset of the tags
-- that reconciled sums, so this is arithmetic, not a judgement call. If it ever
-- fails, the tag priority logic in notebook 01 has a bug.
ALTER TABLE workspace.sec_xbrl.gold_sec_reconciled_filers
  ADD CONSTRAINT reconciled_gte_naive
  CHECK (reconciled_usd >= naive_usd);

-- A filer flagged as captured by the naive tag must have a non-zero naive value,
-- and one not captured must have exactly zero. These two drifted apart during
-- development when the left join introduced nulls, which is what the coalesce on
-- line 206 of notebook 01 fixes. The constraint stops it coming back.
ALTER TABLE workspace.sec_xbrl.gold_sec_reconciled_filers
  ADD CONSTRAINT naive_flag_matches_value
  CHECK (
    (in_naive_tag = true  AND naive_usd >  0) OR
    (in_naive_tag = false AND naive_usd = 0)
  );

-- CIK is the SEC's own filer identifier. A null one means a row that cannot be
-- traced back to a company, which makes every aggregate above it unauditable.
ALTER TABLE workspace.sec_xbrl.gold_sec_reconciled_filers
  ADD CONSTRAINT cik_present
  CHECK (cik IS NOT NULL);


-- -----------------------------------------------------------------------------
-- 3. The restatement ledger
-- -----------------------------------------------------------------------------
-- Append-only. One row every time a previously seen (concept, period, filer)
-- comes back with a different number. This is the table that answers "why did
-- last month's number change", and it is the reason the MERGE below is worth
-- writing instead of just re-running the overwrite.

CREATE TABLE IF NOT EXISTS workspace.sec_xbrl.gold_sec_restatements (
  concept_id        STRING  COMMENT 'Revenues, CapEx or Cash',
  frame_period      STRING  COMMENT 'e.g. CY2026Q1',
  cik               STRING  COMMENT 'SEC filer identifier',
  entity            STRING,
  previous_usd      DOUBLE  COMMENT 'what we held before this run',
  restated_usd      DOUBLE  COMMENT 'what SEC served this run',
  delta_usd         DOUBLE  COMMENT 'restated minus previous, signed',
  delta_pct         DOUBLE  COMMENT 'percent change against previous',
  observed_at       TIMESTAMP COMMENT 'when this pipeline saw the change'
)
USING DELTA
CLUSTER BY (concept_id, frame_period)
COMMENT 'Append-only history of SEC restatements observed between pipeline runs. Never updated, never deleted.';


-- -----------------------------------------------------------------------------
-- 4. Capture restatements, then MERGE
-- -----------------------------------------------------------------------------
-- Order matters. The ledger is written FIRST, while the old values are still in
-- the gold table. Running the MERGE first would overwrite the evidence and leave
-- nothing to compare against.
--
-- `staging_sec_reconciled_filers` is the fresh pull. Point notebook 01 at that
-- name instead of writing straight to gold, which is a one-word change to the
-- saveAsTable call on line 210.

INSERT INTO workspace.sec_xbrl.gold_sec_restatements
SELECT
  s.concept_id,
  s.frame_period,
  s.cik,
  s.entity,
  g.reconciled_usd                                   AS previous_usd,
  s.reconciled_usd                                   AS restated_usd,
  s.reconciled_usd - g.reconciled_usd                AS delta_usd,
  100.0 * (s.reconciled_usd - g.reconciled_usd)
        / NULLIF(g.reconciled_usd, 0)                AS delta_pct,
  current_timestamp()                                AS observed_at
FROM workspace.sec_xbrl.staging_sec_reconciled_filers s
JOIN workspace.sec_xbrl.gold_sec_reconciled_filers    g
  ON  s.concept_id   = g.concept_id
  AND s.frame_period = g.frame_period
  AND s.cik          = g.cik
-- Floating point on values in the billions: an exact <> comparison fires on
-- representation noise. One dollar is below any materiality threshold that
-- matters here and well above float error at this magnitude.
WHERE ABS(s.reconciled_usd - g.reconciled_usd) > 1.0;


-- The MERGE itself. Grain is (concept_id, frame_period, cik), which is the same
-- grain notebook 01 builds on with its row_number window, so this cannot
-- silently duplicate.
--
-- No DELETE clause, on purpose. A filer missing from one pull is far more likely
-- to be an SEC API hiccup than a company that stopped existing, and deleting on
-- absence would make the table flicker. Rows age out through frame_period, not
-- through disappearance.

MERGE INTO workspace.sec_xbrl.gold_sec_reconciled_filers AS target
USING workspace.sec_xbrl.staging_sec_reconciled_filers   AS source
  ON  target.concept_id   = source.concept_id
  AND target.frame_period = source.frame_period
  AND target.cik          = source.cik

WHEN MATCHED AND (
       target.reconciled_usd     <> source.reconciled_usd
    OR target.naive_usd          <> source.naive_usd
    OR target.in_naive_tag       <> source.in_naive_tag
    OR target.primary_tag        <> source.primary_tag
    OR target.reported_tag_count <> source.reported_tag_count
  ) THEN UPDATE SET *

WHEN NOT MATCHED THEN INSERT *;


-- -----------------------------------------------------------------------------
-- 5. Verification. Run this after every load.
-- -----------------------------------------------------------------------------
-- A pipeline that cannot tell you it worked has not finished running.

SELECT
  'row count'            AS check_name,
  CAST(COUNT(*) AS STRING) AS value,
  CASE WHEN COUNT(*) > 0 THEN 'PASS' ELSE 'FAIL' END AS verdict
FROM workspace.sec_xbrl.gold_sec_reconciled_filers

UNION ALL
SELECT
  'duplicate grain rows',
  CAST(COUNT(*) AS STRING),
  CASE WHEN COUNT(*) = 0 THEN 'PASS' ELSE 'FAIL, the MERGE key is wrong' END
FROM (
  SELECT concept_id, frame_period, cik
  FROM workspace.sec_xbrl.gold_sec_reconciled_filers
  GROUP BY concept_id, frame_period, cik
  HAVING COUNT(*) > 1
)

UNION ALL
SELECT
  'reconciled < naive',
  CAST(COUNT(*) AS STRING),
  CASE WHEN COUNT(*) = 0 THEN 'PASS' ELSE 'FAIL, tag priority logic broke' END
FROM workspace.sec_xbrl.gold_sec_reconciled_filers
WHERE reconciled_usd < naive_usd

UNION ALL
SELECT
  'restatements this run',
  CAST(COUNT(*) AS STRING),
  'INFO'
FROM workspace.sec_xbrl.gold_sec_restatements
WHERE observed_at > current_timestamp() - INTERVAL 1 HOUR;


-- -----------------------------------------------------------------------------
-- 6. The question this whole file exists to answer
-- -----------------------------------------------------------------------------
-- "Our Q1 revenue number moved. What changed and who moved it."
-- Before this file, the answer was a shrug. Now it is one query.

SELECT
  entity,
  concept_id,
  frame_period,
  ROUND(previous_usd / 1e9, 2) AS previous_bn,
  ROUND(restated_usd / 1e9, 2) AS restated_bn,
  ROUND(delta_usd    / 1e9, 2) AS delta_bn,
  ROUND(delta_pct, 2)          AS delta_pct,
  observed_at
FROM workspace.sec_xbrl.gold_sec_restatements
ORDER BY ABS(delta_usd) DESC
LIMIT 25;
