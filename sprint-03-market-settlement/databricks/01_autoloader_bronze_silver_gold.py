# Databricks notebook source
# MAGIC %md
# MAGIC # Sprint 3: Kalshi Real-Time Market Settlement Pipeline (Auto Loader + Watermarking + Gold)
# MAGIC
# MAGIC **Architecture:** Read-only public Kalshi settled market JSONL files landed in a Unity Catalog Volume,
# MAGIC ingested incrementally via **Databricks Auto Loader (`cloudFiles`)** with `trigger(availableNow=True)`
# MAGIC (the verified Serverless streaming trigger on Databricks Free Edition), deduplicated and watermarked in Silver,
# MAGIC and published to a Liquid-Clustered Gold table with Delta `CHECK` constraints.
# MAGIC
# MAGIC **Key real-data traps caught during profiling:**
# MAGIC 1. Cross-window duplicate tickers from `max_close_ts` rotation (303 duplicates in 1,600 raw rows = 18.9%).
# MAGIC 2. Voided/empty-result finalized markets (`result = ''`, `settlement_ts IS NULL`), quarantined in Silver.
# MAGIC 3. Untraded zero-volume markets (`volume_fp = 0`, `last_price_dollars = 0.0000`) that falsely inflate
# MAGIC    naive "wrong-at-close" rates whenever an untraded contract settles `yes`.

# COMMAND ----------

# Cell 1: Provision Unity Catalog schema and landing Volume
spark.sql("CREATE SCHEMA IF NOT EXISTS workspace.market_settlement")
spark.sql("CREATE VOLUME IF NOT EXISTS workspace.market_settlement.landing")

LANDING_ROOT = "/Volumes/workspace/market_settlement/landing"
SCHEMA_LOC = f"{LANDING_ROOT}/_schema/bronze"
BRONZE_CKPT = f"{LANDING_ROOT}/_checkpoints/bronze"
WM_CKPT = f"{LANDING_ROOT}/_checkpoints/silver_watermarked"

print("Ready. Upload settled_*.jsonl files to:", LANDING_ROOT)

# COMMAND ----------

# Cell 2: Bronze ingestion via Auto Loader (cloudFiles) + trigger(availableNow=True)
from pyspark.sql import functions as F

bronze_stream = (
    spark.readStream.format("cloudFiles")
    .option("cloudFiles.format", "json")
    .option("cloudFiles.schemaLocation", SCHEMA_LOC)
    .option("cloudFiles.inferColumnTypes", "false")
    .option("pathGlobFilter", "settled_*.jsonl")
    .load(LANDING_ROOT)
    .withColumn("_ingested_at", F.current_timestamp())
    .withColumn("_source_file", F.col("_metadata.file_path"))
)

bronze_query = (
    bronze_stream.writeStream
    .option("checkpointLocation", BRONZE_CKPT)
    .option("mergeSchema", "true")
    .trigger(availableNow=True)
    .toTable("workspace.market_settlement.bronze_kalshi_markets")
)
bronze_query.awaitTermination()

bronze_count = spark.table("workspace.market_settlement.bronze_kalshi_markets").count()
print(f"Bronze rows ingested via Auto Loader: {bronze_count:,}")

# COMMAND ----------

# Cell 3: Silver deduplication, late-arrival audit, quarantine flag, and watermarked stream
from pyspark.sql import Window

bronze_df = spark.table("workspace.market_settlement.bronze_kalshi_markets")

