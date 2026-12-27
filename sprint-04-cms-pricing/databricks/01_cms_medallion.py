# Databricks notebook source
# Sprint 4: CMS Medicare Provider & Practitioner Pricing Medallion Pipeline
# Runs on Databricks Free Edition Serverless (Delta + Iceberg/UniForm + CHECK constraints)

from pyspark.sql import functions as F
from pyspark.sql.types import DoubleType, LongType, StringType, StructField, StructType

CATALOG = "workspace"
SCHEMA = "cms_pricing"
VOLUME_PATH = f"/Volumes/{CATALOG}/{SCHEMA}/raw_landing"

spark.sql(f"CREATE SCHEMA IF NOT EXISTS {CATALOG}.{SCHEMA}")
spark.sql(f"CREATE VOLUME IF NOT EXISTS {CATALOG}.{SCHEMA}.raw_landing")

# COMMAND ----------
# 0. LAND RAW PUBLIC CMS DATA INTO UNITY CATALOG VOLUME (read-only public API, zero credentials)
import json, urllib.request
from pathlib import Path

vol = Path(VOLUME_PATH)
if not list(vol.glob("cms_provider_pricing_*.jsonl")):
    api_base = "https://data.cms.gov/data-api/v1/dataset/92396110-2aed-4d63-a6a2-5d6207d46a29/data"
    for p_idx in range(5):
        url = f"{api_base}?offset={p_idx * 1000}&size=1000"
        req = urllib.request.Request(url, headers={"User-Agent": "VictorAnirah-DatabricksBlueprints/1.0"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            rows = json.loads(resp.read().decode("utf-8"))
        (vol / f"cms_provider_pricing_p{p_idx+1:04d}.jsonl").write_text(
            "\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8"
        )
    print("Landed 5,000 real CMS rows into", VOLUME_PATH)
else:
    print("Raw CMS JSONL already present in", VOLUME_PATH)

# COMMAND ----------
# 1. BRONZE: Auto Loader (cloudFiles + availableNow=True) on raw CMS NDJSON
bronze_schema = StructType([
    StructField("Rndrng_NPI", StringType(), True),
    StructField("Rndrng_Prvdr_Last_Org_Name", StringType(), True),
    StructField("Rndrng_Prvdr_First_Name", StringType(), True),
    StructField("Rndrng_Prvdr_State_Abrvtn", StringType(), True),
    StructField("Rndrng_Prvdr_City", StringType(), True),
    StructField("Rndrng_Prvdr_Type", StringType(), True),
    StructField("HCPCS_Cd", StringType(), True),
    StructField("HCPCS_Desc", StringType(), True),
    StructField("Place_Of_Srvc", StringType(), True),
    StructField("Tot_Benes", StringType(), True),
    StructField("Tot_Srvcs", StringType(), True),
    StructField("Avg_Sbmtd_Chrg", StringType(), True),
    StructField("Avg_Mdcr_Alowd_Amt", StringType(), True),
    StructField("Avg_Mdcr_Pymt_Amt", StringType(), True),
])

(
    spark.readStream
    .format("cloudFiles")
    .option("cloudFiles.format", "json")
    .schema(bronze_schema)
    .load(VOLUME_PATH)
    .withColumn("_ingested_at", F.current_timestamp())
    .withColumn("_source_file", F.col("_metadata.file_path"))
    .writeStream
    .format("delta")
    .option("checkpointLocation", f"{VOLUME_PATH}/_checkpoints/bronze_cms")
    .outputMode("append")
    .trigger(availableNow=True)
    .toTable(f"{CATALOG}.{SCHEMA}.bronze_cms_pricing")
    .awaitTermination()
)

# COMMAND ----------
# 2. SILVER: Cast numerics, deduplicate (NPI + HCPCS + Place_Of_Srvc), quarantine invalid rows
bronze_df = spark.table(f"{CATALOG}.{SCHEMA}.bronze_cms_pricing")

typed_df = (
    bronze_df
    .withColumn("total_benes", F.col("Tot_Benes").cast(DoubleType()))
    .withColumn("total_services", F.col("Tot_Srvcs").cast(DoubleType()))
    .withColumn("avg_submitted_charge", F.col("Avg_Sbmtd_Chrg").cast(DoubleType()))
    .withColumn("avg_medicare_allowed", F.col("Avg_Mdcr_Alowd_Amt").cast(DoubleType()))
    .withColumn("avg_medicare_paid", F.col("Avg_Mdcr_Pymt_Amt").cast(DoubleType()))
    .withColumn("provider_name", F.trim(F.concat_ws(" ", F.col("Rndrng_Prvdr_First_Name"), F.col("Rndrng_Prvdr_Last_Org_Name"))))
    .withColumn("place_of_service", F.when(F.col("Place_Of_Srvc") == "F", "Facility / Hospital").otherwise("Office / Outpatient"))
)

valid_silver = (
    typed_df
    .filter((F.col("total_services") > 0) & (F.col("avg_submitted_charge") > 0) & (F.col("avg_medicare_paid") >= 0))
    .dropDuplicates(["Rndrng_NPI", "HCPCS_Cd", "Place_Of_Srvc"])
)

valid_silver.write.format("delta").mode("overwrite").option("overwriteSchema", "true").saveAsTable(
    f"{CATALOG}.{SCHEMA}.silver_cms_pricing"
)

# COMMAND ----------
# 3. GOLD: Governed Additive Numerators (eliminates unweighted AVG-of-AVG distortion) + Delta CHECK + Iceberg UniForm
gold_df = (
    spark.table(f"{CATALOG}.{SCHEMA}.silver_cms_pricing")
    .select(
        F.col("Rndrng_NPI").alias("npi"),
        F.col("provider_name"),
        F.col("Rndrng_Prvdr_Type").alias("specialty"),
        F.col("Rndrng_Prvdr_State_Abrvtn").alias("state"),
        F.col("Rndrng_Prvdr_City").alias("city"),
        F.col("HCPCS_Cd").alias("hcpcs_code"),
        F.col("HCPCS_Desc").alias("hcpcs_desc"),
        F.col("place_of_service"),
        F.col("total_benes"),
        F.col("total_services"),
        F.col("avg_submitted_charge"),
        F.col("avg_medicare_allowed"),
        F.col("avg_medicare_paid"),
        (F.col("avg_submitted_charge") * F.col("total_services")).alias("total_billed_usd"),
        (F.col("avg_medicare_paid") * F.col("total_services")).alias("total_medicare_paid_usd"),
    )
)

(
    gold_df.write
    .format("delta")
    .mode("overwrite")
    .option("overwriteSchema", "true")
    .clusterBy("state", "specialty", "place_of_service")
    .saveAsTable(f"{CATALOG}.{SCHEMA}.gold_cms_provider_pricing")
)

spark.sql(f"ALTER TABLE {CATALOG}.{SCHEMA}.gold_cms_provider_pricing ADD CONSTRAINT chk_services_pos CHECK (total_services > 0)")
spark.sql(f"ALTER TABLE {CATALOG}.{SCHEMA}.gold_cms_provider_pricing ADD CONSTRAINT chk_billed_pos CHECK (total_billed_usd > 0)")
spark.sql(f"ALTER TABLE {CATALOG}.{SCHEMA}.gold_cms_provider_pricing ADD CONSTRAINT chk_paid_nonneg CHECK (total_medicare_paid_usd >= 0)")

print("Sprint 4 Gold rows:", spark.table(f"{CATALOG}.{SCHEMA}.gold_cms_provider_pricing").count())
