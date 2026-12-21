#!/usr/bin/env python3
"""
Fetch settled Kalshi markets: the final traded price, and what actually happened.

THE QUESTION THIS SERVES

When a prediction market resolves, how often does the last traded price disagree
with the outcome, and by how much? A market that closed at $0.20 on something
that resolved YES was wrong by 80 cents at the moment trading stopped.

That is not hypothetical. The first three settled markets returned on
2026-12-21 included exactly that: result "yes", last price 0.2000.

READ ONLY, AND NO CREDENTIALS

This hits one public GET endpoint:

    api.elections.kalshi.com/trade-api/v2/markets?status=settled

Verified 2026-12-21: it returns 200 unauthenticated. No API key is needed, so
the Kalshi credentials sitting in another project's .env are not a dependency
and are deliberately not read here.

**No orders. No trading. No write calls of any kind.** This script cannot place
a trade because it never sends anything but GET.

NOT THE DEMO SANDBOX, ON PURPOSE

An earlier version of the sprint brief said to start on demo-api.kalshi.co.
Antigravity caught it. The demo serves synthetic test markets with no real
liquidity and no real price convergence, which makes it useless for the only
question here: a price nobody traded cannot meaningfully disagree with its own
outcome. It also breaks the standing rule that data you generated yourself
cannot surprise you.

OUTPUT

Newline-delimited JSON, one market per line, split across page files in the
landing directory. That shape is what Databricks Auto Loader reads natively,
and the Sprint 3 pipeline is built on Auto Loader plus
trigger(availableNow=True), which was verified to work on Free Edition
Serverless while continuous streaming was not.

This script computes nothing. Deriving convergence is the pipeline's job, and
keeping raw separate from derived is the whole point of a bronze layer.

Usage:
    python fetch_kalshi.py                  # 500 markets, the default sample
    python fetch_kalshi.py --limit 5000
    python fetch_kalshi.py --all            # everything, slow
    python fetch_kalshi.py --dry-run        # one page, print, write nothing
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
SPRINT_DIR = SCRIPT_DIR.parent
REPO_ROOT = SPRINT_DIR.parent
LANDING_DIR = REPO_ROOT / "data" / "kalshi_settled_landing"

BASE = "https://api.elections.kalshi.com/trade-api/v2/markets"
PAGE_SIZE = 200          # API maximum is 1000; 200 keeps responses small and polite
SLEEP_SECONDS = 0.30     # ~3 req/s. No published limit on this endpoint, so be modest.
TIMEOUT = 30
MAX_RETRIES = 3

# A real contact string, not a browser impersonation. Kalshi does not require
# one, but a script that identifies itself is easier for them to allow than one
# that pretends to be Chrome.
USER_AGENT = "databricks-blueprints/sprint-03 (public settled-market research; read-only)"


def get_json(url: str) -> dict:
    """GET with retry on transient failure. GET only, by construction."""
    last_err: Exception | None = None
    for attempt in range(MAX_RETRIES):
        req = urllib.request.Request(
            url, method="GET",
            headers={"Accept": "application/json", "User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            # 4xx other than 429 will not fix itself on retry.
            if err.code != 429 and 400 <= err.code < 500:
                raise RuntimeError(f"HTTP {err.code} on {url}: "
                                   f"{err.read().decode('utf-8', 'ignore')[:200]}") from err
            last_err = err
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as err:
            last_err = err
        wait = 2 ** attempt
        print(f"    retry {attempt + 1}/{MAX_RETRIES} in {wait}s ({type(last_err).__name__})",
              file=sys.stderr)
        time.sleep(wait)
    raise RuntimeError(f"gave up after {MAX_RETRIES} attempts: {last_err}")


def family(ticker: str) -> str:
    """Kalshi tickers are FAMILY-SERIES-STRIKE. The first segment is the product."""
    return (ticker or "?").split("-")[0]


# Walking backwards through close time is the only way to get a corpus that is
# not one product.
#
# Found the hard way on 2026-12-21: a plain `status=settled` fetch of 1,000
# markets returned 1,000 rows from a single family, KXMVECROSSCATEGORY, because
# the endpoint orders by recency and that product settles constantly. The
# disagreement rate looked like a finding about prediction markets. It was a
# finding about one multi-leg product, and publishing it would have been wrong
# in a way a Kalshi trader would have corrected in the comments.
#
# These windows reach WTI, Spotify, DOGE, NASDAQ100, gold, app rankings and more.
TIME_WINDOWS = [1766000000, 1758000000, 1750000000, 1742000000,
                1734000000, 1730000000, 1722000000, 1714000000]

# Pages to take from each window before moving to the next.
#
# Rotating on a fixed count rather than waiting for a cursor to run out is the
# whole fix. KXMVECROSSCATEGORY alone has thousands of settled markets, so
# cursor-paging never leaves it: a 1,600-row fetch came back 100% one family
# even with the windows defined, because the first window never exhausted.
PAGES_PER_WINDOW = 2


def fetch(limit: int | None, dry_run: bool) -> int:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    cursor, page, total = None, 0, 0
    disagreements = 0
    families: dict[str, list[int]] = {}   # family -> [count, wrong_side]
    # Rotating max_close_ts windows overlap, so the same settled market can
    # appear in two of them. The first run produced 303 duplicates out of
    # 1,600 rows, 18.9%, and nothing noticed because the row count looked fine.
    # Dedupe on ticker, which is the actual identity of a market.
    seen_tickers: set[str] = set()
    duplicates = 0
    windows = list(TIME_WINDOWS)
    window = None
    pages_here = 0

    if not dry_run:
        LANDING_DIR.mkdir(parents=True, exist_ok=True)

    while True:
        params = {"status": "settled", "limit": PAGE_SIZE}
        if cursor:
            params["cursor"] = cursor
        elif window is not None:
            params["max_close_ts"] = window
        payload = get_json(f"{BASE}?{urllib.parse.urlencode(params)}")

        markets = payload.get("markets") or []
        if not markets:
            # This window is exhausted. Step further back in time rather than stop,
            # which is what keeps the corpus from being a single product.
            if windows:
                window, cursor, pages_here = windows.pop(0), None, 0
                continue
            break
        page += 1

        fresh = []
        for m in markets:
            t = m.get("ticker")
            if t in seen_tickers:
                duplicates += 1
                continue
            seen_tickers.add(t)
            fresh.append(m)
        markets = fresh
        if not markets:
            if windows:
                window, cursor, pages_here = windows.pop(0), None, 0
                continue
            break

        if not dry_run:
            out = LANDING_DIR / f"settled_{stamp}_p{page:04d}.jsonl"
            with out.open("w", encoding="utf-8") as fh:
                for m in markets:
                    # Stamp fetch time onto every row. SEC taught us this the hard
                    # way: when a source restates, you need to know when you looked.
                    m["_fetchedAtUtc"] = stamp
                    fh.write(json.dumps(m, ensure_ascii=False) + "\n")

        # Count the thing the sprint exists to measure, purely as a progress
        # signal. The real calculation belongs in the pipeline, not here.
        for m in markets:
            res, px = m.get("result"), m.get("last_price_dollars")
            # Score only contracts that traded. 56.2% of settled markets in the
            # first corpus had volume_fp = 0 and last_price = 0.0000. An untraded
            # contract that settles "yes" looks wrong to a naive check, but there
            # was never an opinion to be wrong: that artifact alone produced a
            # bogus 54.7% headline before it was caught.
            try:
                traded = float(m.get("volume_fp") or 0) > 0
            except (TypeError, ValueError):
                traded = False
            if not traded:
                continue
            if res in ("yes", "no") and px is not None:
                try:
                    p = float(px)
                except (TypeError, ValueError):
                    continue
                f = family(m.get("ticker", ""))
                rec = families.setdefault(f, [0, 0])
                rec[0] += 1
                if (res == "yes" and p < 0.5) or (res == "no" and p > 0.5):
                    disagreements += 1
                    rec[1] += 1

        total += len(markets)
        print(f"  page {page:>3}  +{len(markets):>4}  total {total:>6}  "
              f"disagreed-at-close {disagreements}")

        if dry_run:
            print("\n  dry run, nothing written. Sample:")
            for m in markets[:3]:
                print(f"    {str(m.get('ticker'))[:36]:38} result={m.get('result'):4} "
                      f"last={m.get('last_price_dollars')}")
            return 0

        if limit and total >= limit:
            break

        pages_here += 1
        cursor = payload.get("cursor")
        # Move on when this window has given its share, or has nothing left.
        if pages_here >= PAGES_PER_WINDOW or not cursor:
            if not windows:
                break
            window, cursor, pages_here = windows.pop(0), None, 0
        time.sleep(SLEEP_SECONDS)

    pct = (100.0 * disagreements / total) if total else 0.0
    print(f"\n  {total} settled markets into {LANDING_DIR}")
    print(f"  {duplicates} cross-window duplicates dropped")
    print(f"  {disagreements} TRADED contracts closed on the wrong side of 0.50 ({pct:.1f}%)")
    print("  Untraded contracts are excluded. They have no price to be wrong about.")
    print(f"\n  {len(families)} market families. Top by volume:")
    for f, (n, bad) in sorted(families.items(), key=lambda kv: -kv[1][0])[:10]:
        print(f"    {f[:30]:32}{n:>6}{bad:>8}{100 * bad / n:>7.1f}%")

    # Guard. A single-family corpus produces a rate that reads like a general
    # finding and is not one. Say so loudly rather than let it reach a post.
    if families:
        top_share = max(n for n, _ in families.values()) / total
        if len(families) < 5 or top_share > 0.60:
            print("\n  WARNING: this corpus is dominated by one product family.")
            print("  Any headline rate from it describes that product, not prediction")
            print("  markets. Widen TIME_WINDOWS before quoting a number publicly.")

    print("\n  Counts above are a progress signal. The pipeline does the real measurement.")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--limit", type=int, default=500, help="stop after N markets")
    g.add_argument("--all", action="store_true", help="fetch every settled market")
    ap.add_argument("--dry-run", action="store_true", help="one page, print, write nothing")
    args = ap.parse_args()
    try:
        return fetch(None if args.all else args.limit, args.dry_run)
    except RuntimeError as exc:
        print(f"[ERR] {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