typed_df = (
    bronze_df
    .withColumn("close_ts", F.to_timestamp("close_time"))
    .withColumn("settlement_ts_parsed", F.to_timestamp("settlement_ts"))
    .withColumn("updated_ts", F.to_timestamp("updated_time"))
    .withColumn("last_price_dollars", F.col("last_price_dollars").cast("double"))
    .withColumn("yes_bid_dollars", F.col("yes_bid_dollars").cast("double"))
    .withColumn("yes_ask_dollars", F.col("yes_ask_dollars").cast("double"))
    .withColumn("volume_fp", F.coalesce(F.col("volume_fp").cast("double"), F.lit(0.0)))
    .withColumn("open_interest_fp", F.coalesce(F.col("open_interest_fp").cast("double"), F.lit(0.0)))
    .withColumn("family", F.split(F.col("ticker"), "-").getItem(0))
    .withColumn(
        "settlement_lag_sec",
        F.when(
            F.col("settlement_ts_parsed").isNotNull() & F.col("close_ts").isNotNull(),
            F.unix_timestamp("settlement_ts_parsed") - F.unix_timestamp("close_ts"),
        ),
    )
    .withColumn("is_late_settlement", F.coalesce(F.col("settlement_lag_sec") > F.lit(900), F.lit(False)))
    .withColumn("is_traded", F.col("volume_fp") > F.lit(0.0))
    .withColumn(
        "is_valid_binary",
        F.col("result").isin("yes", "no") & F.col("last_price_dollars").isNotNull(),
    )
)

# Deterministic deduplication on ticker (handles overlapping max_close_ts fetch windows)
dedup_win = Window.partitionBy("ticker").orderBy(
    F.col("_fetchedAtUtc").desc_nulls_last(),
    F.col("_source_file").desc_nulls_last(),
)

silver_df = (
    typed_df
    .withColumn("_rn", F.row_number().over(dedup_win))
    .filter(F.col("_rn") == 1)
    .drop("_rn")
    .select(
        "ticker",
        "event_ticker",
        "family",
        "title",
        "market_type",
        "status",
        "result",
        "last_price_dollars",
        "yes_bid_dollars",
        "yes_ask_dollars",
        "volume_fp",
        "open_interest_fp",
        "close_ts",
        F.col("settlement_ts_parsed").alias("settlement_ts"),
        "updated_ts",
        "settlement_lag_sec",
        "is_late_settlement",
        "is_traded",
        "is_valid_binary",
        "_fetchedAtUtc",
        "_source_file",
        "_ingested_at",
    )
)

(
    silver_df.write.format("delta")
    .mode("overwrite")
    .option("overwriteSchema", "true")
    .saveAsTable("workspace.market_settlement.silver_kalshi_settlements")
)

silver_total = spark.table("workspace.market_settlement.silver_kalshi_settlements").count()
quarantined = spark.table("workspace.market_settlement.silver_kalshi_settlements").filter(~F.col("is_valid_binary")).count()
print(f"Silver unique tickers: {silver_total:,} (deduped {bronze_count - silver_total:,} duplicates; quarantined {quarantined:,} non-binary rows)")

# Structured Streaming event-time watermarked hourly settlement rollup (15-minute watermark)
wm_stream = (
    spark.readStream.table("workspace.market_settlement.bronze_kalshi_markets")
    .withColumn("close_ts", F.to_timestamp("close_time"))
    .withColumn("family", F.split(F.col("ticker"), "-").getItem(0))
    .filter(F.col("close_ts").isNotNull())
    .withWatermark("close_ts", "15 minutes")
    .groupBy(F.window("close_ts", "1 hour").alias("close_window"), F.col("family"))
    .agg(F.count("*").alias("raw_event_count"))
    .select(
        F.col("close_window.start").alias("window_start"),
        F.col("close_window.end").alias("window_end"),
        "family",
        "raw_event_count",
    )
)

wm_query = (
    wm_stream.writeStream
    .outputMode("append")
    .option("checkpointLocation", WM_CKPT)
    .trigger(availableNow=True)
    .toTable("workspace.market_settlement.silver_watermarked_hourly_counts")
)
wm_query.awaitTermination()
print("Watermarked hourly stream rows:", spark.table("workspace.market_settlement.silver_watermarked_hourly_counts").count())

# COMMAND ----------

# Cell 4: Gold convergence mart with Liquid Clustering and Delta CHECK constraints
silver = spark.table("workspace.market_settlement.silver_kalshi_settlements")

