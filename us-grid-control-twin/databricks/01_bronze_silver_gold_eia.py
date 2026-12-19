# Databricks notebook source
# MAGIC %md
# MAGIC # U.S. Grid Control Twin - Medallion Pipeline (Bronze -> Silver -> Gold)
# MAGIC
# MAGIC Ingests raw EIA Open Data API v2 hourly Balancing Authority telemetry (demand,
# MAGIC total interchange, and fuel-type generation) from a Unity Catalog Volume into
# MAGIC governed Delta tables under `workspace.grid_twin`.
# MAGIC
# MAGIC Architecture:
# MAGIC - **Bronze**: Raw JSON records landed from EIA-930 (`region-data` and `fuel-type-data`) with ingestion metadata.
# MAGIC - **Silver**: Deduplicated, typed, null-checked hourly readings converted from MWh to GW across all 6 Balancing Authorities.
# MAGIC - **Gold**: Analytics-ready hourly control table (`gold_grid_hourly_metrics`) with window-computed hourly ramps, fuel-mix breakdowns, renewable share %, and estimated reserve headroom %, feeding the Unity Catalog Metric View and the 3D Databricks App.

# COMMAND ----------

from pyspark.sql import SparkSession, Window
from pyspark.sql import functions as F
from pyspark.sql import types as T

spark = SparkSession.builder.getOrCreate()

CATALOG = "workspace"
SCHEMA = "grid_twin"
VOLUME_BASE = f"/Volumes/{CATALOG}/{SCHEMA}/landing"

spark.sql(f"CREATE SCHEMA IF NOT EXISTS {CATALOG}.{SCHEMA}")
spark.sql(f"CREATE VOLUME IF NOT EXISTS {CATALOG}.{SCHEMA}.landing")

# COMMAND ----------
# MAGIC %md
# MAGIC ## 0. Land the raw EIA files
# MAGIC Databricks Free Edition cannot reach the EIA API from inside the workspace, so the
# MAGIC raw records travel with the repo. This copies them from the Git folder into the
# MAGIC Unity Catalog volume, which is where bronze reads from. Idempotent: re-running it
# MAGIC just overwrites with the same files.

# COMMAND ----------

import glob
import os
import shutil

_src = os.path.join(os.getcwd(), "landing")
_found = sorted(glob.glob(os.path.join(_src, "*.jsonl"))) + sorted(
    glob.glob(os.path.join(_src, "window.json"))
)

if not _found:
    print(
        f"[WARN] No landing files in {_src}. If you are not running this from the Git "
        "folder, upload them to the volume by hand instead."
    )
else:
    for _f in _found:
        shutil.copy(_f, VOLUME_BASE)
        print(f"landed {os.path.basename(_f)}")

display(dbutils.fs.ls(VOLUME_BASE))

# COMMAND ----------
# MAGIC %md
# MAGIC ## Reference Metadata: 6 U.S. Balancing Authorities

# COMMAND ----------

BA_METADATA = [
    ("ERCO", "ERCOT Texas", -1.4, 2.4, 92.0),
    ("PJM", "PJM East", 3.2, -0.4, 165.0),
    ("CISO", "CAISO California", -4.4, 0.5, 56.0),
    ("MISO", "MISO Midcontinent", 1.0, -0.8, 132.0),
    ("SWPP", "SPP Plains", -1.2, -0.2, 62.0),
    ("NYIS", "NYISO New York", 4.4, -1.6, 38.0),
]

ba_schema = T.StructType([
    T.StructField("region_id", T.StringType(), False),
    T.StructField("region_name", T.StringType(), False),
    T.StructField("x_coord", T.DoubleType(), False),
    T.StructField("z_coord", T.DoubleType(), False),
    T.StructField("capacity_gw", T.DoubleType(), False),
])

dim_ba_df = spark.createDataFrame(BA_METADATA, schema=ba_schema)
(
    dim_ba_df.write.mode("overwrite")
    .option("overwriteSchema", "true")
    .saveAsTable(f"{CATALOG}.{SCHEMA}.dim_balancing_authorities")
)

# COMMAND ----------
# MAGIC %md
# MAGIC ## 1. Bronze Layer: Raw EIA-930 Landing Tables

# COMMAND ----------

bronze_region_df = (
    spark.read.format("json")
    .option("multiLine", "false")
    .load(f"{VOLUME_BASE}/eia_region_data_*.jsonl")
    .withColumn("_source_file", F.col("_metadata.file_path"))
    .withColumn("_ingested_at", F.current_timestamp())
)

(
    bronze_region_df.write.format("delta")
    .mode("overwrite")
    .option("overwriteSchema", "true")
    .saveAsTable(f"{CATALOG}.{SCHEMA}.bronze_eia_region_data")
)

