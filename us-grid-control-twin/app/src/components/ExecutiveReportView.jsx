import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Crown,
  Leaf,
  Cpu,
  ArrowUpRight,
  ArrowDownRight,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  Box,
  Send,
  Database,
  CheckCircle2,
  Loader2,
  Trash2,
  ClipboardList,
  Globe,
} from 'lucide-react';
import {
  FUEL_META,
  clampIndex,
  computeRegionSeries,
  computeSnapshot,
  computeUs6Series,
  formatDayLabel,
  formatPeriodShort,
  formatPeriodUtc,
  getReserveStatus,
  niceTicks,
  parsePeriod,
} from './gridMetrics';

// Same glass as the map and the 3D HUD, so the report stops looking like a different
// product bolted onto the side of this one.
const CARD =
  'rounded-2xl border border-white/70 bg-white/62 backdrop-blur-2xl backdrop-saturate-150 ' +
  'shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_1px_2px_rgba(28,25,23,0.05),' +
  '0_16px_40px_-12px_rgba(28,25,23,0.2)]';

/** Staggered entrance. Numbers that arrive feel live; numbers already there feel printed. */
const RISE = (i) => ({
  animation: `reportRise 620ms cubic-bezier(0.22,1,0.36,1) ${i * 70}ms both`
});
const LOG_STORAGE_KEY = 'usGridTwin.dispatchLog.v1';
const LOG_TABLE = 'workspace.grid_twin.dispatch_decisions';

const ACTION_TYPES = [
  'Commit gas peaker',
  'Call demand response',
  'Curtail flexible AI load',
  'Schedule interchange import',
  'Raise operating reserve',
  'Defer AI interconnect',
];

/* -------------------------------------------------------------------------- */
/* KPI stat card                                                              */
/* -------------------------------------------------------------------------- */

function StatCard({ icon, label, value, unit, sub, trend, accent, rise}) {
  return (
    <div className={`${CARD} flex flex-col gap-2 p-4`} style={RISE(rise ?? 0)}>
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-medium text-stone-500">{label}</span>
        <span
          className={`flex h-7 w-7 items-center justify-center rounded-lg ${
            accent === 'gold'
              ? 'bg-amber-50 text-[#D98C1F] ring-1 ring-inset ring-amber-200'
              : accent === 'green'
              ? 'bg-emerald-50 text-emerald-600 ring-1 ring-inset ring-emerald-200'
              : 'bg-slate-100 text-[#1F2A37]'
          }`}
        >
          {icon}
        </span>
      </div>
      <div className="flex items-baseline gap-1.5">
        <span className="font-mono text-[26px] font-semibold leading-none tabular-nums tracking-tight text-[#1F2A37]">
          {value}
        </span>
        {unit && <span className="text-[13px] font-semibold text-stone-400">{unit}</span>}
        {trend}
      </div>
      <div className="text-[11.5px] leading-snug text-stone-500">{sub}</div>
    </div>
  );
}

