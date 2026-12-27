#!/usr/bin/env python3
"""
Sprint 4: CMS Medicare Provider & Practitioner Pricing Ingestion (Read-Only Public API).

Fetches real Medicare provider-service billing & reimbursement records from
data.cms.gov (zero API key required), lands raw NDJSON in
data/cms_pricing_landing/ for Databricks Auto Loader / Bronze ingestion, and
builds sprint-04-cms-pricing/app/cms_pricing_data.json showing the exact gap
between naive unweighted AVG(charge) SQL vs. governed volume-weighted Unity
Catalog Metric View SQL.
"""

from __future__ import annotations

import datetime as dt
import json
import urllib.request
from collections import defaultdict
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
REPO = BASE.parent
LANDING = REPO / "data" / "cms_pricing_landing"
OUT_JSON = BASE / "app" / "cms_pricing_data.json"

DATASET_UUID = "92396110-2aed-4d63-a6a2-5d6207d46a29"
API_BASE = f"https://data.cms.gov/data-api/v1/dataset/{DATASET_UUID}/data"


def fetch_page(offset: int, size: int = 1000) -> list[dict]:
    url = f"{API_BASE}?offset={offset}&size={size}"
    req = urllib.request.Request(url, headers={"User-Agent": "VictorAnirah-DatabricksBlueprints/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def to_f(val) -> float:
    try:
        return float(val)
    except (TypeError, ValueError):
        return 0.0


def main() -> None:
    LANDING.mkdir(parents=True, exist_ok=True)
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)

    ts = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    all_rows: list[dict] = []

    # Pull 5 pages x 1,000 = 5,000 real CMS provider-service records
    for page_idx in range(5):
        offset = page_idx * 1000
        rows = fetch_page(offset=offset, size=1000)
        if not rows:
            break
        all_rows.extend(rows)
        out_file = LANDING / f"cms_provider_pricing_{ts}_p{page_idx+1:04d}.jsonl"
        out_file.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
        print(f"  page {page_idx+1}: {len(rows)} rows -> {out_file.name}")

    # Reconcile naive unweighted AVG vs. governed volume-weighted average
    valid = []
    quarantined = 0
    for r in all_rows:
        srvcs = to_f(r.get("Tot_Srvcs"))
        chrg = to_f(r.get("Avg_Sbmtd_Chrg"))
        alow = to_f(r.get("Avg_Mdcr_Alowd_Amt"))
        pymt = to_f(r.get("Avg_Mdcr_Pymt_Amt"))
        if srvcs <= 0 or chrg <= 0 or pymt < 0:
            quarantined += 1
            continue
        valid.append({
            "npi": str(r.get("Rndrng_NPI", "")),
            "provider": f"{r.get('Rndrng_Prvdr_First_Name', '')} {r.get('Rndrng_Prvdr_Last_Org_Name', '')}".strip(),
            "specialty": r.get("Rndrng_Prvdr_Type", "Unknown") or "Unknown",
            "state": r.get("Rndrng_Prvdr_State_Abrvtn", "NA") or "NA",
            "city": r.get("Rndrng_Prvdr_City", "") or "",
            "hcpcs": r.get("HCPCS_Cd", "") or "",
            "hcpcs_desc": r.get("HCPCS_Desc", "") or "",
            "place": "Facility / Hospital" if r.get("Place_Of_Srvc") == "F" else "Office / Outpatient",
            "place_code": r.get("Place_Of_Srvc", "O") or "O",
            "benes": to_f(r.get("Tot_Benes")),
            "srvcs": srvcs,
            "avg_charge": chrg,
            "avg_allowed": alow,
            "avg_paid": pymt,
            "total_billed": chrg * srvcs,
            "total_paid": pymt * srvcs,
        })

    n = len(valid)
    total_srvcs = sum(r["srvcs"] for r in valid)
    total_billed = sum(r["total_billed"] for r in valid)
    total_paid = sum(r["total_paid"] for r in valid)

    naive_avg_charge = sum(r["avg_charge"] for r in valid) / n
    governed_avg_charge = total_billed / total_srvcs
    naive_avg_paid = sum(r["avg_paid"] for r in valid) / n
    governed_avg_paid = total_paid / total_srvcs

    naive_markup = naive_avg_charge / naive_avg_paid
    governed_markup = total_billed / total_paid
    charge_distortion_pct = ((naive_avg_charge - governed_avg_charge) / governed_avg_charge) * 100.0
    paid_distortion_pct = ((naive_avg_paid - governed_avg_paid) / governed_avg_paid) * 100.0

    # Group by specialty (min 25 provider-service rows for stability)
    by_spec = defaultdict(list)
    for r in valid:
        by_spec[r["specialty"]].append(r)

    specialties = []
    for spec, rows in by_spec.items():
        if len(rows) < 25:
            continue
        tsrv = sum(x["srvcs"] for x in rows)
        tb = sum(x["total_billed"] for x in rows)
        tp = sum(x["total_paid"] for x in rows)
        n_chrg = sum(x["avg_charge"] for x in rows) / len(rows)
        g_chrg = tb / tsrv
        n_paid = sum(x["avg_paid"] for x in rows) / len(rows)
        g_paid = tp / tsrv
        specialties.append({
            "specialty": spec,
            "rows": len(rows),
            "totalServices": round(tsrv, 1),
            "naiveAvgCharge": round(n_chrg, 2),
            "governedAvgCharge": round(g_chrg, 2),
            "naiveAvgPaid": round(n_paid, 2),
            "governedAvgPaid": round(g_paid, 2),
            "governedMarkup": round(tb / tp, 2) if tp else 0,
            "chargeDistortionPct": round(((n_chrg - g_chrg) / g_chrg) * 100.0, 1) if g_chrg else 0,
        })
    specialties.sort(key=lambda x: x["totalServices"], reverse=True)

    # Group by place of service (Facility vs Office)
    by_place = defaultdict(list)
    for r in valid:
        by_place[r["place"]].append(r)
    places = []
    for pl, rows in by_place.items():
        tsrv = sum(x["srvcs"] for x in rows)
        tb = sum(x["total_billed"] for x in rows)
        tp = sum(x["total_paid"] for x in rows)
        places.append({
            "place": pl,
            "rows": len(rows),
            "totalServices": round(tsrv, 1),
            "naiveAvgCharge": round(sum(x["avg_charge"] for x in rows) / len(rows), 2),
            "governedAvgCharge": round(tb / tsrv, 2),
            "governedAvgPaid": round(tp / tsrv, 2),
            "governedMarkup": round(tb / tp, 2) if tp else 0,
        })

    # Top 25 highest-volume provider-service rows for interactive inspection
    top_rows = sorted(valid, key=lambda x: x["total_billed"], reverse=True)[:30]
    sample_table = [
        {
            "npi": r["npi"],
            "provider": r["provider"],
            "specialty": r["specialty"],
            "state": r["state"],
            "hcpcs": r["hcpcs"],
            "hcpcsDesc": r["hcpcs_desc"][:90],
            "place": r["place_code"],
            "services": round(r["srvcs"], 1),
            "avgCharge": round(r["avg_charge"], 2),
            "avgPaid": round(r["avg_paid"], 2),
            "markup": round(r["avg_charge"] / r["avg_paid"], 2) if r["avg_paid"] > 0 else 0,
            "totalBilled": round(r["total_billed"], 2),
        }
        for r in top_rows
    ]

    bundle = {
        "source": "CMS Medicare Physician & Other Practitioners by Provider and Service (data.cms.gov)",
        "datasetUuid": DATASET_UUID,
        "fetchedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "summary": {
            "rawRows": len(all_rows),
            "validRows": n,
            "quarantinedRows": quarantined,
            "uniqueProviders": len({r["npi"] for r in valid}),
            "uniqueStates": len({r["state"] for r in valid}),
            "totalServices": round(total_srvcs, 1),
            "totalBilledUsd": round(total_billed, 2),
            "totalMedicarePaidUsd": round(total_paid, 2),
            "naiveAvgCharge": round(naive_avg_charge, 2),
            "governedAvgCharge": round(governed_avg_charge, 2),
            "naiveAvgPaid": round(naive_avg_paid, 2),
            "governedAvgPaid": round(governed_avg_paid, 2),
            "naiveMarkup": round(naive_markup, 2),
            "governedMarkup": round(governed_markup, 2),
            "chargeDistortionPct": round(charge_distortion_pct, 1),
            "paidDistortionPct": round(paid_distortion_pct, 1),
        },
        "places": places,
        "specialties": specialties[:12],
        "topProviderServices": sample_table,
    }
    OUT_JSON.write_text(json.dumps(bundle, indent=2), encoding="utf-8")
    print("\n=== SPRINT 4 CMS VERIFIED NUMBERS ===")
    print(json.dumps(bundle["summary"], indent=2))


if __name__ == "__main__":
    main()