bronze_fuel_df = (
    spark.read.format("json")
    .option("multiLine", "false")
    .load(f"{VOLUME_BASE}/eia_fuel_type_data_*.jsonl")
    .withColumn("_source_file", F.col("_metadata.file_path"))
    .withColumn("_ingested_at", F.current_timestamp())
)

(
    bronze_fuel_df.write.format("delta")
    .mode("overwrite")
    .option("overwriteSchema", "true")
    .saveAsTable(f"{CATALOG}.{SCHEMA}.bronze_eia_fuel_type_data")
)

# COMMAND ----------
# MAGIC %md
# MAGIC ## 2. Silver Layer: Cleaned, Typed, Deduplicated Hourly Telemetry

# COMMAND ----------

target_bas = [row[0] for row in BA_METADATA]

# _ingested_at is current_timestamp(), so every row of a single batch read shares it
# and it cannot order two landing snapshots against each other. _source_file carries the
# fetch's UTC stamp, so lexicographic order is fetch order. Newest fetch wins, which is
# what a revised EIA value means.
dedup_region_win = Window.partitionBy("respondent", "period", "type").orderBy(
    F.col("_ingested_at").desc(), F.col("_source_file").desc()
)

silver_region_df = (
    spark.table(f"{CATALOG}.{SCHEMA}.bronze_eia_region_data")
    .filter(F.col("respondent").isin(target_bas))
    .filter(F.col("type").isin(["D", "TI"]))
    .withColumn("value_mw", F.col("value").cast("double"))
    .filter(F.col("value_mw").isNotNull())
    .withColumn("_rn", F.row_number().over(dedup_region_win))
    .filter(F.col("_rn") == 1)
    .drop("_rn")
    .withColumn("period_ts", F.to_timestamp("period", "yyyy-MM-dd'T'HH"))
    .groupBy(F.col("respondent").alias("region_id"), "period", "period_ts")
    .agg(
        # No rounding here. Rounding to 2dp in silver and again to 1dp at display
        # turns 19.148 into 19.15 and then into 19.2 under Spark's HALF_UP, while a
        # single rounding gives 19.1. Round once, at the point of display.
        (
            F.max(F.when(F.col("type") == "D", F.col("value_mw"))) / 1000.0
        ).alias("demand_gw"),
        (
            F.coalesce(
                F.max(F.when(F.col("type") == "TI", F.col("value_mw"))), F.lit(0.0)
            )
            / 1000.0
        ).alias("interchange_gw"),
    )
    .filter(F.col("demand_gw").isNotNull() & (F.col("demand_gw") > 0))
)

(
    silver_region_df.write.format("delta")
    .mode("overwrite")
    .option("overwriteSchema", "true")
    .saveAsTable(f"{CATALOG}.{SCHEMA}.silver_eia_region_hourly")
)

dedup_fuel_win = Window.partitionBy("respondent", "period", "fueltype").orderBy(
    F.col("_ingested_at").desc(), F.col("_source_file").desc()
)

silver_fuel_df = (
    spark.table(f"{CATALOG}.{SCHEMA}.bronze_eia_fuel_type_data")
    .filter(F.col("respondent").isin(target_bas))
    .filter(F.col("fueltype").isin(["NG", "WND", "SUN", "NUC", "COL", "WAT"]))
    .withColumn("value_mw", F.greatest(F.col("value").cast("double"), F.lit(0.0)))
    .filter(F.col("value_mw").isNotNull())
    .withColumn("_rn", F.row_number().over(dedup_fuel_win))
    .filter(F.col("_rn") == 1)
    .drop("_rn")
    .groupBy(F.col("respondent").alias("region_id"), "period")
    .agg(
        F.round(
            F.coalesce(F.max(F.when(F.col("fueltype") == "NG", F.col("value_mw"))), F.lit(0.0))
            / 1000.0,
            2,
        ).alias("gas_gw"),
        F.round(
            F.coalesce(F.max(F.when(F.col("fueltype") == "WND", F.col("value_mw"))), F.lit(0.0))
            / 1000.0,
            2,
        ).alias("wind_gw"),
        F.round(
            F.coalesce(F.max(F.when(F.col("fueltype") == "SUN", F.col("value_mw"))), F.lit(0.0))
            / 1000.0,
            2,
        ).alias("solar_gw"),
        F.round(
            F.coalesce(F.max(F.when(F.col("fueltype") == "NUC", F.col("value_mw"))), F.lit(0.0))
            / 1000.0,
            2,
        ).alias("nuclear_gw"),
        F.round(
            F.coalesce(F.max(F.when(F.col("fueltype") == "COL", F.col("value_mw"))), F.lit(0.0))
            / 1000.0,
            2,
        ).alias("coal_gw"),
        F.round(
            F.coalesce(F.max(F.when(F.col("fueltype") == "WAT", F.col("value_mw"))), F.lit(0.0))
            / 1000.0,
            2,
        ).alias("hydro_gw"),
    )
)