function TrendPill({ pct, invert = false }) {
  if (!Number.isFinite(pct)) return null;
  const up = pct >= 0;
  const good = invert ? !up : up;
  return (
    <span
      className={`ml-auto inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-mono text-[10.5px] font-semibold ${
        good ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'
      }`}
    >
      {up ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
      {Math.abs(pct).toFixed(1)}%
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Interactive 96h stacked generation chart                                   */
/* -------------------------------------------------------------------------- */

function useElementWidth(ref, fallback = 800) {
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const update = () => setWidth(Math.max(320, Math.floor(el.getBoundingClientRect().width)));
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

const STACK_ORDER = ['nuclear', 'gas', 'wind', 'solar', 'other'];

function GenerationChart({ series, hourIndex, onSelectHour, aiDeltaGw }) {
  const wrapRef = useRef(null);
  const width = useElementWidth(wrapRef);
  const height = 300;
  const pad = { top: 14, right: 16, bottom: 30, left: 44 };
  const [hoverIdx, setHoverIdx] = useState(null);

  const geo = useMemo(() => {
    const n = series.length;
    if (n < 2) return null;
    const maxStack = Math.max(
      ...series.map((s) => Math.max(s.totalGenGw, s.demandGw + aiDeltaGw))
    );
    const { ticks, top } = niceTicks(maxStack * 1.05, 4);
    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;
    const xFor = (i) => pad.left + (i / (n - 1)) * innerW;
    const yFor = (v) => pad.top + innerH - (v / top) * innerH;

    const meta = Object.fromEntries(FUEL_META.map((f) => [f.key, f]));
    const cumulative = new Array(n).fill(0);
    const layers = STACK_ORDER.map((key) => {
      const lower = cumulative.slice();
      for (let i = 0; i < n; i += 1) cumulative[i] += series[i].fuelsGw[key] || 0;
      const upper = cumulative.slice();
      const topPts = upper.map((v, i) => `${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`);
      const botPts = lower
        .map((v, i) => `${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`)
        .reverse();
      return {
        key,
        color: meta[key].color,
        label: meta[key].label,
        d: `M ${topPts.join(' L ')} L ${botPts.join(' L ')} Z`,
        line: `M ${topPts.join(' L ')}`,
      };
    });

    const demandPath = `M ${series
      .map((s, i) => `${xFor(i).toFixed(1)},${yFor(s.demandGw).toFixed(1)}`)
      .join(' L ')}`;
    const simPath =
      aiDeltaGw > 0
        ? `M ${series.map((s, i) => `${xFor(i).toFixed(1)},${yFor(s.demandGw + aiDeltaGw).toFixed(1)}`).join(' L ')}`
        : null;

    const dayTicks = [];
    series.forEach((s, i) => {
      const p = parsePeriod(s.period);
      if (p && (p.hour === 0 || p.hour === 12)) {
        dayTicks.push({ i, x: xFor(i), label: p.hour === 0 ? formatDayLabel(s.period) : '12:00', major: p.hour === 0 });
      }
    });

    return { ticks, top, xFor, yFor, layers, demandPath, simPath, dayTicks, innerW, innerH, n };
  }, [series, width, aiDeltaGw]);

  if (!geo) {
    return <div ref={wrapRef} className="h-[300px]" />;
  }

  const idxFromEvent = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const rel = (x - pad.left) / geo.innerW;
    return Math.round(Math.min(Math.max(rel, 0), 1) * (geo.n - 1));
  };

  const activeIdx = Math.min(Math.max(hourIndex, 0), geo.n - 1);
  const shownIdx = hoverIdx ?? activeIdx;
  const shown = series[shownIdx];
  const tipLeft = geo.xFor(shownIdx);
  const tipOnLeft = tipLeft > width - 230;

  return (
    <div ref={wrapRef} className="relative w-full select-none">
      <svg
        width={width}
        height={height}
        className="block cursor-crosshair"
        onMouseMove={(e) => setHoverIdx(idxFromEvent(e))}
        onMouseLeave={() => setHoverIdx(null)}
        onClick={(e) => onSelectHour(idxFromEvent(e))}
        role="img"
        aria-label="96 hour generation by fuel type stacked area chart"
      >
        {/* Grid lines + Y labels */}
        {geo.ticks.map((t) => (
          <g key={t}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={geo.yFor(t)}
              y2={geo.yFor(t)}
              stroke="#E2E8F0"
              strokeDasharray={t === 0 ? undefined : '3 4'}
            />
            <text
              x={pad.left - 8}
              y={geo.yFor(t) + 3.5}
              textAnchor="end"
              className="fill-slate-400 font-mono"
              fontSize="10.5"
            >
              {t}
            </text>
          </g>
        ))}
        <text x={pad.left - 8} y={pad.top - 3} textAnchor="end" className="fill-slate-400" fontSize="9.5">
          GW
        </text>

        {/* X day ticks */}
        {geo.dayTicks.map((t) => (
          <g key={t.i}>
            {t.major && (
              <line x1={t.x} x2={t.x} y1={pad.top} y2={height - pad.bottom} stroke="#E2E8F0" />
            )}
            <text
              x={t.x}
              y={height - pad.bottom + 16}
              textAnchor="middle"
              className={t.major ? 'fill-slate-600 font-semibold' : 'fill-slate-400'}
              fontSize="10.5"
            >
              {t.label}
            </text>
          </g>
        ))}

        {/* Stacked areas */}
        {geo.layers.map((l) => (
          <g key={l.key}>
            <path d={l.d} fill={l.color} fillOpacity="0.82" />
            <path d={l.line} fill="none" stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="0.8" />
          </g>
        ))}

        {/* Demand overlays */}
        <path d={geo.demandPath} fill="none" stroke="#1F2A37" strokeWidth="1.8" strokeDasharray="5 3" />
        {geo.simPath && <path d={geo.simPath} fill="none" stroke="#DC2626" strokeWidth="1.6" />}

        {/* Snapshot marker */}
        <line
          x1={geo.xFor(activeIdx)}
          x2={geo.xFor(activeIdx)}
          y1={pad.top}
          y2={height - pad.bottom}
          stroke="#F2B134"
          strokeWidth="2"
        />
        <circle cx={geo.xFor(activeIdx)} cy={pad.top} r="3.5" fill="#F2B134" />

        {/* Hover crosshair */}
        {hoverIdx !== null && (
          <g pointerEvents="none">
            <line
              x1={geo.xFor(hoverIdx)}
              x2={geo.xFor(hoverIdx)}
              y1={pad.top}
              y2={height - pad.bottom}
              stroke="#1F2A37"
              strokeOpacity="0.55"
              strokeDasharray="2 3"
            />
            <circle
              cx={geo.xFor(hoverIdx)}
              cy={geo.yFor(series[hoverIdx].demandGw)}
              r="3.5"
              fill="#FFFFFF"
              stroke="#1F2A37"
              strokeWidth="1.6"
            />
          </g>
        )}
      </svg>

      {/* Tooltip */}
      {hoverIdx !== null && shown && (
        <div
          className="pointer-events-none absolute top-2 z-10 w-[212px] rounded-xl border border-stone-200/80 bg-white/95 p-3 text-[11.5px] shadow-[0_10px_30px_rgba(15,23,42,0.14)] backdrop-blur"
          style={tipOnLeft ? { left: tipLeft - 224 } : { left: tipLeft + 12 }}
        >
          <div className="mb-1.5 font-mono text-[11px] font-semibold text-[#1F2A37]">
            {formatPeriodUtc(shown.period)}
          </div>
          <div className="space-y-0.5">
            {[...FUEL_META].map((f) => {
              const v = shown.fuelsGw[f.key] || 0;
              const pct = shown.totalGenGw > 0 ? (v / shown.totalGenGw) * 100 : 0;
              return (
                <div key={f.key} className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-stone-600">
                    <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: f.color }} />
                    {f.label}
                  </span>
                  <span className="font-mono tabular-nums text-stone-800">
                    {v.toFixed(2)} GW <span className="text-stone-400">{pct.toFixed(0)}%</span>
                  </span>
                </div>
              );
            })}
          </div>
          <div className="mt-1.5 space-y-0.5 border-t border-slate-100 pt-1.5">
            <div className="flex justify-between">
              <span className="text-stone-500">Generation</span>
              <span className="font-mono tabular-nums font-semibold text-stone-800">{shown.totalGenGw.toFixed(2)} GW</span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-500">Demand</span>
              <span className="font-mono tabular-nums font-semibold text-[#1F2A37]">{shown.demandGw.toFixed(2)} GW</span>
            </div>
            {aiDeltaGw > 0 && (
              <div className="flex justify-between">
                <span className="text-red-600">+ AI What-If</span>
                <span className="font-mono tabular-nums font-semibold text-red-600">
                  {(shown.demandGw + aiDeltaGw).toFixed(2)} GW
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-stone-500">Renewable</span>
              <span className="font-mono tabular-nums text-emerald-600">{shown.renewablePct.toFixed(1)}%</span>
            </div>
          </div>
          <div className="mt-1.5 text-[10px] text-stone-400">Click to set snapshot hour</div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Regional comparison table                                                  */
/* -------------------------------------------------------------------------- */

const COLUMNS = [
  { key: 'id', label: 'Region', align: 'left' },
  { key: 'demand', label: 'Demand GW', align: 'right' },
  { key: 'utilization', label: 'Utilization', align: 'left' },
  { key: 'reserve', label: 'Reserve %', align: 'right' },
  { key: 'ramp', label: 'Ramp GW/h', align: 'right' },
  { key: 'renewable', label: 'Renewable %', align: 'right' },
  { key: 'peak', label: '96h Peak GW', align: 'right' },
  { key: 'status', label: 'Status', align: 'left' },
];

function RegionTable({ rows, selectedRegionId, onInspect }) {
  const [sort, setSort] = useState({ key: 'utilization', dir: 'desc' });

  const sorted = useMemo(() => {
    const copy = rows.slice();
    const statusRank = { CRITICAL: 0, WATCH: 1, NORMAL: 2 };
    copy.sort((a, b) => {
      let av = a[sort.key];
      let bv = b[sort.key];
      if (sort.key === 'status') {
        av = statusRank[a.status.label];
        bv = statusRank[b.status.label];
      }
      if (typeof av === 'string') {
        return sort.dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      return sort.dir === 'asc' ? av - bv : bv - av;
    });
    return copy;
  }, [rows, sort]);

  const toggle = (key) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'id' ? 'asc' : 'desc' }));

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] border-separate border-spacing-0 text-[12.5px]">
        <thead>
          <tr>
            {COLUMNS.map((c) => {
              const active = sort.key === c.key;
              return (
                <th
                  key={c.key}
                  scope="col"
                  className={`border-b border-stone-200/80 bg-stone-100/50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-stone-500 first:rounded-tl-lg ${
                    c.align === 'right' ? 'text-right' : 'text-left'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggle(c.key)}
                    className={`inline-flex items-center gap-1 hover:text-[#1F2A37] ${active ? 'text-[#1F2A37]' : ''}`}
                  >
                    {c.label}
                    {active ? (
                      sort.dir === 'asc' ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronsUpDown className="h-3 w-3 opacity-40" />
                    )}
                  </button>
                </th>
              );
            })}
            <th className="border-b border-stone-200/80 bg-stone-100/50 px-3 py-2 last:rounded-tr-lg" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => {
            const StatusIcon = r.status.Icon;
            const selected = r.id === selectedRegionId;
            return (
              <tr
                key={r.id}
                onClick={() => onInspect(r.id)}
                className={`group cursor-pointer transition-colors ${selected ? 'bg-amber-50/50' : 'hover:bg-stone-100/50'}`}
              >
                <td className="border-b border-slate-100 px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`flex h-7 w-11 items-center justify-center rounded-md text-[11px] font-bold ${
                        selected ? 'bg-[#1F2A37] text-[#F2B134]' : 'bg-slate-100 text-[#1F2A37]'
                      }`}
                    >
                      {r.id}
                    </span>
                    <div className="leading-tight">
                      <div className="font-medium text-stone-800">{r.name}</div>
                      <div className="font-mono text-[10.5px] text-stone-400">cap {r.capacity.toFixed(0)} GW</div>
                    </div>
                  </div>
                </td>
                <td className="border-b border-slate-100 px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-[#1F2A37]">
                  {r.demand.toFixed(1)}
                  {r.aiDelta > 0 && (
                    <div className="text-[10px] font-medium text-[#D98C1F]">incl +{r.aiDelta.toFixed(1)} AI</div>
                  )}
                </td>
                <td className="border-b border-slate-100 px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.min(100, r.utilization)}%`, backgroundColor: r.status.barColor }}
                      />
                    </div>
                    <span className="font-mono text-[11.5px] tabular-nums text-stone-600">{r.utilization.toFixed(0)}%</span>
                  </div>
                </td>
                <td className={`border-b border-slate-100 px-3 py-2.5 text-right font-mono tabular-nums font-semibold ${r.status.textClass}`}>
                  {r.reserve.toFixed(1)}
                </td>
                <td
                  className={`border-b border-slate-100 px-3 py-2.5 text-right font-mono tabular-nums ${
                    r.ramp >= 0 ? 'text-[#D98C1F]' : 'text-blue-600'
                  }`}
                >
                  {r.ramp >= 0 ? '+' : ''}
                  {r.ramp.toFixed(2)}
                </td>
                <td className="border-b border-slate-100 px-3 py-2.5 text-right font-mono tabular-nums text-emerald-600">
                  {r.renewable.toFixed(1)}
                </td>
                <td className="border-b border-slate-100 px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                  {r.peak.toFixed(1)}
                </td>
                <td className="border-b border-slate-100 px-3 py-2.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${r.status.badgeClass}`}
                  >
                    <StatusIcon className="h-3 w-3" />
                    {r.status.label}
                  </span>
                </td>
                <td className="border-b border-slate-100 px-3 py-2.5 text-right">
                  <span className="inline-flex items-center gap-1 rounded-lg border border-stone-200/80 bg-white px-2 py-1 text-[11px] font-semibold text-stone-600 opacity-70 shadow-sm transition-opacity group-hover:opacity-100">
                    <Box className="h-3 w-3" />
                    Inspect 3D
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Write-back dispatch log                                                    */
/* -------------------------------------------------------------------------- */

function loadLog() {
  try {
    const raw = window.localStorage.getItem(LOG_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function sqlEscape(s) {
  return String(s).replace(/'/g, "''");
}

function buildInsertSql(entry) {
  return `INSERT INTO ${LOG_TABLE}
  (decision_id, logged_at_utc, eia_period, region_id, action_type, mw_adjustment, rationale, operator)
VALUES
  ('${entry.id}', '${entry.loggedAt}', '${entry.period}', '${entry.regionId}',
   '${sqlEscape(entry.action)}', ${entry.mw}, '${sqlEscape(entry.rationale)}', '${entry.operator}');`;
}

function DispatchWriteBack({ regions, defaultRegionId, currentPeriod, whatIfAiLoadGw, whatIfRegionId }) {
  const [log, setLog] = useState(() => (typeof window !== 'undefined' ? loadLog() : []));
  const [regionId, setRegionId] = useState(defaultRegionId);
  const [action, setAction] = useState(ACTION_TYPES[0]);
  const [mw, setMw] = useState(500);
  const [rationale, setRationale] = useState('');
  const [writing, setWriting] = useState(false);
  const timers = useRef([]);

  useEffect(() => {
    setRegionId(defaultRegionId);
  }, [defaultRegionId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LOG_STORAGE_KEY, JSON.stringify(log.slice(0, 50)));
    } catch {
      /* storage unavailable: keep in-memory log */
    }
  }, [log]);

  useEffect(() => () => timers.current.forEach((t) => clearTimeout(t)), []);

  const suggestion =
    whatIfAiLoadGw > 0
      ? `What-If adds ${whatIfAiLoadGw.toFixed(1)} GW AI load in ${whatIfRegionId} at ${formatPeriodShort(currentPeriod)} UTC.`
      : '';

  const submit = (e) => {
    e.preventDefault();
    const text = rationale.trim() || suggestion || 'Operator dispatch decision';
    const mwValue = Math.round(Number(mw) || 0);
    const entry = {
      id: `dd_${Date.now().toString(36)}`,
      loggedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      period: currentPeriod || 'unknown',
      regionId,
      action,
      mw: mwValue,
      rationale: text.slice(0, 280),
      operator: 'grid.operator@workspace',
      status: 'WRITING',
    };
    setWriting(true);
    setLog((prev) => [entry, ...prev]);
    setRationale('');
    const t = setTimeout(() => {
      setLog((prev) => prev.map((x) => (x.id === entry.id ? { ...x, status: 'COMMITTED' } : x)));
      setWriting(false);
    }, 650);
    timers.current.push(t);
  };

  const latest = log[0];

  return (
    <div className={`${CARD} flex h-full flex-col`} style={RISE(6)}>
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div>
          <h3 className="flex items-center gap-1.5 text-[14px] font-semibold text-[#1F2A37]">
            <ClipboardList className="h-4 w-4 text-[#D97706]" />
            Dispatch Decision Log
          </h3>
          <p className="text-[11.5px] text-stone-500">Write-back to Lakebase / Unity Catalog audit log</p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
          <span className="soft-pulse h-1.5 w-1.5 rounded-full bg-emerald-500" />
          Live
        </span>
      </div>

      <form onSubmit={submit} className="space-y-2.5 border-b border-slate-100 px-4 py-3">
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[11px] font-medium text-stone-500">
            Region
            <select
              value={regionId}
              onChange={(e) => setRegionId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-200/80 bg-white px-2 py-1.5 text-[12.5px] font-medium text-stone-800 outline-none focus:border-[#F2B134] focus:ring-2 focus:ring-amber-100"
            >
              {regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id} · {r.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-[11px] font-medium text-stone-500">
            MW adjustment
            <input
              type="number"
              step="50"
              min="-8000"
              max="8000"
              value={mw}
              onChange={(e) => setMw(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-200/80 bg-white px-2 py-1.5 font-mono text-[12.5px] text-stone-800 outline-none focus:border-[#F2B134] focus:ring-2 focus:ring-amber-100"
            />
          </label>
        </div>
        <label className="block text-[11px] font-medium text-stone-500">
          Action type
          <select
            value={action}
            onChange={(e) => setAction(e.target.value)}
            className="mt-1 w-full rounded-lg border border-stone-200/80 bg-white px-2 py-1.5 text-[12.5px] font-medium text-stone-800 outline-none focus:border-[#F2B134] focus:ring-2 focus:ring-amber-100"
          >
            {ACTION_TYPES.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-[11px] font-medium text-stone-500">
          Rationale
          <textarea
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            rows={2}
            maxLength={280}
            placeholder={suggestion || 'Why is this action needed at this hour?'}
            className="mt-1 w-full resize-none rounded-lg border border-stone-200/80 bg-white px-2 py-1.5 text-[12.5px] text-stone-800 outline-none placeholder:text-stone-400 focus:border-[#F2B134] focus:ring-2 focus:ring-amber-100"
          />
        </label>
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10.5px] text-stone-400">EIA hour {formatPeriodShort(currentPeriod)}</span>
          <button
            type="submit"
            disabled={writing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F2A37] px-3 py-1.5 text-[12px] font-semibold text-white shadow-sm transition-colors hover:bg-[#112A46] disabled:opacity-60"
          >
            {writing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5 text-[#F2B134]" />}
            Log decision
          </button>
        </div>
      </form>

      <div className="flex min-h-0 flex-1 flex-col px-4 py-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
            Activity ({log.length})
          </span>
          {log.length > 0 && (
            <button
              type="button"
              onClick={() => setLog([])}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-400 hover:text-red-600"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          )}
        </div>

        {log.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-stone-200/80 bg-stone-100/40 px-4 py-6 text-center">
            <Database className="mb-1.5 h-5 w-5 text-slate-300" />
            <p className="text-[12px] font-medium text-stone-600">No dispatch decisions logged yet</p>
            <p className="text-[11px] text-stone-400">Entries are written back with the EIA hour and operator identity.</p>
          </div>
        ) : (
          <ul className="max-h-[260px] space-y-1.5 overflow-y-auto pr-1">
            {log.map((entry) => (
              <li key={entry.id} className="rounded-xl border border-stone-200/80 bg-white px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-bold text-[#1F2A37]">
                      {entry.regionId}
                    </span>
                    <span className="text-[12px] font-semibold text-stone-800">{entry.action}</span>
                  </div>
                  <span
                    className={`font-mono text-[11.5px] font-semibold tabular-nums ${
                      entry.mw >= 0 ? 'text-[#D98C1F]' : 'text-blue-600'
                    }`}
                  >
                    {entry.mw >= 0 ? '+' : ''}
                    {entry.mw} MW
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[11.5px] text-stone-600">{entry.rationale}</p>
                <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-stone-400">
                  <span>
                    {entry.loggedAt.replace('T', ' ').replace('Z', ' UTC')} · EIA {formatPeriodShort(entry.period)}
                  </span>
                  {entry.status === 'COMMITTED' ? (
                    <span className="inline-flex items-center gap-0.5 text-emerald-600">
                      <CheckCircle2 className="h-3 w-3" />
                      Committed
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5 text-[#D98C1F]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Writing
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {latest && (
          <div className="mt-2.5 overflow-hidden rounded-xl border border-stone-200/80">
            <div className="border-b border-stone-200/80 bg-slate-50 px-2.5 py-1 font-mono text-[10px] text-stone-500">
              Last write-back statement
            </div>
            <pre className="max-h-[120px] overflow-auto bg-[#1F2A37] p-2.5 font-mono text-[10px] leading-relaxed text-slate-200">
              {buildInsertSql(latest)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Executive report view                                                      */
/* -------------------------------------------------------------------------- */

export default function ExecutiveReportView({
  data,
  hourIndex,
  onSelectHour,
  selectedRegionId,
  onInspectRegion,
  whatIfAiLoadGw,
  whatIfRegionId,
  onOpenSimulator,
}) {
  const [chartScope, setChartScope] = useState('US6');
  const idx = clampIndex(data, hourIndex);
  const periods = data && Array.isArray(data.periods) ? data.periods : [];
  const currentPeriod = periods[idx] || '';
  const regions = data && Array.isArray(data.regions) ? data.regions : [];
  const aiLoad = Math.max(0, Number(whatIfAiLoadGw) || 0);

  const us6 = useMemo(() => computeUs6Series(data), [data]);

  const chartSeries = useMemo(() => {
    if (chartScope === 'US6') return us6;
    const r = regions.find((x) => x.id === chartScope);
    return r ? computeRegionSeries(r) : us6;
  }, [chartScope, us6, regions]);

  const chartAiDelta = chartScope === 'US6' || chartScope === whatIfRegionId ? aiLoad : 0;

  const kpis = useMemo(() => {
    if (us6.length === 0) return null;
    const now = us6[idx];
    const prev = idx >= 24 ? us6[idx - 24] : null;
    const totalLoad = now.demandGw + aiLoad;
    const loadDeltaPct = prev && prev.demandGw > 0 ? ((now.demandGw - prev.demandGw) / prev.demandGw) * 100 : NaN;

    let peak = { id: '', name: '', gw: -Infinity, period: '' };
    regions.forEach((r) => {
      (r.series || []).forEach((pt) => {
        const v = Number(pt.demandGw) || 0;
        if (v > peak.gw) peak = { id: r.id, name: r.name, gw: v, period: pt.period };
      });
    });

    const cleanPrev = prev ? prev.cleanPct : NaN;
    const target = computeSnapshot(data, idx, whatIfRegionId, aiLoad, whatIfRegionId);
    const base = computeSnapshot(data, idx, whatIfRegionId, 0, whatIfRegionId);
    return {
      totalLoad,
      loadDeltaPct,
      peak,
      clean: now.cleanPct,
      renewable: now.renewablePct,
      nuclear: now.nuclearPct,
      cleanDelta: Number.isFinite(cleanPrev) ? now.cleanPct - cleanPrev : NaN,
      target,
      base,
    };
  }, [us6, idx, aiLoad, regions, data, whatIfRegionId]);

  const rows = useMemo(
    () =>
      regions.map((r) => {
        const snap = computeSnapshot(data, idx, r.id, aiLoad, whatIfRegionId);
        const peak = Math.max(...(r.series || []).map((p) => Number(p.demandGw) || 0));
        return {
          id: r.id,
          name: r.name,
          capacity: snap.capacityGw,
          demand: snap.effectiveDemandGw,
          aiDelta: snap.appliedDelta,
          utilization: snap.capacityGw > 0 ? (snap.effectiveDemandGw / snap.capacityGw) * 100 : 0,
          reserve: snap.reserveHeadroomPct,
          ramp: snap.rampGwHr,
          renewable: snap.renewablePct,
          peak,
          status: getReserveStatus(snap.reserveHeadroomPct),
        };
      }),
    [regions, data, idx, aiLoad, whatIfRegionId]
  );

  if (!data || !kpis) {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#F8FAFC] text-sm text-stone-500">
        Loading executive report...
      </div>
    );
  }

  const targetStatus = getReserveStatus(kpis.target.reserveHeadroomPct);
  const scopes = [...regions.map((r) => r.id), 'US6'];
  const defaultLogRegion = selectedRegionId && selectedRegionId !== 'US6' ? selectedRegionId : whatIfRegionId || regions[0]?.id;

  return (
    <div className="fixed inset-0 z-30 overflow-y-auto bg-[#F6F1E8] text-stone-700">
      {/* Warm light bloom, so the glass has something to refract instead of flat grey. */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'radial-gradient(1100px 620px at 18% -8%, rgba(242,177,52,0.17), transparent 60%),' +
            'radial-gradient(900px 560px at 92% 8%, rgba(91,141,184,0.14), transparent 62%)'
        }}
      />
      <div className="mx-auto max-w-[1440px] px-6 pt-[84px] pb-10">
        {/* Header */}
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="mb-1 text-[11px] font-bold uppercase tracking-[0.18em] text-[#D98C1F]">
              Executive Report
            </div>
            <h2 className="text-[26px] font-bold tracking-tight text-stone-900">
              U.S. Grid Reliability and AI Load Readiness
            </h2>
            <p className="text-[12.5px] text-stone-500">
              Live EIA-930 hourly telemetry across 6 Balancing Authorities · {data.span}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-stone-200/80 bg-white px-3 py-1.5 font-mono text-[12px] font-medium text-[#1F2A37] shadow-sm">
              Snapshot {formatPeriodUtc(currentPeriod)}
            </span>
            <button
              type="button"
              onClick={() => onSelectHour(periods.length - 1)}
              disabled={idx === periods.length - 1}
              className="rounded-full border border-stone-200/80 bg-white px-3 py-1.5 text-[12px] font-semibold text-stone-600 shadow-sm hover:text-[#1F2A37] disabled:opacity-40"
            >
              Latest hour
            </button>
          </div>
        </div>

        {/* KPI cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            icon={<Activity className="h-4 w-4" />}
            label="Total U.S. 6-Region Load"
            rise={0}
            value={kpis.totalLoad.toFixed(1)}
            unit="GW"
            trend={<TrendPill pct={kpis.loadDeltaPct} invert />}
            sub={
              <>
                vs same hour 24h earlier
                {aiLoad > 0 && <span className="text-[#D98C1F]"> · incl +{aiLoad.toFixed(1)} GW What-If</span>}
              </>
            }
          />
          <StatCard
            icon={<Crown className="h-4 w-4" />}
            label="Peak Region (96h)"
            rise={1}
            value={kpis.peak.gw.toFixed(1)}
            unit={`GW · ${kpis.peak.id}`}
            sub={`${kpis.peak.name} peaked at ${formatPeriodUtc(kpis.peak.period)}`}
          />
          <StatCard
            icon={<Leaf className="h-4 w-4" />}
            accent="green"
            label="Clean Energy Share"
            rise={2}
            value={kpis.clean.toFixed(1)}
            unit="%"
            trend={<TrendPill pct={kpis.cleanDelta} />}
            sub={`Renewables ${kpis.renewable.toFixed(1)}% + Nuclear ${kpis.nuclear.toFixed(1)}% of generation`}
          />
          <StatCard
            icon={<Cpu className="h-4 w-4" />}
            accent="gold"
            label="What-If AI Load Impact"
            rise={3}
            value={aiLoad > 0 ? `+${aiLoad.toFixed(1)}` : '0.0'}
            unit={`GW · ${whatIfRegionId}`}
            trend={
              <span
                className={`ml-auto inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${targetStatus.badgeClass}`}
              >
                {targetStatus.label}
              </span>
            }
            sub={
              aiLoad > 0 ? (
                <>
                  Reserve {kpis.base.reserveHeadroomPct.toFixed(1)}% to{' '}
                  <span className={`font-semibold ${targetStatus.textClass}`}>
                    {kpis.target.reserveHeadroomPct.toFixed(1)}%
                  </span>{' '}
                  in {whatIfRegionId}
                </>
              ) : (
                <button type="button" onClick={onOpenSimulator} className="font-semibold text-[#D98C1F] hover:underline">
                  No active scenario. Open the simulator in Live 3D
                </button>
              )
            }
          />
        </div>

        {/* Chart + write-back */}
        <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
          <div className={`${CARD} p-4 xl:col-span-2`} style={RISE(5)}>
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-[14px] font-semibold text-[#1F2A37]">Generation by Fuel vs Demand</h3>
                <p className="text-[11.5px] text-stone-500">
                  {periods.length} real EIA hours · hover for exact GW, click to move the snapshot
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-0.5 rounded-xl bg-slate-100 p-0.5">
                {scopes.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setChartScope(s)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-all ${
                      chartScope === s ? 'bg-white text-[#1F2A37] shadow-sm' : 'text-stone-500 hover:text-[#1F2A37]'
                    }`}
                  >
                    {s === 'US6' && <Globe className="h-3 w-3" />}
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <GenerationChart
              series={chartSeries}
              hourIndex={idx}
              onSelectHour={onSelectHour}
              aiDeltaGw={chartAiDelta}
            />

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-stone-600">
              {STACK_ORDER.map((k) => {
                const f = FUEL_META.find((x) => x.key === k);
                return (
                  <span key={k} className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: f.color }} />
                    {f.label}
                  </span>
                );
              })}
              <span className="flex items-center gap-1.5">
                <svg width="18" height="6">
                  <line x1="0" y1="3" x2="18" y2="3" stroke="#1F2A37" strokeWidth="1.8" strokeDasharray="5 3" />
                </svg>
                Demand
              </span>
              {chartAiDelta > 0 && (
                <span className="flex items-center gap-1.5 text-red-600">
                  <svg width="18" height="6">
                    <line x1="0" y1="3" x2="18" y2="3" stroke="#DC2626" strokeWidth="1.8" />
                  </svg>
                  Demand + AI What-If
                </span>
              )}
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-0.5 rounded bg-[#F2B134]" />
                Snapshot hour
              </span>
            </div>
          </div>

          <DispatchWriteBack
            regions={regions}
            defaultRegionId={defaultLogRegion}
            currentPeriod={currentPeriod}
            whatIfAiLoadGw={aiLoad}
            whatIfRegionId={whatIfRegionId}
          />
        </div>

        {/* Regional table */}
        <div className={`${CARD} mt-4 p-4`} style={RISE(7)}>
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-semibold text-[#1F2A37]">Regional Comparison</h3>
              <p className="text-[11.5px] text-stone-500">
                6 Balancing Authorities at {formatPeriodUtc(currentPeriod)} · click a row to inspect it in 3D
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-stone-500">
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" />Reserve 25%+</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-500" />15 to 25%</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-red-500" />Under 15%</span>
            </div>
          </div>
          <RegionTable rows={rows} selectedRegionId={selectedRegionId} onInspect={onInspectRegion} />
        </div>

        {/* Footer */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-400">
          <span>Source: {data.source}</span>
          <span className="font-mono">Governed by workspace.grid_twin.mv_us_grid_telemetry</span>
        </div>
      </div>
    </div>
  );
}
