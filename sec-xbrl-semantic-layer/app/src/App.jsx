import React, { useEffect, useMemo, useState } from 'react';
import {
  Database,
  Search,
  CheckCircle2,
  AlertTriangle,
  Layers,
  X,
  Copy,
  Check,
  ExternalLink,
  ShieldCheck,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react';

const UC_SQL = `-- Unity Catalog Metric View: workspace.sec_xbrl.mv_sec_financial_metrics
-- Reconciles fragmented US-GAAP XBRL tags across every public SEC filer once.

CREATE OR REPLACE VIEW workspace.sec_xbrl.mv_sec_financial_metrics
WITH METRICS
LANGUAGE YAML
AS $$
version: 1.1
comment: >
  Governed semantic metrics reconciling fragmented US-GAAP XBRL tags across
  public SEC EDGAR filers (Revenue, Capital Expenditure, Cash and Equivalents).
source: workspace.sec_xbrl.gold_sec_reconciled_filers

dimensions:
  - name: Concept
    expr: concept_id
  - name: Frame Period
    expr: frame_period
  - name: Primary US-GAAP Tag
    expr: primary_tag
  - name: Entity Name
    expr: entity
  - name: CIK
    expr: cik
  - name: Captured By Naive Tag
    expr: in_naive_tag

measures:
  - name: Unique Filers
    expr: COUNT(DISTINCT cik)
  - name: Reconciled Total ($B)
    expr: SUM(reconciled_usd) / 1e9
  - name: Naive Single-Tag Total ($B)
    expr: SUM(naive_usd) / 1e9
  - name: Missed Dollars ($B)
    expr: (SUM(reconciled_usd) - SUM(naive_usd)) / 1e9
  - name: Missed Dollar Share %
    expr: >
      100.0 * (SUM(reconciled_usd) - SUM(naive_usd))
      / NULLIF(SUM(reconciled_usd), 0)
  - name: Missed Filer Share %
    expr: >
      100.0 * SUM(CASE WHEN NOT in_naive_tag THEN 1 ELSE 0 END)
      / NULLIF(COUNT(*), 0)
  - name: Multi-Tag Overlap Filers
    expr: SUM(CASE WHEN is_multi_tag THEN 1 ELSE 0 END)
$$;`;

function fmtUsd(usd) {
  const abs = Math.abs(usd || 0);
  if (abs >= 1e12) return `$${(usd / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `$${(usd / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `$${(usd / 1e6).toFixed(1)}M`;
  return `$${Number(usd || 0).toLocaleString()}`;
}

function fmtUsdExactBn(usd) {
  return `$${(Number(usd || 0) / 1e9).toLocaleString(undefined, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}B`;
}

function shortTag(tag) {
  if (!tag || tag.length <= 54) return tag;
  return `${tag.slice(0, 51)}...`;
}

export default function App() {
  const [bundle, setBundle] = useState(null);
  const [error, setError] = useState(null);
  const [conceptId, setConceptId] = useState('revenue');
  const [semanticOn, setSemanticOn] = useState(true);
  const [queryMode, setQueryMode] = useState('governed'); // 'naive' | 'union' | 'governed'
  const [filterMode, setFilterMode] = useState('missed'); // 'all' | 'missed' | 'multi'
  const [search, setSearch] = useState('');
  const [selectedFiler, setSelectedFiler] = useState(null);
  const [sqlOpen, setSqlOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch('./data/sec_xbrl_data.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} loading SEC XBRL data`);
        return res.json();
      })
      .then((json) => {
        setBundle(json);
      })
      .catch((err) => setError(err.message));
  }, []);

  const concept = bundle?.concepts?.[conceptId] || null;

  useEffect(() => {
    if (!concept) return;
    const firstMissed = concept.topFilers.find((f) => !f.inNaive) || concept.topFilers[0] || null;
    setSelectedFiler(firstMissed);
  }, [conceptId, bundle]);

  const handleToggleSemantic = () => {
    const next = !semanticOn;
    setSemanticOn(next);
    setQueryMode(next ? 'governed' : 'naive');
  };

  const handleSelectMode = (mode) => {
    setQueryMode(mode);
    setSemanticOn(mode === 'governed');
  };

  const filteredFilers = useMemo(() => {
    if (!concept) return [];
    const q = search.trim().toLowerCase();
    return concept.topFilers.filter((f) => {
      if (filterMode === 'missed' && f.inNaive) return false;
      if (filterMode === 'multi' && f.tagCount < 2) return false;
      if (!q) return true;
      return (
        f.entity.toLowerCase().includes(q) ||
        f.cik.includes(q) ||
        f.primaryTag.toLowerCase().includes(q) ||
        f.allTags.some((t) => t.tag.toLowerCase().includes(q))
      );
    });
  }, [concept, filterMode, search]);

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(UC_SQL);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-8">
        <div className="max-w-md border border-red-200 bg-white p-6">
          <div className="font-semibold text-red-700 mb-1">SEC XBRL data unavailable</div>
          <p className="text-sm text-stone-600">{error}</p>
        </div>
      </div>
    );
  }

  if (!bundle || !concept) {
    return (
      <div className="min-h-screen flex items-center justify-center p-8 text-sm text-stone-500">
        Loading real SEC EDGAR XBRL filings...
      </div>
    );
  }

  const s = concept.summary;
  const conceptOrder = ['revenue', 'capex', 'cash'];
  const activeTotalUsd =
    queryMode === 'naive'
      ? s.naiveTotalUsd
      : queryMode === 'union'
      ? s.unreconciledUnionUsd
      : s.reconciledTotalUsd;

  const activeFilerCount =
    queryMode === 'naive' ? s.naiveFilerCount : s.totalUniqueFilers;

  return (
    <div className="min-h-screen text-[#1C1917]">
      {/* Unified Frosted Glass Topbar */}
      <header className="glass-topbar sticky top-0 z-30">
        <div className="mx-auto max-w-[1120px] px-5 py-3 flex flex-nowrap items-center justify-between gap-4">
          <div className="font-label-ed shrink-0 text-[13px] font-bold uppercase tracking-[0.08em] text-[#0E2A47]">
            Databricks Blueprints
          </div>

          <nav className="nav-scroll font-label-ed flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto sm:justify-end text-[14.5px] font-normal">
            <a
              href="../"
              className="shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[#57534E] transition hover:bg-[#0E2A47]/10 hover:text-[#0E2A47]"
            >
              U.S. Grid Twin
            </a>
            <a
              href="./"
              className="shrink-0 whitespace-nowrap rounded-full bg-[#0E2A47] px-3.5 py-1.5 font-semibold text-[#FAF8F4]"
            >
              SEC XBRL Explorer
            </a>
            <a
              href="../market-settlement/"
              className="shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[#57534E] transition hover:bg-[#0E2A47]/10 hover:text-[#0E2A47]"
            >
              Market Settlement
            </a>
            <a
              href="../cms-pricing/"
              className="shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[#57534E] transition hover:bg-[#0E2A47]/10 hover:text-[#0E2A47]"
            >
              CMS Pricing
            </a>
            <a
              href="../macro-treasury/"
              className="shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[#57534E] transition hover:bg-[#0E2A47]/10 hover:text-[#0E2A47]"
            >
              Macro Treasury
            </a>
            <a
              href="https://github.com/Victor-Anirah/databricks-blueprints/tree/main/sec-xbrl-semantic-layer"
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-full px-3 py-1.5 text-[#57534E] transition hover:bg-[#0E2A47]/10 hover:text-[#0E2A47]"
            >
              GitHub
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href="./data/dropped_revenue_filers_cy2026q1.csv"
              download="dropped_revenue_filers_cy2026q1.csv"
              className="ml-1 inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border border-[#B45309]/30 bg-[#FEF3C7] px-3 py-1.5 text-[14px] font-semibold text-[#92400E] transition hover:bg-[#B45309] hover:text-white"
              title="Download all 2,528 U.S. public filers silently dropped by naive us-gaap:Revenues"
            >
              Download 2,528 Dropped CSV
            </a>
            <button
              type="button"
              onClick={() => setSqlOpen(true)}
              className="ml-1 inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border border-[#0E2A47]/20 bg-white px-3.5 py-1.5 text-[14px] font-semibold text-[#0E2A47] transition hover:bg-[#0E2A47] hover:text-white"
            >
              <Database className="h-3.5 w-3.5" />
              UC Metric SQL
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1120px] px-5 py-8 space-y-8">
        {/* Thesis + Concept Tabs */}
        <section className="pt-2">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <div className="font-label-ed text-[13px] font-semibold uppercase tracking-[0.12em] text-[#B45309]">
                Real SEC EDGAR XBRL Data · Period {concept.framePeriod} · Databricks Free Edition
              </div>
              <h1 className="font-serif-ed text-[30px] sm:text-[40px] font-bold leading-[1.16] tracking-normal text-[#0E2A47] mt-1.5 max-w-[900px]">
                Why the semantic layer decides what a number means.
              </h1>
              <p className="mt-2.5 text-[17.5px] leading-[1.6] max-w-[68ch] text-[#1C1917]">
                Public U.S. companies do not use one tag to report the same financial metric. Query one
                US-GAAP tag and you silently drop up to 59.7% of filers. Sum across related tags without a
                priority rule and nested balance-sheet and cash-flow tags get double-counted.
              </p>
            </div>

            {/* Concept switcher */}
            <div className="glass-card flex flex-wrap rounded-full p-1">
              {conceptOrder.map((cid) => {
                const c = bundle.concepts[cid];
                const active = cid === conceptId;
                return (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => setConceptId(cid)}
                    className={`rounded-full px-4 py-2 text-[15px] font-semibold transition ${
                      active
                        ? 'bg-[#0E2A47] text-white'
                        : 'text-[#44403C] hover:text-[#0E2A47]'
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Interactive Before / After Semantic Layer Demo */}
        <section className="glass-card rounded-2xl overflow-hidden">
          <div className="glass-subbar flex flex-wrap items-center justify-between gap-4 border-b border-[#0E2A47]/10 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <Layers className="h-4 w-4 text-[#0E2A47]" />
              <span className="font-label-ed text-[14px] font-bold uppercase tracking-[0.1em] text-[#141413]">
                Live Semantic Layer Comparison ({concept.label})
              </span>
            </div>

            <button
              type="button"
              onClick={handleToggleSemantic}
              className={`inline-flex items-center gap-2 border px-3.5 py-1.5 text-[14px] font-semibold transition ${
                semanticOn
                  ? 'border-[#0F4C3A] bg-[#ECFDF5] text-[#0F4C3A]'
                  : 'border-[#9A3412] bg-[#FEF2F2] text-[#9A3412]'
              }`}
            >
              {semanticOn ? (
                <ToggleRight className="h-4 w-4" />
              ) : (
                <ToggleLeft className="h-4 w-4" />
              )}
              <span>
                Unity Catalog Metric View: {semanticOn ? 'ON (Reconciled)' : 'OFF (Naive Single Tag)'}
              </span>
            </button>
          </div>

          {/* Active Readout Banner */}
          <div
            className={`px-6 py-5 border-b border-[#E5E0D5] transition-colors ${
              queryMode === 'governed'
                ? 'bg-[#0E2A47] text-white'
                : 'bg-[#FEF2F2] text-[#141413]'
            }`}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-6">
              <div>
                <div
                  className={`font-label-ed text-[13px] font-semibold uppercase tracking-[0.12em] ${
                    queryMode === 'governed' ? 'text-[#93C5FD]' : 'text-[#9A3412]'
                  }`}
                >
                  {queryMode === 'governed' && 'Governed Metric View Answer (Priority-Reconciled Gold)'}
                  {queryMode === 'naive' && `Naive Single-Tag Answer (WHERE tag = '${concept.naiveTag}')`}
                  {queryMode === 'union' && 'Unreconciled Multi-Tag Answer (WHERE tag IN (...) WITHOUT DEDUP)'}
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-4">
                  <span className="font-serif-ed text-[42px] sm:text-[52px] font-bold leading-none tracking-tight">
                    {fmtUsd(activeTotalUsd)}
                  </span>
                  <span
                    className={`font-label-ed text-[16px] font-medium ${
                      queryMode === 'governed' ? 'text-[#CBD5E1]' : 'text-[#57534E]'
                    }`}
                  >
                    across {activeFilerCount.toLocaleString()} public filers
                  </span>
                </div>
              </div>

              <div className="max-w-md text-[15px] leading-snug">
                {queryMode === 'governed' && (
                  <p className="text-[#E2E8F0]">
                    Every filer is counted exactly once using deterministic tag priority in{' '}
                    <span className="font-mono-ed text-white">workspace.sec_xbrl.mv_sec_financial_metrics</span>.
                  </p>
                )}
                {queryMode === 'naive' && (
                  <p className="text-[#7F1D1D] font-medium">
                    Silently misses <span className="font-bold">{s.missedFilerCount.toLocaleString()}</span>{' '}
                    filers ({s.missedFilerPct}%) and{' '}
                    <span className="font-bold">{fmtUsdExactBn(s.missedUsd)}</span> ({s.missedUsdPct}% of the market).
                  </p>
                )}
                {queryMode === 'union' && (
                  <p className="text-[#7F1D1D] font-medium">
                    Naive <span className="font-mono-ed">WHERE tag IN (...)</span> sums across nested and competing tags, double-counting{' '}
                    <span className="font-bold">{s.multiTagFilers.toLocaleString()}</span>{' '}
                    multi-tag filers ({s.multiTagPct}%) by{' '}
                    <span className="font-bold">+{fmtUsdExactBn(s.overcountUsd)}</span> (+{s.overcountUsdPct}%).
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* 3-Way Comparison Cards (clickable) */}
          <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E5E0D5]">
            <button
              type="button"
              onClick={() => handleSelectMode('naive')}
              className={`p-5 text-left transition ${
                queryMode === 'naive' ? 'bg-[#FEF2F2]/70 ring-2 ring-inset ring-[#B91C1C]' : 'hover:bg-[#FAF8F4]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-label-ed text-[13px] font-bold uppercase tracking-[0.1em] text-[#9A3412]">
                  1. Naive Single Tag (Under-Count)
                </span>
                <AlertTriangle className="h-4 w-4 text-[#B91C1C]" />
              </div>
              <div className="font-serif-ed text-[28px] font-bold text-[#141413] mt-2">
                {fmtUsdExactBn(s.naiveTotalUsd)}
              </div>
              <div className="font-label-ed text-[14px] text-[#9A3412] font-semibold mt-1">
                -{fmtUsdExactBn(s.missedUsd)} missed (-{s.missedUsdPct}%)
              </div>
              <p className="text-[14px] text-[#57534E] mt-2 leading-snug">
                Queries <span className="font-mono-ed">{shortTag(concept.naiveTag)}</span> alone. Drops{' '}
                {s.missedFilerCount.toLocaleString()} of {s.totalUniqueFilers.toLocaleString()} filers ({s.missedFilerPct}%).
              </p>
            </button>

            <button
              type="button"
              onClick={() => handleSelectMode('governed')}
              className={`p-5 text-left transition ${
                queryMode === 'governed' ? 'bg-[#ECFDF5]/60 ring-2 ring-inset ring-[#0F4C3A]' : 'hover:bg-[#FAF8F4]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-label-ed text-[13px] font-bold uppercase tracking-[0.1em] text-[#0F4C3A]">
                  2. Governed Metric View (Exact)
                </span>
                <CheckCircle2 className="h-4 w-4 text-[#0F4C3A]" />
              </div>
              <div className="font-serif-ed text-[28px] font-bold text-[#141413] mt-2">
                {fmtUsdExactBn(s.reconciledTotalUsd)}
              </div>
              <div className="font-label-ed text-[14px] text-[#0F4C3A] font-semibold mt-1">
                {s.totalUniqueFilers.toLocaleString()} unique filers · {s.distinctActiveTags} active tags
              </div>
              <p className="text-[14px] text-[#57534E] mt-2 leading-snug">
                Deduplicates on newest <span className="font-mono-ed">_source_file</span> and resolves one governed primary tag per filer.
              </p>
            </button>

            <button
              type="button"
              onClick={() => handleSelectMode('union')}
              className={`p-5 text-left transition ${
                queryMode === 'union' ? 'bg-[#FEF2F2]/70 ring-2 ring-inset ring-[#B91C1C]' : 'hover:bg-[#FAF8F4]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-label-ed text-[13px] font-bold uppercase tracking-[0.1em] text-[#9A3412]">
                  3. Unreconciled Multi-Tag (Over-Count)
                </span>
                <AlertTriangle className="h-4 w-4 text-[#B91C1C]" />
              </div>
              <div className="font-serif-ed text-[28px] font-bold text-[#141413] mt-2">
                {fmtUsdExactBn(s.unreconciledUnionUsd)}
              </div>
              <div className="font-label-ed text-[14px] text-[#9A3412] font-semibold mt-1">
                +{fmtUsdExactBn(s.overcountUsd)} nested/overlap (+{s.overcountUsdPct}%)
              </div>
              <p className="text-[14px] text-[#57534E] mt-2 leading-snug">
                Naive <span className="font-mono-ed">WHERE tag IN (...)</span> sum double-counts nested tags across{' '}
                {s.multiTagFilers.toLocaleString()} filers ({s.multiTagPct}%). Some tags (like restricted cash supersets) are nested by design.
              </p>
            </button>
          </div>
        </section>

        {/* Tag Fragmentation Breakdown */}
        <section className="glass-card rounded-2xl overflow-hidden">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E5E0D5] glass-subbar px-5 py-3.5">
            <div>
              <h3 className="font-serif-ed text-[26px] font-bold text-[#0E2A47]">
                How {s.totalUniqueFilers.toLocaleString()} filers split across {s.distinctActiveTags} active US-GAAP tags
              </h3>
              <p className="text-[14px] text-[#57534E]">
                Sorted by reconciled primary filer count. Raw count includes filers that reported multiple competing tags in {concept.framePeriod}.
              </p>
            </div>
            <span className="font-label-ed text-[13px] text-[#6B655B]">
              Source: SEC EDGAR Frames API ({concept.framePeriod})
            </span>
          </div>

          <div className="divide-y divide-[#ECE7DD]">
            {concept.tags.map((t) => (
              <div
                key={t.tag}
                className={`px-5 py-3.5 grid grid-cols-1 lg:grid-cols-12 items-center gap-3 ${
                  t.isNaiveTag ? 'bg-[#FFFBEB]/60' : ''
                }`}
              >
                <div className="lg:col-span-5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono-ed text-[14px] font-semibold text-[#141413] break-all">
                      {t.tag}
                    </span>
                    {t.isNaiveTag && (
                      <span className="font-label-ed text-[12.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]/40">
                        Naive Benchmark
                      </span>
                    )}
                  </div>
                  <div className="text-[13px] text-[#78716C] truncate mt-0.5">{t.label}</div>
                </div>

                <div className="lg:col-span-3">
                  <div className="h-3.5 w-full bg-[#ECE7DD]">
                    <div
                      className="h-full"
                      style={{
                        width: `${Math.max(1.5, Math.min(100, t.filerSharePct))}%`,
                        backgroundColor: t.isNaiveTag ? '#B45309' : '#0E2A47',
                      }}
                    />
                  </div>
                </div>

                <div className="lg:col-span-2 text-right font-mono-ed">
                  <div className="text-[15px] font-semibold text-[#141413]">
                    {t.reconciledFilerCount.toLocaleString()} filers
                  </div>
                  <div className="text-[13px] text-[#78716C]">
                    {t.filerSharePct.toFixed(1)}% ({t.rawFilerCount.toLocaleString()} raw)
                  </div>
                </div>

                <div className="lg:col-span-2 text-right font-mono-ed">
                  <div className="text-[15px] font-semibold text-[#141413]">
                    {fmtUsdExactBn(t.reconciledTotalUsd)}
                  </div>
                  <div className="text-[13px] text-[#78716C]">{t.dollarSharePct.toFixed(1)}% of total</div>
                </div>
              </div>
            ))}
          </div>
          {conceptId === 'capex' && (
            <div className="border-t border-[#E5E0D5] bg-[#FAF8F4] px-5 py-2.5 text-[13px] text-[#57534E]">
              Accounting note: <span className="font-mono-ed">CapitalExpendituresIncurredButNotYetPaid</span> is
              deliberately excluded because it is a non-cash supplemental accrual, not a cash investing outflow.
            </div>
          )}
        </section>

        {/* Filer Inspector */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 glass-card rounded-2xl overflow-hidden">
            <div className="border-b border-[#E5E0D5] glass-subbar px-5 py-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-serif-ed text-[21px] font-semibold text-[#141413]">
                  Inspect Real Public Filers
                </h3>
                <div className="flex border border-[#C8C0B2] bg-white p-0.5 text-[13px] font-semibold">
                  {[
                    { id: 'missed', label: 'Missed by Naive' },
                    { id: 'multi', label: 'Multi-Tag (2+)' },
                    { id: 'all', label: 'All Top 600' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFilterMode(opt.id)}
                      className={`px-2.5 py-1 transition ${
                        filterMode === opt.id
                          ? 'bg-[#141413] text-white'
                          : 'text-[#57534E] hover:text-[#141413]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative">
                <Search className="h-4 w-4 text-[#78716C] absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search entity name, CIK, or US-GAAP tag..."
                  className="w-full border border-[#C8C0B2] bg-white py-2 pl-9 pr-3 text-[15px] text-[#141413] outline-none focus:border-[#0E2A47]"
                />
              </div>
            </div>

            <div className="max-h-[430px] overflow-y-auto divide-y divide-[#ECE7DD]">
              {filteredFilers.slice(0, 80).map((f) => {
                const active = selectedFiler?.cik === f.cik;
                return (
                  <button
                    key={f.cik}
                    type="button"
                    onClick={() => setSelectedFiler(f)}
                    className={`w-full px-5 py-3 text-left flex items-center justify-between gap-4 transition ${
                      active ? 'bg-[#0E2A47] text-white' : 'hover:bg-[#FAF8F4]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[15px] font-semibold truncate">{f.entity}</div>
                      <div
                        className={`font-label-ed text-[13px] truncate mt-0.5 ${
                          active ? 'text-[#CBD5E1]' : 'text-[#78716C]'
                        }`}
                      >
                        CIK {f.cik} · {shortTag(f.primaryTag)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono-ed text-[14px] font-bold">
                        {fmtUsd(f.reconciledUsd)}
                      </div>
                      <div className="flex items-center justify-end gap-1.5 mt-0.5">
                        {!f.inNaive && (
                          <span
                            className={`font-label-ed text-[12.5px] font-bold uppercase px-1.5 py-0.5 ${
                              active ? 'bg-[#9A3412] text-white' : 'bg-[#FEF2F2] text-[#9A3412]'
                            }`}
                          >
                            Missed
                          </span>
                        )}
                        {f.tagCount > 1 && (
                          <span
                            className={`font-label-ed text-[12.5px] font-bold uppercase px-1.5 py-0.5 ${
                              active ? 'bg-white/20 text-white' : 'bg-[#EFF6FF] text-[#1E40AF]'
                            }`}
                          >
                            {f.tagCount} tags
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
              {filteredFilers.length === 0 && (
                <div className="p-8 text-center text-[15px] text-[#78716C]">
                  No filers match that filter.
                </div>
              )}
            </div>
          </div>

          {/* Selected Filer Detail Card */}
          <div className="lg:col-span-5 glass-card rounded-2xl overflow-hidden">
            <div className="border-b border-[#E5E0D5] glass-subbar px-5 py-3.5">
              <div className="font-label-ed text-[13px] font-semibold uppercase tracking-[0.1em] text-[#6B655B]">
                Filer Tag Audit ({concept.framePeriod})
              </div>
            </div>
            {selectedFiler ? (
              <div className="p-5 space-y-4">
                <div>
                  <h4 className="font-serif-ed text-[24px] font-semibold leading-tight text-[#141413]">
                    {selectedFiler.entity}
                  </h4>
                  <div className="font-label-ed text-[14px] text-[#78716C] mt-1">
                    CIK {selectedFiler.cik}
                    {selectedFiler.loc && selectedFiler.loc !== '-' ? ` · ${selectedFiler.loc}` : ''}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="border border-[#E5E0D5] bg-[#FAF8F4] p-3">
                    <div className="font-label-ed text-[12.5px] font-bold uppercase tracking-wider text-[#78716C]">
                      Naive Single Tag
                    </div>
                    <div
                      className={`font-serif-ed text-[20px] font-bold mt-1 ${
                        selectedFiler.inNaive ? 'text-[#141413]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {selectedFiler.inNaive ? fmtUsd(selectedFiler.naiveUsd) : '$0 (Missed)'}
                    </div>
                  </div>
                  <div className="border border-[#0F4C3A]/30 bg-[#ECFDF5]/60 p-3">
                    <div className="font-label-ed text-[12.5px] font-bold uppercase tracking-wider text-[#0F4C3A]">
                      Governed Metric View
                    </div>
                    <div className="font-serif-ed text-[20px] font-bold text-[#0F4C3A] mt-1">
                      {fmtUsd(selectedFiler.reconciledUsd)}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="font-label-ed text-[13px] font-bold uppercase tracking-[0.08em] text-[#6B655B] mb-2">
                    Actual US-GAAP Tags Filed ({selectedFiler.tagCount})
                  </div>
                  <div className="space-y-2">
                    {selectedFiler.allTags.map((t, idx) => (
                      <div
                        key={t.tag}
                        className={`border p-3 ${
                          idx === 0
                            ? 'border-[#0E2A47] bg-[#F8FAFC]'
                            : 'border-[#E5E0D5] bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-label-ed text-[13px] font-bold uppercase tracking-wider text-[#0E2A47]">
                            {idx === 0 ? 'Selected Primary Rule' : 'Secondary Overlap Tag'}
                          </span>
                          <span className="font-mono-ed text-[15px] font-bold text-[#141413]">
                            {fmtUsd(t.usd)}
                          </span>
                        </div>
                        <div className="font-mono-ed text-[13px] text-[#44403C] break-all mt-1">
                          us-gaap:{t.tag}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <p className="text-[14px] text-[#57534E] leading-relaxed border-t border-[#ECE7DD] pt-3">
                  {selectedFiler.inNaive
                    ? selectedFiler.tagCount > 1
                      ? 'This filer reported both the naive tag and an additional US-GAAP tag. An unreconciled multi-tag SUM would double-count this company.'
                      : 'This filer reported under the naive benchmark tag directly.'
                    : `A query filtering only on us-gaap:${concept.naiveTag} completely drops this filer. The governed Unity Catalog metric view resolves it via us-gaap:${selectedFiler.primaryTag}.`}
                </p>
              </div>
            ) : null}
          </div>
        </section>
      </main>

      <footer className="font-label-ed text-[14px] border-t border-[#D8D1C4] glass-subbar mt-12">
        <div className="font-label-ed mx-auto max-w-[1120px] px-5 py-5 flex flex-wrap items-center justify-between gap-3 text-[14px] text-[#57534E]">
          <div>
            Data: {bundle.source} · Window: <span className="font-label-ed">{bundle.period}</span> ·{' '}
            {bundle.manifestFileCount} raw XBRL frame files reconciled in Databricks Free Edition.
          </div>
          <div className="font-label-ed">Victor Anirah · github.com/Victor-Anirah/databricks-blueprints</div>
        </div>
      </footer>

      {/* Unity Catalog SQL Slide-Over Drawer */}
      {sqlOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]"
          onClick={() => setSqlOpen(false)}
        >
          <div
            className="w-full max-w-2xl h-full bg-white border-l border-[#D8D1C4] flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E5E0D5] glass-subbar px-6 py-4">
              <div className="flex items-center gap-3">
                <ShieldCheck className="h-5 w-5 text-[#0E2A47]" />
                <div>
                  <h3 className="font-serif-ed text-[20px] font-semibold text-[#141413]">
                    Unity Catalog Metric View
                  </h3>
                  <div className="font-label-ed text-[13px] text-[#6B655B]">
                    workspace.sec_xbrl.mv_sec_financial_metrics
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSqlOpen(false)}
                className="p-1.5 text-[#57534E] hover:text-[#141413]"
                aria-label="Close SQL drawer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 flex-1 overflow-y-auto space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-label-ed text-[14px] text-[#57534E]">
                  databricks/02_uc_metric_view.sql
                </span>
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="inline-flex items-center gap-1.5 border border-[#C8C0B2] px-3 py-1 text-[14px] font-semibold text-[#141413] hover:border-[#141413]"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-[#0F4C3A]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy SQL'}
                </button>
              </div>
              <pre className="bg-[#141413] text-[#F6F2EA] p-5 text-[14px] leading-relaxed font-mono-ed overflow-x-auto">
                {UC_SQL}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
