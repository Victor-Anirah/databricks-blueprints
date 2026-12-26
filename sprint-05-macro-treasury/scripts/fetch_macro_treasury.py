#!/usr/bin/env python3
"""
Sprint 5: Federal Reserve (NY Fed EFFR/SOFR) + U.S. Treasury Fiscal Data Ingestion.

Fetches real public daily & monthly macro rates (zero API key required):
  - NY Fed Markets API: Daily EFFR (Effective Federal Funds Rate) + SOFR (last 500 business days)
  - U.S. Treasury Fiscal Data API: Daily Debt to the Penny (last 500 business days)
  - U.S. Treasury Fiscal Data API: Monthly Average Interest Rates on U.S. Treasury Securities

Lands raw JSONL in data/macro_treasury_landing/ and builds
sprint-05-macro-treasury/app/macro_treasury_data.json quantifying the exact
mixed-frequency temporal-join failure mode: naive exact-date INNER JOIN drops
~95%+ of trading days because Treasury Avg Interest Rates publish on month-end
calendar dates, whereas a governed Point-in-Time ASOF join preserves 100% of
business days with zero look-ahead bias.
"""

from __future__ import annotations

import datetime as dt
import json
import urllib.request
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
REPO = BASE.parent
LANDING = REPO / "data" / "macro_treasury_landing"
OUT_JSON = BASE / "app" / "macro_treasury_data.json"


