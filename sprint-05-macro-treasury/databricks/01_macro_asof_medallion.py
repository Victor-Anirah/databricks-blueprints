# Databricks notebook source
# Sprint 5: Federal Reserve (NY Fed EFFR & SOFR) + U.S. Treasury Fiscal Data
# Solves mixed-frequency temporal-join loss (96.6% dropped by naive INNER JOIN)
# using a governed Point-in-Time ASOF join (zero look-ahead bias) on Serverless.

from pyspark.sql import functions as F
from pyspark.sql.window import Window

CATALOG = "workspace"
SCHEMA = "macro_treasury"
VOLUME_PATH = f"/Volumes/{CATALOG}/{SCHEMA}/raw_landing"

spark.sql(f"CREATE SCHEMA IF NOT EXISTS {CATALOG}.{SCHEMA}")
spark.sql(f"CREATE VOLUME IF NOT EXISTS {CATALOG}.{SCHEMA}.raw_landing")

# COMMAND ----------
# 0. LAND RAW PUBLIC NY FED + U.S. TREASURY DATA INTO UNITY CATALOG VOLUME (zero credentials)
import json, urllib.request
from pathlib import Path

vol = Path(VOLUME_PATH)
def _get(u):
    req = urllib.request.Request(u, headers={"User-Agent": "VictorAnirah-DatabricksBlueprints/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))

if not list(vol.glob("nyfed_effr_*.jsonl")):
    effr = _get("https://markets.newyorkfed.org/api/rates/unsecured/effr/last/500.json")["refRates"]
    sofr = _get("https://markets.newyorkfed.org/api/rates/secured/sofr/last/500.json")["refRates"]
    debt = _get("https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?sort=-record_date&page[size]=500")["data"]
    rates = _get("https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates?sort=-record_date&page[size]=500")["data"]
    (vol / "nyfed_effr_live.jsonl").write_text("\n".join(json.dumps(r) for r in effr) + "\n", encoding="utf-8")
    (vol / "nyfed_sofr_live.jsonl").write_text("\n".join(json.dumps(r) for r in sofr) + "\n", encoding="utf-8")
    (vol / "treasury_debt_live.jsonl").write_text("\n".join(json.dumps(r) for r in debt) + "\n", encoding="utf-8")
    (vol / "treasury_avg_rates_live.jsonl").write_text("\n".join(json.dumps(r) for r in rates) + "\n", encoding="utf-8")
    print(f"Landed NY Fed ({len(effr)} EFFR, {len(sofr)} SOFR) + Treasury ({len(debt)} debt, {len(rates)} avg rates)")
else:
    print("Raw macro JSONL already present in", VOLUME_PATH)

# COMMAND ----------
# 1. BRONZE: Land raw NY Fed (daily EFFR, SOFR) + U.S. Treasury (daily Debt, monthly Avg Interest Rates)
effr_bronze = spark.read.json(f"{VOLUME_PATH}/nyfed_effr_*.jsonl").withColumn("_ingested_at", F.current_timestamp())
sofr_bronze = spark.read.json(f"{VOLUME_PATH}/nyfed_sofr_*.jsonl").withColumn("_ingested_at", F.current_timestamp())
debt_bronze = spark.read.json(f"{VOLUME_PATH}/treasury_debt_*.jsonl").withColumn("_ingested_at", F.current_timestamp())
rates_bronze = spark.read.json(f"{VOLUME_PATH}/treasury_avg_rates_*.jsonl").withColumn("_ingested_at", F.current_timestamp())

effr_bronze.write.format("delta").mode("overwrite").option("overwriteSchema", "true").saveAsTable(f"{CATALOG}.{SCHEMA}.bronze_nyfed_effr")
sofr_bronze.write.format("delta").mode("overwrite").option("overwriteSchema", "true").saveAsTable(f"{CATALOG}.{SCHEMA}.bronze_nyfed_sofr")
debt_bronze.write.format("delta").mode("overwrite").option("overwriteSchema", "true").saveAsTable(f"{CATALOG}.{SCHEMA}.bronze_treasury_debt")
rates_bronze.write.format("delta").mode("overwrite").option("overwriteSchema", "true").saveAsTable(f"{CATALOG}.{SCHEMA}.bronze_treasury_avg_rates")

# COMMAND ----------
# 2. SILVER: Clean daily market rates + pivot monthly Treasury security rates
daily_df = (
    spark.table(f"{CATALOG}.{SCHEMA}.bronze_nyfed_effr")
    .select(
        F.to_date("effectiveDate").alias("trade_date"),
        F.col("percentRate").cast("double").alias("effr_rate"),
        F.col("targetRateFrom").cast("double").alias("target_from"),
        F.col("targetRateTo").cast("double").alias("target_to"),
    )
    .dropDuplicates(["trade_date"])
    .join(
        spark.table(f"{CATALOG}.{SCHEMA}.bronze_nyfed_sofr")
        .select(
            F.to_date("effectiveDate").alias("trade_date"),
            F.col("percentRate").cast("double").alias("sofr_rate"),
            F.col("volumeInBillions").cast("double").alias("sofr_volume_bn"),
        )
        .dropDuplicates(["trade_date"]),
        on="trade_date",
        how="left",
    )
    .join(
        spark.table(f"{CATALOG}.{SCHEMA}.bronze_treasury_debt")
        .select(
            F.to_date("record_date").alias("trade_date"),
            (F.col("tot_pub_debt_out_amt").cast("double") / F.lit(1e12)).alias("public_debt_trillions"),
        )
        .dropDuplicates(["trade_date"]),
        on="trade_date",
        how="left",
    )
)

monthly_df = (
    spark.table(f"{CATALOG}.{SCHEMA}.bronze_treasury_avg_rates")
    .withColumn("asof_date", F.to_date("record_date"))
    .withColumn("rate_pct", F.col("avg_interest_rate_amt").cast("double"))
    .groupBy("asof_date")
    .agg(
        F.max(F.when(F.col("security_desc") == "Treasury Bills", F.col("rate_pct"))).alias("tbill_avg_rate"),
        F.max(F.when(F.col("security_desc") == "Treasury Notes", F.col("rate_pct"))).alias("tnote_avg_rate"),
        F.max(F.when(F.col("security_desc") == "Treasury Bonds", F.col("rate_pct"))).alias("tbond_avg_rate"),
        F.max(F.when(F.col("security_desc") == "Total Interest-bearing Debt", F.col("rate_pct"))).alias("total_debt_avg_rate"),
    )
)

daily_df.write.format("delta").mode("overwrite").option("overwriteSchema", "true").saveAsTable(f"{CATALOG}.{SCHEMA}.silver_daily_fed_debt")
monthly_df.write.format("delta").mode("overwrite").option("overwriteSchema", "true").saveAsTable(f"{CATALOG}.{SCHEMA}.silver_monthly_treasury_rates")

# COMMAND ----------
# 3. GOLD: Governed Point-in-Time ASOF Join (latest monthly Treasury snapshot <= trade_date, zero look-ahead bias)
w_asof = Window.partitionBy("d.trade_date").orderBy(F.col("m.asof_date").desc())

gold_df = (
    spark.table(f"{CATALOG}.{SCHEMA}.silver_daily_fed_debt").alias("d")
    .join(
        spark.table(f"{CATALOG}.{SCHEMA}.silver_monthly_treasury_rates").alias("m"),
        F.col("m.asof_date") <= F.col("d.trade_date"),
        how="left",
    )
    .withColumn("_rn", F.row_number().over(w_asof))
    .filter(F.col("_rn") == 1)
    .select(
        F.col("d.trade_date"),
        F.col("d.effr_rate"),
        F.col("d.target_from"),
        F.col("d.target_to"),
        F.col("d.sofr_rate"),
        F.col("d.sofr_volume_bn"),
        ((F.col("d.sofr_rate") - F.col("d.effr_rate")) * F.lit(100.0)).alias("sofr_effr_spread_bps"),
        F.col("d.public_debt_trillions"),
        F.col("m.asof_date").alias("asof_treasury_date"),
        (F.col("d.trade_date") == F.col("m.asof_date")).alias("is_exact_date_match"),
        F.col("m.tbill_avg_rate"),
        F.col("m.tnote_avg_rate"),
        F.col("m.tbond_avg_rate"),
        F.col("m.total_debt_avg_rate"),
        (F.col("d.effr_rate") - F.col("m.tnote_avg_rate")).alias("effr_minus_tnote_pct"),
    )
)

(
    gold_df.write
    .format("delta")
    .mode("overwrite")
    .option("overwriteSchema", "true")
    .clusterBy("trade_date", "asof_treasury_date")
    .saveAsTable(f"{CATALOG}.{SCHEMA}.gold_macro_treasury_asof")
)

spark.sql(f"ALTER TABLE {CATALOG}.{SCHEMA}.gold_macro_treasury_asof ADD CONSTRAINT chk_effr_valid CHECK (effr_rate >= 0 AND effr_rate <= 25)")
spark.sql(f"ALTER TABLE {CATALOG}.{SCHEMA}.gold_macro_treasury_asof ADD CONSTRAINT chk_no_lookahead CHECK (asof_treasury_date IS NULL OR asof_treasury_date <= trade_date)")

print("Sprint 5 Gold ASOF rows:", spark.table(f"{CATALOG}.{SCHEMA}.gold_macro_treasury_asof").count())
