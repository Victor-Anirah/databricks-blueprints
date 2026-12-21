# Databricks notebook source
# MAGIC %md
# MAGIC # Sprint 2: SEC EDGAR XBRL Tag Fragmentation (Bronze -> Silver -> Gold)
# MAGIC
# MAGIC Demonstrates why governed semantic layers exist across every public U.S. filer:
# MAGIC thousands of companies report Revenue, Capital Expenditure, and Cash using dozens
# MAGIC of competing `us-gaap` XBRL tags.
# MAGIC
# MAGIC - **Landing:** Raw UTC-stamped SEC EDGAR XBRL Frames JSON in `/Volumes/workspace/sec_xbrl/landing/`
# MAGIC - **Bronze:** Raw exploded filer facts with `_source_file` lineage preserved
# MAGIC - **Silver:** Deduplicated on newest `_source_file` DESC (so SEC restatements resolve deterministically)
# MAGIC - **Gold:** One reconciled row per `(concept_id, frame_period, cik)` using an explicit, auditable tag priority table

# COMMAND ----------

# MAGIC %sql
# MAGIC CREATE SCHEMA IF NOT EXISTS workspace.sec_xbrl;
# MAGIC CREATE VOLUME IF NOT EXISTS workspace.sec_xbrl.landing;

# COMMAND ----------

from pyspark.sql import functions as F
from pyspark.sql.window import Window
import json

LANDING_VOLUME = "/Volumes/workspace/sec_xbrl/landing"