def get_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "VictorAnirah-DatabricksBlueprints/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main() -> None:
    LANDING.mkdir(parents=True, exist_ok=True)
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    ts = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")

    # 1. NY Fed EFFR (500 business days)
    effr_raw = get_json("https://markets.newyorkfed.org/api/rates/unsecured/effr/last/500.json")["refRates"]
    (LANDING / f"nyfed_effr_{ts}.jsonl").write_text("\n".join(json.dumps(r) for r in effr_raw) + "\n", encoding="utf-8")

    # 2. NY Fed SOFR (500 business days)
    sofr_raw = get_json("https://markets.newyorkfed.org/api/rates/secured/sofr/last/500.json")["refRates"]
    (LANDING / f"nyfed_sofr_{ts}.jsonl").write_text("\n".join(json.dumps(r) for r in sofr_raw) + "\n", encoding="utf-8")

    # 3. U.S. Treasury Daily Debt to the Penny (500 business days)
    debt_raw = get_json(
        "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny"
        "?sort=-record_date&page[size]=500"
    )["data"]
    (LANDING / f"treasury_debt_{ts}.jsonl").write_text("\n".join(json.dumps(r) for r in debt_raw) + "\n", encoding="utf-8")

    # 4. U.S. Treasury Monthly Average Interest Rates (last 500 rows = ~30 months across securities)
    tr_raw = get_json(
        "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates"
        "?sort=-record_date&page[size]=500"
    )["data"]
    (LANDING / f"treasury_avg_rates_{ts}.jsonl").write_text("\n".join(json.dumps(r) for r in tr_raw) + "\n", encoding="utf-8")

    # Index by date
    sofr_by_date = {r["effectiveDate"]: r for r in sofr_raw if r.get("effectiveDate")}
    debt_by_date = {r["record_date"]: r for r in debt_raw if r.get("record_date")}

    # Monthly Treasury Bills & Treasury Notes & Total Interest-Bearing Debt avg rate
    monthly_tr: dict[str, dict[str, float]] = {}
    for r in tr_raw:
        d = r.get("record_date")
        sec = r.get("security_desc", "")
        val = r.get("avg_interest_rate_amt")
        if not d or not val:
            continue
        try:
            fval = float(val)
        except ValueError:
            continue
        bucket = monthly_tr.setdefault(d, {})
        if sec == "Treasury Bills":
            bucket["tbill_rate"] = fval
        elif sec == "Treasury Notes":
            bucket["tnote_rate"] = fval
        elif sec == "Treasury Bonds":
            bucket["tbond_rate"] = fval
        elif sec == "Total Interest-bearing Debt":
            bucket["total_debt_rate"] = fval

    monthly_dates = sorted(monthly_tr.keys())

    # Build daily series sorted ascending
    effr_sorted = sorted(
        [r for r in effr_raw if r.get("effectiveDate") and r.get("percentRate") is not None],
        key=lambda x: x["effectiveDate"],
    )

    naive_exact_matches = 0
    series = []
    for r in effr_sorted:
        d = r["effectiveDate"]
        effr_rate = float(r["percentRate"])
        sofr_obj = sofr_by_date.get(d)
        sofr_rate = float(sofr_obj["percentRate"]) if sofr_obj and sofr_obj.get("percentRate") is not None else None
        sofr_vol = float(sofr_obj["volumeInBillions"]) if sofr_obj and sofr_obj.get("volumeInBillions") is not None else None
        debt_obj = debt_by_date.get(d)
        debt_trillions = round(float(debt_obj["tot_pub_debt_out_amt"]) / 1e12, 3) if debt_obj and debt_obj.get("tot_pub_debt_out_amt") else None

        # Exact-date match check (what naive INNER JOIN gets)
        if d in monthly_tr:
            naive_exact_matches += 1

        # Point-in-time ASOF join: latest monthly_date <= d (zero look-ahead bias)
        asof_date = None
        for md in monthly_dates:
            if md <= d:
                asof_date = md
            else:
                break
        tr_rates = monthly_tr.get(asof_date, {}) if asof_date else {}
        tbill = tr_rates.get("tbill_rate")
        tnote = tr_rates.get("tnote_rate")
        tbond = tr_rates.get("tbond_rate")
        total_rate = tr_rates.get("total_debt_rate")
        spread_sofr_effr = round((sofr_rate - effr_rate) * 100, 1) if sofr_rate is not None else None  # bps
        spread_effr_tnote = round(effr_rate - tnote, 3) if tnote is not None else None

        series.append({
            "date": d,
            "effr": effr_rate,
            "targetFrom": r.get("targetRateFrom"),
            "targetTo": r.get("targetRateTo"),
            "sofr": sofr_rate,
            "sofrVolBn": sofr_vol,
            "sofrEffrSpreadBps": spread_sofr_effr,
            "debtTrillions": debt_trillions,
            "asofTreasuryDate": asof_date,
            "tbillRate": tbill,
            "tnoteRate": tnote,
            "tbondRate": tbond,
            "totalDebtAvgRate": total_rate,
            "effrMinusTnote": spread_effr_tnote,
            "exactMatch": d in monthly_tr,
        })

    total_days = len(series)
    governed_matched = sum(1 for x in series if x["tnoteRate"] is not None)
    naive_dropped = total_days - naive_exact_matches
    naive_drop_pct = round((naive_dropped / total_days) * 100.0, 1) if total_days else 0.0

    latest = series[-1] if series else {}
    oldest = series[0] if series else {}

    bundle = {
        "source": "Federal Reserve Bank of New York (EFFR & SOFR) + U.S. Treasury Fiscal Data API (Debt to the Penny & Avg Interest Rates)",
        "fetchedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "summary": {
            "tradingDays": total_days,
            "dateStart": oldest.get("date"),
            "dateEnd": latest.get("date"),
            "monthlySnapshots": len(monthly_dates),
            "naiveExactJoinRows": naive_exact_matches,
            "naiveDroppedDays": naive_dropped,
            "naiveDropPct": naive_drop_pct,
            "governedAsofRows": governed_matched,
            "latestEffr": latest.get("effr"),
            "latestSofr": latest.get("sofr"),
            "latestSofrVolBn": latest.get("sofrVolBn"),
            "latestDebtTrillions": latest.get("debtTrillions"),
            "latestTbillRate": latest.get("tbillRate"),
            "latestTnoteRate": latest.get("tnoteRate"),
            "latestTotalDebtRate": latest.get("totalDebtAvgRate"),
            "latestEffrMinusTnote": latest.get("effrMinusTnote"),
        },
        "series": series,
        "monthlyBenchmarks": [
            {"date": md, **monthly_tr[md]} for md in monthly_dates[-18:]
        ],
    }
    OUT_JSON.write_text(json.dumps(bundle, indent=2), encoding="utf-8")
    print("\n=== SPRINT 5 MACRO + TREASURY VERIFIED NUMBERS ===")
    print(json.dumps(bundle["summary"], indent=2))


if __name__ == "__main__":
    main()