gold_df = (
    silver
    .filter(F.col("is_valid_binary"))
    .withColumn("outcome_val", F.when(F.col("result") == "yes", F.lit(1.0)).otherwise(F.lit(0.0)))
    .withColumn("convergence_gap", F.abs(F.col("outcome_val") - F.col("last_price_dollars")))
    .withColumn(
        "closed_wrong_side",
        ((F.col("result") == "yes") & (F.col("last_price_dollars") < 0.5))
        | ((F.col("result") == "no") & (F.col("last_price_dollars") > 0.5)),
    )
    .withColumn("traded_closed_wrong_side", F.col("is_traded") & F.col("closed_wrong_side"))
)

spark.sql("DROP TABLE IF EXISTS workspace.market_settlement.gold_market_convergence")

(
    gold_df.write.format("delta")
    .mode("overwrite")
    .clusterBy("family", "is_traded", "result")
    .saveAsTable("workspace.market_settlement.gold_market_convergence")
)

constraints = [
    ("ticker_present", "ticker IS NOT NULL AND length(ticker) > 0"),
    ("valid_binary_result", "result IN ('yes', 'no')"),
    ("price_in_unit_interval", "last_price_dollars >= 0.0 AND last_price_dollars <= 1.0"),
    ("convergence_gap_bounded", "convergence_gap >= 0.0 AND convergence_gap <= 1.0"),
]

for name, expr in constraints:
    spark.sql(f"ALTER TABLE workspace.market_settlement.gold_market_convergence ADD CONSTRAINT {name} CHECK ({expr})")

print("Gold table written with Liquid Clustering + 4 Delta CHECK constraints.")

# COMMAND ----------

# Cell 5: Reconciliation and verification summary
display(spark.sql("""
SELECT
  COUNT(*) AS gold_binary_markets,
  SUM(CASE WHEN is_traded THEN 1 ELSE 0 END) AS traded_markets,
  SUM(CASE WHEN NOT is_traded THEN 1 ELSE 0 END) AS untraded_ghost_markets,
  SUM(CASE WHEN closed_wrong_side THEN 1 ELSE 0 END) AS naive_wrong_at_close,
  ROUND(100.0 * SUM(CASE WHEN closed_wrong_side THEN 1 ELSE 0 END) / COUNT(*), 2) AS naive_wrong_pct,
  SUM(CASE WHEN traded_closed_wrong_side THEN 1 ELSE 0 END) AS traded_wrong_at_close,
  ROUND(
    100.0 * SUM(CASE WHEN traded_closed_wrong_side THEN 1 ELSE 0 END)
    / NULLIF(SUM(CASE WHEN is_traded THEN 1 ELSE 0 END), 0),
    2
  ) AS traded_wrong_pct,
  ROUND(AVG(CASE WHEN is_traded THEN convergence_gap END), 4) AS traded_avg_gap,
  COUNT(DISTINCT family) AS distinct_families
FROM workspace.market_settlement.gold_market_convergence
"""))

display(spark.sql("""
SELECT
  family,
  COUNT(*) AS total_markets,
  SUM(CASE WHEN is_traded THEN 1 ELSE 0 END) AS traded_markets,
  SUM(CASE WHEN closed_wrong_side THEN 1 ELSE 0 END) AS naive_wrong,
  ROUND(100.0 * SUM(CASE WHEN closed_wrong_side THEN 1 ELSE 0 END) / COUNT(*), 1) AS naive_wrong_pct,
  SUM(CASE WHEN traded_closed_wrong_side THEN 1 ELSE 0 END) AS traded_wrong,
  ROUND(
    100.0 * SUM(CASE WHEN traded_closed_wrong_side THEN 1 ELSE 0 END)
    / NULLIF(SUM(CASE WHEN is_traded THEN 1 ELSE 0 END), 0),
    1
  ) AS traded_wrong_pct,
  ROUND(SUM(volume_fp), 1) AS total_volume
FROM workspace.market_settlement.gold_market_convergence
GROUP BY family
ORDER BY total_markets DESC
LIMIT 15
"""))