# Explicit, auditable tag-resolution priority rule (exact mirror of scripts/fetch_sec_frames.py)
CONCEPT_TAG_MAP = [
    # Revenue (duration)
    ("revenue", "RevenueFromContractWithCustomerExcludingAssessedTax", 1, False),
    ("revenue", "RevenueFromContractWithCustomerIncludingAssessedTax", 2, False),
    ("revenue", "Revenues", 3, True),
    ("revenue", "RevenuesNetOfInterestExpense", 4, False),
    ("revenue", "SalesRevenueNet", 5, False),
    ("revenue", "RegulatedAndUnregulatedOperatingRevenue", 6, False),
    ("revenue", "InterestAndDividendIncomeOperating", 7, False),
    ("revenue", "SalesRevenueGoodsNet", 8, False),
    ("revenue", "SalesRevenueServicesNet", 9, False),
    ("revenue", "OperatingLeasesIncomeStatementLeaseRevenue", 10, False),
    ("revenue", "ElectricUtilityRevenue", 11, False),
    ("revenue", "OilAndGasRevenue", 12, False),
    ("revenue", "RealEstateRevenueNet", 13, False),
    ("revenue", "HealthCareOrganizationRevenue", 14, False),
    ("revenue", "FinancialServicesRevenue", 15, False),
    ("revenue", "InterestIncomeExpenseNet", 16, False),
    # Capital Expenditure (duration)
    ("capex", "PaymentsToAcquirePropertyPlantAndEquipment", 1, True),
    ("capex", "PaymentsToAcquireProductiveAssets", 2, False),
    ("capex", "PaymentsToAcquirePropertyPlantAndEquipmentAndIntangibleAssets", 3, False),
    ("capex", "PaymentsToAcquireOilAndGasPropertyAndEquipment", 4, False),
    ("capex", "PaymentsToAcquireMachineryAndEquipment", 5, False),
    ("capex", "PaymentsToAcquireRealEstate", 6, False),
    ("capex", "PaymentsForCapitalImprovements", 7, False),
    ("capex", "PaymentsToAcquireOtherPropertyPlantAndEquipment", 8, False),
    ("capex", "PaymentsToDevelopSoftware", 9, False),
    # Note: CapitalExpendituresIncurredButNotYetPaid is deliberately excluded because it is a
    # non-cash supplemental accrual disclosure, not a cash CapEx outflow.
    # Cash & Equivalents (instant)
    ("cash", "CashAndCashEquivalentsAtCarryingValue", 1, True),
    ("cash", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents", 2, False),
    ("cash", "CashAndDueFromBanks", 3, False),
    ("cash", "CashAndBalancesDueFromDepositoryInstitutions", 4, False),
    ("cash", "Cash", 5, False),
    ("cash", "CashEquivalentsAtCarryingValue", 6, False),
    ("cash", "CashAndCashEquivalentsAtCarryingValueIncludingDiscontinuedOperations", 7, False),
    ("cash", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsIncludingDisposalGroupAndDiscontinuedOperations", 8, False),
]

dim_map_df = spark.createDataFrame(
    CONCEPT_TAG_MAP,
    schema="concept_id STRING, tag STRING, priority_rank INT, is_naive_tag BOOLEAN",
)
dim_map_df.write.mode("overwrite").saveAsTable("workspace.sec_xbrl.dim_concept_tag_map")
print(f"dim_concept_tag_map ready: {dim_map_df.count()} governed tag rules")

# COMMAND ----------

# Bronze: read every raw SEC XBRL frame JSON in the landing volume, preserving _source_file
raw_files = [
    f.path for f in dbutils.fs.ls(LANDING_VOLUME)
    if f.name.startswith("sec_") and f.name.endswith(".json")
]
if not raw_files:
    raise RuntimeError(f"No raw SEC frame files found in {LANDING_VOLUME}. Upload data/sec_xbrl_landing/*.json first.")

bronze_rows = []
for fpath in raw_files:
    fname = fpath.rsplit("/", 1)[-1]
    parts = fname.split("_")
    concept_id = parts[1]
    local_path = fpath.replace("dbfs:", "")
    with open(local_path, "r", encoding="utf-8") as fh:
        payload = json.load(fh)
    tag = str(payload.get("tag", ""))
    tag_label = str(payload.get("label") or tag)
    frame_period = str(payload.get("ccp", ""))
    for row in payload.get("data", []):
        if row.get("cik") is None or row.get("val") is None:
            continue
        bronze_rows.append((
            concept_id,
            tag,
            tag_label,
            frame_period,
            str(int(row["cik"])).zfill(10),
            str(row.get("entityName", "")).strip(),
            str(row.get("loc", "")),
            str(row.get("accn", "")),
            str(row.get("start", "")),
            str(row.get("end", "")),
            float(row["val"]),
            fname,
        ))

bronze_df = (
    spark.createDataFrame(
        bronze_rows,
        schema=(
            "concept_id STRING, tag STRING, tag_label STRING, frame_period STRING, "
            "cik STRING, entity STRING, loc STRING, accn STRING, start_date STRING, "
            "end_date STRING, val_usd DOUBLE, _source_file STRING"
        ),
    )
    .withColumn("_ingested_at", F.current_timestamp())
)

bronze_df.write.mode("overwrite").saveAsTable("workspace.sec_xbrl.bronze_sec_frames")
print(f"Bronze table ready: {bronze_df.count():,} raw fact rows from {len(raw_files)} files")

# COMMAND ----------

# Silver: deduplicate on newest _source_file DESC so SEC restatements resolve deterministically.
# Never order by current_timestamp() (every row in a batch shares the same timestamp).
silver_window = Window.partitionBy("concept_id", "frame_period", "tag", "cik").orderBy(
    F.col("_source_file").desc()
)

silver_df = (
    spark.table("workspace.sec_xbrl.bronze_sec_frames")
    .withColumn("_rn", F.row_number().over(silver_window))
    .filter(F.col("_rn") == 1)
    .drop("_rn")
    .join(
        spark.table("workspace.sec_xbrl.dim_concept_tag_map"),
        on=["concept_id", "tag"],
        how="inner",
    )
)

silver_df.write.mode("overwrite").saveAsTable("workspace.sec_xbrl.silver_sec_facts")
print(f"Silver table ready: {silver_df.count():,} deduplicated filer-tag rows")

# COMMAND ----------

# Gold: reconcile to ONE governed row per (concept_id, frame_period, cik).
# priority_rank ASC chooses the canonical primary_tag label, while reconciled_usd
# takes the GREATEST reported value across a filer's matched tags so banks and
# insurers (where ASC 606 contract revenue is a smaller slice of total Revenues)
# never under-report total revenue.
silver = spark.table("workspace.sec_xbrl.silver_sec_facts")

primary_win = Window.partitionBy("concept_id", "frame_period", "cik").orderBy(
    F.col("priority_rank").asc()
)

primary_df = (
    silver
    .withColumn("_rk", F.row_number().over(primary_win))
    .filter(F.col("_rk") == 1)
    .select(
        "concept_id",
        "frame_period",
        "cik",
        "entity",
        "loc",
        F.col("tag").alias("primary_tag"),
        F.col("tag_label").alias("primary_tag_label"),
    )
)

naive_df = (
    silver
    .filter(F.col("is_naive_tag") == F.lit(True))
    .select(
        "concept_id",
        "frame_period",
        "cik",
        F.lit(True).alias("in_naive_tag"),
        F.greatest(F.lit(0.0), F.col("val_usd")).alias("naive_usd"),
    )
)

overlap_df = (
    silver
    .groupBy("concept_id", "frame_period", "cik")
    .agg(
        F.max(F.greatest(F.lit(0.0), F.col("val_usd"))).alias("reconciled_usd"),
        F.countDistinct("tag").alias("reported_tag_count"),
        F.collect_set("tag").alias("all_reported_tags"),
    )
)

gold_df = (
    primary_df
    .join(naive_df, on=["concept_id", "frame_period", "cik"], how="left")
    .join(overlap_df, on=["concept_id", "frame_period", "cik"], how="inner")
    .withColumn("in_naive_tag", F.coalesce(F.col("in_naive_tag"), F.lit(False)))
    .withColumn("naive_usd", F.coalesce(F.col("naive_usd"), F.lit(0.0)))
    .withColumn("is_multi_tag", F.col("reported_tag_count") > F.lit(1))
)

gold_df.write.mode("overwrite").saveAsTable("workspace.sec_xbrl.staging_sec_reconciled_filers")
print(f"Staging table ready: {gold_df.count():,} reconciled filer-concept rows (run 03_incremental_and_quality.sql to MERGE into gold)")

# COMMAND ----------

# MAGIC %sql
# MAGIC -- Verification query: must match app/public/data/sec_xbrl_data.json exactly
# MAGIC SELECT
# MAGIC   concept_id,
# MAGIC   frame_period,
# MAGIC   COUNT(*) AS unique_filers,
# MAGIC   SUM(CASE WHEN in_naive_tag THEN 1 ELSE 0 END) AS naive_filers,
# MAGIC   ROUND(100.0 * SUM(CASE WHEN NOT in_naive_tag THEN 1 ELSE 0 END) / COUNT(*), 1) AS missed_filer_pct,
# MAGIC   ROUND(SUM(naive_usd) / 1e9, 1) AS naive_usd_bn,
# MAGIC   ROUND(SUM(reconciled_usd) / 1e9, 1) AS reconciled_usd_bn,
# MAGIC   ROUND(100.0 * (SUM(reconciled_usd) - SUM(naive_usd)) / NULLIF(SUM(reconciled_usd), 0), 1) AS missed_usd_pct,
# MAGIC   SUM(CASE WHEN is_multi_tag THEN 1 ELSE 0 END) AS multi_tag_filers
# MAGIC FROM workspace.sec_xbrl.gold_sec_reconciled_filers
# MAGIC GROUP BY concept_id, frame_period
# MAGIC ORDER BY concept_id;
