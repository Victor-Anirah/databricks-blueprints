#!/usr/bin/env python3
"""
Fetch live SEC EDGAR XBRL Frames data across Revenue, Capital Expenditure, and Cash
to measure real US-GAAP tag fragmentation across every public U.S. filer.

Requires SEC_CONTACT in environment or builds/databricks-blueprints/.env.
Never hardcode an email address in code or git.
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
SPRINT_DIR = SCRIPT_DIR.parent
REPO_ROOT = SPRINT_DIR.parent
ENV_PATH = REPO_ROOT / ".env"
LANDING_DIR = REPO_ROOT / "data" / "sec_xbrl_landing"
APP_DATA_PATH = SPRINT_DIR / "app" / "public" / "data" / "sec_xbrl_data.json"

# Strict SEC EDGAR rate-limit cushion (max 10 req/s allowed; we stay <= 4 req/s)
SLEEP_SECONDS = 0.25

# Candidate US-GAAP tags in deterministic semantic-resolution priority order.
# Priority puts the broadest consolidated top-line / cash-flow / balance-sheet tags first
# so filers reporting multiple tags for the same concept are reconciled cleanly once.
CONCEPTS = {
    "revenue": {
        "label": "Revenue",
        "frame_type": "duration",
        "naive_tag": "Revenues",
        "description": "Quarterly top-line revenue across public filers (US-GAAP flow tags).",
        "tags": [
            "RevenueFromContractWithCustomerExcludingAssessedTax",
            "RevenueFromContractWithCustomerIncludingAssessedTax",
            "Revenues",
            "RevenuesNetOfInterestExpense",
            "SalesRevenueNet",
            "RegulatedAndUnregulatedOperatingRevenue",
            "InterestAndDividendIncomeOperating",
            "SalesRevenueGoodsNet",
            "SalesRevenueServicesNet",
            "OperatingLeasesIncomeStatementLeaseRevenue",
            "ElectricUtilityRevenue",
            "OilAndGasRevenue",
            "RealEstateRevenueNet",
            "HealthCareOrganizationRevenue",
            "FinancialServicesRevenue",
            "InterestIncomeExpenseNet",
        ],
    },
    "capex": {
        "label": "Capital Expenditure",
        "frame_type": "duration",
        "naive_tag": "PaymentsToAcquirePropertyPlantAndEquipment",
        "description": "Quarterly capital expenditures (US-GAAP investing cash outflow tags).",
        "tags": [
            "PaymentsToAcquirePropertyPlantAndEquipment",
            "PaymentsToAcquireProductiveAssets",
            "PaymentsToAcquirePropertyPlantAndEquipmentAndIntangibleAssets",
            "PaymentsToAcquireOilAndGasPropertyAndEquipment",
            "PaymentsToAcquireMachineryAndEquipment",
            "PaymentsToAcquireRealEstate",
            "PaymentsForCapitalImprovements",
            "PaymentsToAcquireOtherPropertyPlantAndEquipment",
            "PaymentsToDevelopSoftware",
        ],
    },
    "cash": {
        "label": "Cash & Equivalents",
        "frame_type": "instant",
        "naive_tag": "CashAndCashEquivalentsAtCarryingValue",
        "description": "Quarter-end cash and cash equivalents (US-GAAP balance sheet instant tags).",
        "tags": [
            "CashAndCashEquivalentsAtCarryingValue",
            "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
            "CashAndDueFromBanks",
            "CashAndBalancesDueFromDepositoryInstitutions",
            "Cash",
            "CashEquivalentsAtCarryingValue",
            "CashAndCashEquivalentsAtCarryingValueIncludingDiscontinuedOperations",
            "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsIncludingDisposalGroupAndDiscontinuedOperations",
        ],
    },
}

CANDIDATE_QUARTERS = [
    "CY2026Q1", "CY2025Q1", "CY2026Q3", "CY2026Q2",
]


def load_contact() -> str:
    contact = os.environ.get("SEC_CONTACT", "").strip()
    if not contact and ENV_PATH.exists():
        for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            if k.strip() == "SEC_CONTACT":
                contact = v.strip().strip('"').strip("'")
                break
    if not contact or "@" not in contact:
        raise SystemExit(
            "Set SEC_CONTACT in builds/databricks-blueprints/.env to a real email you control. "
            "SEC EDGAR requires a contact User-Agent."
        )
    return contact


def fetch_json(url: str, headers: dict[str, str]) -> dict | None:
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        if err.code == 404:
            return None
        raise RuntimeError(f"HTTP {err.code} for {url}: {err.reason}") from err


def pick_latest_rich_quarter(headers: dict[str, str]) -> str:
    """Pick the most recent quarter where BOTH Revenue AND standalone CapEx have >= 1,500 filers.
    Note: Q2/Q3 10-Q cash flow statements are reported YTD (6m/9m), so standalone Q3 CapEx frames
    only have ~200 filers, whereas Q1 (where 3m YTD == Q1) covers all filers cleanly across all 3 concepts.
    """
    rev_tag = "RevenueFromContractWithCustomerExcludingAssessedTax"
    cap_tag = "PaymentsToAcquirePropertyPlantAndEquipment"
    for q in CANDIDATE_QUARTERS:
        time.sleep(SLEEP_SECONDS)
        r_pay = fetch_json(f"https://data.sec.gov/api/xbrl/frames/us-gaap/{rev_tag}/USD/{q}.json", headers)
        r_cnt = len(r_pay.get("data", [])) if r_pay else 0
        time.sleep(SLEEP_SECONDS)
        c_pay = fetch_json(f"https://data.sec.gov/api/xbrl/frames/us-gaap/{cap_tag}/USD/{q}.json", headers)
        c_cnt = len(c_pay.get("data", [])) if c_pay else 0
        print(f"[PROBE] {q}: rev={r_cnt:,} filers, capex={c_cnt:,} filers", flush=True)
        if r_cnt >= 1500 and c_cnt >= 1500:
            return q
    raise RuntimeError("Could not find a rich completed SEC XBRL quarter covering both Revenue and CapEx.")


def main() -> int:
    contact = load_contact()
    headers = {
        "User-Agent": f"databricks-blueprints/1.0 ({contact})",
        "Accept": "application/json",
    }

    LANDING_DIR.mkdir(parents=True, exist_ok=True)
    APP_DATA_PATH.parent.mkdir(parents=True, exist_ok=True)

    fetch_stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    period = pick_latest_rich_quarter(headers)
    print(f"\n[SELECTED QUARTER] {period} (fetch stamp: {fetch_stamp})\n", flush=True)

    out_concepts: dict[str, dict] = {}
    manifest_files: list[dict] = []

    for concept_id, spec in CONCEPTS.items():
        suffix = "I" if spec["frame_type"] == "instant" else ""
        frame_period = f"{period}{suffix}"
        naive_tag = spec["naive_tag"]
        priority_tags = spec["tags"]

        raw_by_tag: dict[str, list[dict]] = {}
        tag_labels: dict[str, str] = {}

        for tag in priority_tags:
            url = f"https://data.sec.gov/api/xbrl/frames/us-gaap/{tag}/USD/{frame_period}.json"
            time.sleep(SLEEP_SECONDS)
            payload = fetch_json(url, headers)
            if not payload or not payload.get("data"):
                continue

            # Persist immutable raw landing file with UTC timestamp in filename.
            # Keep filename safe under Windows MAX_PATH (some US-GAAP tags exceed 100 chars).
            safe_tag = tag if len(tag) <= 44 else f"{tag[:35]}_{hashlib.sha1(tag.encode()).hexdigest()[:8]}"
            fname = f"sec_{concept_id}_{safe_tag}_{frame_period}_{fetch_stamp}.json"
            (LANDING_DIR / fname).write_text(json.dumps(payload), encoding="utf-8")
            manifest_files.append({
                "concept": concept_id,
                "tag": tag,
                "framePeriod": frame_period,
                "file": fname,
                "rowCount": len(payload["data"]),
            })

            rows = []
            for row in payload["data"]:
                val = row.get("val")
                cik = row.get("cik")
                if val is None or cik is None:
                    continue
                # Keep non-negative values for top-line/capex/cash sanity, preserve raw sign info separately if needed
                clean_entity = " ".join(str(row.get("entityName", "")).replace("\u00a0", " ").split())
                rows.append({
                    "cik": str(int(cik)).zfill(10),
                    "entity": clean_entity,
                    "val": float(val),
                    "accn": str(row.get("accn", "")),
                    "loc": str(row.get("loc", "")),
                    "end": str(row.get("end", "")),
                    "start": str(row.get("start", "")),
                })

            if rows:
                raw_by_tag[tag] = rows
                tag_labels[tag] = str(payload.get("label") or tag)
                print(f"  [{concept_id}] {tag}: {len(rows):,} filers", flush=True)

        # Build per-filer map across all active tags (detecting overlap / multi-tag filers!)
        filers_map: dict[str, dict] = {}
        for rank, tag in enumerate(priority_tags):
            if tag not in raw_by_tag:
                continue
            for r in raw_by_tag[tag]:
                cik = r["cik"]
                entry = filers_map.setdefault(cik, {
                    "cik": cik,
                    "entity": r["entity"],
                    "loc": r["loc"],
                    "tags": [],
                })
                entry["tags"].append({
                    "tag": tag,
                    "rank": rank,
                    "val": r["val"],
                    "accn": r["accn"],
                    "end": r["end"],
                })

        # Reconcile: each filer gets ONE governed primary tag by priority order
        # (and we explicitly flag filers who reported >1 tag, AND those missed by naive_tag!)
        reconciled_filers: list[dict] = []
        primary_tag_stats: dict[str, dict] = {}
        raw_tag_stats: dict[str, dict] = {}

        for tag, rows in raw_by_tag.items():
            pos_total = sum(max(0.0, r["val"]) for r in rows)
            raw_tag_stats[tag] = {
                "tag": tag,
                "label": tag_labels.get(tag, tag),
                "rawFilerCount": len(rows),
                "rawTotalUsd": round(pos_total, 2),
            }

        naive_ciks = {r["cik"]: r["val"] for r in raw_by_tag.get(naive_tag, [])}
        multi_tag_count = 0
        total_reconciled_usd = 0.0
        naive_total_usd = sum(max(0.0, v) for v in naive_ciks.values())
        unreconciled_union_usd = sum(rst["rawTotalUsd"] for rst in raw_tag_stats.values())

        for cik, info in filers_map.items():
            tags_sorted = sorted(info["tags"], key=lambda x: x["rank"])
            chosen = tags_sorted[0]
            if len(tags_sorted) > 1:
                multi_tag_count += 1

            chosen_val = max(0.0, chosen["val"])
            total_reconciled_usd += chosen_val

            st = primary_tag_stats.setdefault(chosen["tag"], {
                "tag": chosen["tag"],
                "label": tag_labels.get(chosen["tag"], chosen["tag"]),
                "reconciledFilerCount": 0,
                "reconciledTotalUsd": 0.0,
            })
            st["reconciledFilerCount"] += 1
            st["reconciledTotalUsd"] += chosen_val

            in_naive = cik in naive_ciks
            naive_val = max(0.0, naive_ciks[cik]) if in_naive else 0.0

            reconciled_filers.append({
                "cik": cik,
                "entity": info["entity"],
                "loc": info["loc"],
                "primaryTag": chosen["tag"],
                "reconciledUsd": round(chosen_val, 2),
                "inNaive": in_naive,
                "naiveUsd": round(naive_val, 2),
                "tagCount": len(tags_sorted),
                "allTags": [{"tag": t["tag"], "usd": round(t["val"], 2)} for t in tags_sorted],
            })

        # Sort tag breakdown by reconciled filer count descending
        tag_breakdown = []
        for tag, rst in raw_tag_stats.items():
            pst = primary_tag_stats.get(tag, {"reconciledFilerCount": 0, "reconciledTotalUsd": 0.0})
            rec_filers = pst["reconciledFilerCount"]
            rec_usd = pst["reconciledTotalUsd"]
            tag_breakdown.append({
                "tag": tag,
                "label": rst["label"],
                "isNaiveTag": tag == naive_tag,
                "rawFilerCount": rst["rawFilerCount"],
                "rawTotalUsd": round(rst["rawTotalUsd"], 2),
                "reconciledFilerCount": rec_filers,
                "reconciledTotalUsd": round(rec_usd, 2),
                "filerSharePct": round(100.0 * rec_filers / len(reconciled_filers), 2) if reconciled_filers else 0.0,
                "dollarSharePct": round(100.0 * rec_usd / total_reconciled_usd, 2) if total_reconciled_usd > 0 else 0.0,
            })
        tag_breakdown.sort(key=lambda x: (-x["reconciledFilerCount"], -x["reconciledTotalUsd"]))

        top_tag = tag_breakdown[0] if tag_breakdown else None
        missed_filers = sum(1 for f in reconciled_filers if not f["inNaive"])
        missed_filer_pct = round(100.0 * missed_filers / len(reconciled_filers), 1) if reconciled_filers else 0.0
        missed_usd = max(0.0, total_reconciled_usd - naive_total_usd)
        missed_usd_pct = round(100.0 * missed_usd / total_reconciled_usd, 1) if total_reconciled_usd > 0 else 0.0
        overcount_usd = max(0.0, unreconciled_union_usd - total_reconciled_usd)
        overcount_usd_pct = round(100.0 * overcount_usd / total_reconciled_usd, 1) if total_reconciled_usd > 0 else 0.0

        # Keep top 500 filers by reconciled USD for fast, snappy browser search/inspection
        # (plus aggregate stats cover 100% of all filers in the quarter!)
        reconciled_filers.sort(key=lambda x: -x["reconciledUsd"])

        out_concepts[concept_id] = {
            "id": concept_id,
            "label": spec["label"],
            "description": spec["description"],
            "frameType": spec["frame_type"],
            "framePeriod": frame_period,
            "naiveTag": naive_tag,
            "summary": {
                "distinctActiveTags": len(raw_by_tag),
                "totalUniqueFilers": len(reconciled_filers),
                "multiTagFilers": multi_tag_count,
                "multiTagPct": round(100.0 * multi_tag_count / len(reconciled_filers), 1) if reconciled_filers else 0.0,
                "topTag": top_tag["tag"] if top_tag else "",
                "topTagFilerSharePct": round(top_tag["filerSharePct"], 1) if top_tag else 0.0,
                "naiveFilerCount": len(naive_ciks),
                "missedFilerCount": missed_filers,
                "missedFilerPct": missed_filer_pct,
                "naiveTotalUsd": round(naive_total_usd, 2),
                "reconciledTotalUsd": round(total_reconciled_usd, 2),
                "unreconciledUnionUsd": round(unreconciled_union_usd, 2),
                "missedUsd": round(missed_usd, 2),
                "missedUsdPct": missed_usd_pct,
                "overcountUsd": round(overcount_usd, 2),
                "overcountUsdPct": overcount_usd_pct,
            },
            "tags": tag_breakdown,
            "topFilers": reconciled_filers[:600],
        }

    bundle = {
        "source": "U.S. Securities and Exchange Commission (SEC EDGAR XBRL Frames API)",
        "period": period,
        "fetchedAtUtc": fetch_stamp,
        "manifestFileCount": len(manifest_files),
        "concepts": out_concepts,
    }
    APP_DATA_PATH.write_text(json.dumps(bundle, indent=2), encoding="utf-8")
    (LANDING_DIR / f"_manifest_{period}_{fetch_stamp}.json").write_text(
        json.dumps({"period": period, "fetchedAtUtc": fetch_stamp, "files": manifest_files}, indent=2),
        encoding="utf-8",
    )

    print("\n================ VERIFIED SEC EDGAR FINDINGS ================")
    print(f"Period: {period} | Raw files landed: {len(manifest_files)}")
    for cid, c in out_concepts.items():
        s = c["summary"]
        print(f"\n--- {c['label'].upper()} ({c['framePeriod']}) ---")
        print(f"  Active US-GAAP tags found : {s['distinctActiveTags']}")
        print(f"  Total unique filers       : {s['totalUniqueFilers']:,}")
        print(f"  Multi-tag filers (overlap): {s['multiTagFilers']:,} ({s['multiTagPct']}%)")
        print(f"  Top tag                   : {s['topTag']} ({s['topTagFilerSharePct']}% of filers)")
        print(f"  Naive tag ({c['naiveTag']}): {s['naiveFilerCount']:,} filers | ${s['naiveTotalUsd']/1e9:,.1f}B")
        print(f"  Reconciled total          : {s['totalUniqueFilers']:,} filers | ${s['reconciledTotalUsd']/1e9:,.1f}B")
        print(f"  MISSED by naive query     : {s['missedFilerCount']:,} filers ({s['missedFilerPct']}%) | ${s['missedUsd']/1e9:,.1f}B ({s['missedUsdPct']}%)")
        print(f"  OVERCOUNT by naive UNION  : +${s['overcountUsd']/1e9:,.1f}B (+{s['overcountUsdPct']}%) -> ${s['unreconciledUnionUsd']/1e9:,.1f}B")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