(
    silver_fuel_df.write.format("delta")
    .mode("overwrite")
    .option("overwriteSchema", "true")
    .saveAsTable(f"{CATALOG}.{SCHEMA}.silver_eia_fuel_hourly")
)

# COMMAND ----------
# MAGIC %md
# MAGIC ## 3. Gold Layer: Control-Room Hourly Metrics Table

# COMMAND ----------

# The analysis window is NOT recomputed here.
#
# scripts/fetch_eia_grid.py decides which hours are usable (those where all six
# balancing authorities reported both demand and fuel mix, latest N) and publishes that
# decision to the landing zone as window.json. Both the web app and this pipeline read
# it. Deriving the rule twice is what made the app report a 106.2 GW PJM peak while this
# table reported 111.1 from the same source: identical metric, different rows.
#
# The ramp is computed BEFORE the filter so the first hour in the window still has a
# real previous hour to difference against, instead of a fabricated zero.
import json

window_path = f"{VOLUME_BASE}/window.json"
try:
    # Volumes are FUSE-mounted, so a plain read is simpler and more reliable than Spark.
    with open(window_path, "r", encoding="utf-8") as fh:
        window = json.load(fh)
    WINDOW_PERIODS = window.get("periods") or []
    print(
        f"Analysis window: {len(WINDOW_PERIODS)} aligned hours "
        f"{window.get('start')} to {window.get('end')}"
    )
except Exception as err:  # noqa: BLE001 - surface it loudly, do not silently widen
    WINDOW_PERIODS = []
    print(
        f"[WARN] No window.json at {window_path} ({type(err).__name__}). "
        "Gold will cover every landed hour, which will NOT match the web app."
    )

ramp_win = Window.partitionBy("region_id").orderBy("period_ts")

gold_df = (
    spark.table(f"{CATALOG}.{SCHEMA}.silver_eia_region_hourly")
    .join(spark.table(f"{CATALOG}.{SCHEMA}.silver_eia_fuel_hourly"), ["region_id", "period"], "inner")
    .join(spark.table(f"{CATALOG}.{SCHEMA}.dim_balancing_authorities"), ["region_id"], "inner")
    .withColumn("prev_demand_gw", F.lag("demand_gw", 1).over(ramp_win))
    .withColumn(
        "ramp_gw_hr",
        F.round(F.coalesce(F.col("demand_gw") - F.col("prev_demand_gw"), F.lit(0.0)), 2),
    )
    .withColumn("other_gw", F.round(F.col("coal_gw") + F.col("hydro_gw"), 2))
    .withColumn(
        "total_gen_gw",
        F.col("gas_gw")
        + F.col("wind_gw")
        + F.col("solar_gw")
        + F.col("nuclear_gw")
        + F.col("other_gw"),
    )
    .withColumn(
        "renewable_pct",
        F.round(
            F.when(
                F.col("total_gen_gw") > 0,
                F.least(
                    F.lit(100.0),
                    ((F.col("wind_gw") + F.col("solar_gw") + F.col("hydro_gw")) / F.col("total_gen_gw"))
                    * 100.0,
                ),
            ).otherwise(0.0),
            1,
        ),
    )
    .withColumn(
        "reserve_headroom_pct",
        F.round(
            ((F.col("capacity_gw") - F.col("demand_gw")) / F.col("capacity_gw")) * 100.0,
            1,
        ),
    )
    .select(
        "region_id",
        "region_name",
        "x_coord",
        "z_coord",
        "capacity_gw",
        "period",
        "period_ts",
        "demand_gw",
        "ramp_gw_hr",
        "interchange_gw",
        "gas_gw",
        "wind_gw",
        "solar_gw",
        "nuclear_gw",
        "coal_gw",
        "hydro_gw",
        "other_gw",
        "renewable_pct",
        "reserve_headroom_pct",
    )
)

if WINDOW_PERIODS:
    before = gold_df.count()
    gold_df = gold_df.filter(F.col("period").isin(WINDOW_PERIODS))
    print(f"Trimmed gold to the published window: {before} -> {gold_df.count()} rows")

(
    gold_df.write.format("delta")
    .mode("overwrite")
    .option("overwriteSchema", "true")
    .saveAsTable(f"{CATALOG}.{SCHEMA}.gold_grid_hourly_metrics")
)

spark.sql(f"OPTIMIZE {CATALOG}.{SCHEMA}.gold_grid_hourly_metrics ZORDER BY (region_id, period_ts)")
print(f"Gold table ready: {CATALOG}.{SCHEMA}.gold_grid_hourly_metrics")
