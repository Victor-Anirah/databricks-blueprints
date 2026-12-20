import React, { useMemo } from 'react';
import { TrendingUp, TrendingDown, Globe, Leaf } from 'lucide-react';
import {
  CARD_CLASS,
  FUEL_META,
  computeSnapshot,
  getReserveStatus,
} from './gridMetrics';

function DemandSparkline({ values, whatIfDelta, hourIndex, onSelectHour }) {
  const width = 240;
  const height = 56;
  const padX = 3;
  const padY = 5;

  const geo = useMemo(() => {
    if (!values || values.length === 0) return null;
    const simValues = values.map((v) => v + whatIfDelta);
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...simValues);
    const spread = Math.max(rawMax - rawMin, 1);
    const lo = Math.max(0, rawMin - spread * 0.15);
    const hi = rawMax + spread * 0.12;
    const denom = Math.max(hi - lo, 1e-6);
    const count = values.length;
    const xFor = (i) => (count === 1 ? width / 2 : padX + (i / (count - 1)) * (width - padX * 2));
    const yFor = (v) => height - padY - ((v - lo) / denom) * (height - padY * 2);
    const toPath = (arr) => `M ${arr.map((v, i) => `${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`).join(' L ')}`;
    const simPath = toPath(simValues);
    const idx = Math.min(Math.max(hourIndex, 0), count - 1);
    return {
      basePath: toPath(values),
      simPath,
      areaPath: `${simPath} L ${xFor(count - 1).toFixed(1)},${height - padY} L ${xFor(0).toFixed(1)},${height - padY} Z`,
      activeX: xFor(idx),
      activeY: yFor(simValues[idx]),
      minVal: rawMin,
      maxVal: rawMax,
    };
  }, [values, whatIfDelta, hourIndex]);

  if (!geo) return null;

  const handleClick = (e) => {
    if (!onSelectHour || values.length < 2) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
    onSelectHour(Math.round(rel * (values.length - 1)));
  };

  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[10px]">
        <span className="font-semibold uppercase tracking-wider text-slate-500">
          {values.length}h Demand
        </span>
        <span className="font-mono tabular-nums text-slate-400">
          {geo.minVal.toFixed(1)} to {geo.maxVal.toFixed(1)} GW
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        onClick={handleClick}
        className="h-14 w-full cursor-pointer rounded-lg border border-slate-100 bg-slate-50/70"
        role="img"
        aria-label="Hourly demand sparkline"
      >
        <defs>
          <linearGradient id="kpiSparkFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0C1D33" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#0C1D33" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={geo.areaPath} fill="url(#kpiSparkFill)" />
        {whatIfDelta > 0 && (
          <path d={geo.basePath} fill="none" stroke="#94A3B8" strokeWidth="1.1" strokeDasharray="3 3" />
        )}
        <path
          d={geo.simPath}
          fill="none"
          stroke={whatIfDelta > 0 ? '#D97706' : '#0C1D33'}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <line x1={geo.activeX} y1={padY} x2={geo.activeX} y2={height - padY} stroke="#F5B942" strokeWidth="1" />
        <circle cx={geo.activeX} cy={geo.activeY} r="5" fill="#F5B942" opacity="0.28" />
        <circle cx={geo.activeX} cy={geo.activeY} r="2.6" fill="#F5B942" stroke="#FFFFFF" strokeWidth="1.2" />
      </svg>
    </div>
  );
}

export default function LeftKpiRail({
  narrow = false,
  data,
  hourIndex,
  selectedRegionId,
  onSelectRegion,
  whatIfAiLoadGw,
  whatIfRegionId,
  onSelectHour,
}) {
  const snapshot = useMemo(
    () => computeSnapshot(data, hourIndex, selectedRegionId, whatIfAiLoadGw, whatIfRegionId),
    [data, hourIndex, selectedRegionId, whatIfAiLoadGw, whatIfRegionId]
  );

  const regionPills = useMemo(() => {
    const ids = (data && data.regions ? data.regions : []).map((r) => r.id);
    return [...ids, 'US6'];
  }, [data]);

  if (!snapshot) {
    return (
      <aside className={`pointer-events-auto fixed top-[76px] left-3.5 z-20 w-[272px] p-3.5 ${CARD_CLASS}`}>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#F5B942]" />
          Loading EIA Balancing Authority telemetry...
        </div>
      </aside>
    );
  }

  const status = getReserveStatus(snapshot.reserveHeadroomPct);
  const StatusIcon = status.Icon;
  const totalFuelGw = FUEL_META.reduce((s, f) => s + Math.max(0, snapshot.fuelsGw[f.key] || 0), 0);
  const rampUp = snapshot.rampGwHr >= 0;

  return (
    <aside
      className={
        narrow
          ? `pointer-events-auto relative z-20 flex w-full flex-col gap-3 p-3.5 ${CARD_CLASS}`
          : `pointer-events-auto fixed top-[76px] left-3.5 z-20 flex max-h-[calc(100vh-196px)] w-[272px] flex-col gap-3 overflow-y-auto p-3.5 ${CARD_CLASS}`
      }
    >
      {/* Region selector */}
      <div>
        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
          Balancing Authority
        </div>
        <div className="grid grid-cols-4 gap-1">
          {regionPills.map((id) => {
            const active = snapshot.id === id;
            const hasWhatIf = whatIfAiLoadGw > 0 && (id === whatIfRegionId || id === 'US6');
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectRegion(id)}
                aria-pressed={active}
                className={`relative flex items-center justify-center gap-1 rounded-lg px-1.5 py-1 text-[10.5px] font-semibold tracking-wide transition-all ${
                  active
                    ? 'bg-[#0C1D33] text-white shadow-sm'
                    : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/80 hover:text-[#0C1D33]'
                }`}
              >
                {id === 'US6' && <Globe className="h-2.5 w-2.5" />}
                {id}
                {hasWhatIf && (
                  <span className="absolute -top-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-[#F5B942] ring-2 ring-white" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Region header */}
      <div className="flex items-start justify-between gap-2 border-t border-slate-100 pt-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[15px] font-bold tracking-tight text-[#0C1D33]">{snapshot.id}</span>
            {snapshot.appliedDelta > 0 && (
              <span className="rounded-md bg-amber-50 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200">
                +{snapshot.appliedDelta.toFixed(1)} GW AI
              </span>
            )}
          </div>
          <p className="truncate text-[11px] text-slate-500">{snapshot.name}</p>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide ${status.badgeClass}`}
        >
          <StatusIcon className="h-3 w-3" />
          {status.label}
        </span>
      </div>

      {/* Hero number */}
      <div>
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Net Demand</div>
        <div className="flex items-baseline gap-1.5">
          <span className="font-mono text-[28px] font-semibold leading-none tabular-nums tracking-tight text-[#0C1D33]">
            {snapshot.effectiveDemandGw.toFixed(1)}
          </span>
          <span className="text-xs font-semibold text-slate-500">GW</span>
          <span className="ml-auto font-mono text-[10.5px] tabular-nums text-slate-400">
            of {snapshot.capacityGw.toFixed(0)} GW cap
          </span>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${Math.min(100, Math.max(0, (snapshot.effectiveDemandGw / Math.max(snapshot.capacityGw, 1)) * 100))}%`,
              backgroundColor: status.barColor,
            }}
          />
        </div>
      </div>

      {/* KPI grid */}
      <div className="grid grid-cols-3 gap-1.5">
        <div className="rounded-xl border border-slate-100 bg-slate-50/80 px-2 py-1.5">
          <div className="text-[9.5px] font-medium text-slate-500">Reserve</div>
          <div className={`font-mono text-[13px] font-semibold tabular-nums ${status.textClass}`}>
            {snapshot.reserveHeadroomPct.toFixed(1)}%
          </div>
        </div>
        <div className="rounded-xl border border-slate-100 bg-slate-50/80 px-2 py-1.5">
          <div className="text-[9.5px] font-medium text-slate-500">Ramp GW/h</div>
          <div
            className={`flex items-center gap-0.5 font-mono text-[13px] font-semibold tabular-nums ${
              rampUp ? 'text-[#B45309]' : 'text-blue-600'
            }`}
          >
            {rampUp ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
            {rampUp ? '+' : ''}
            {snapshot.rampGwHr.toFixed(2)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-100 bg-slate-50/80 px-2 py-1.5">
          <div className="text-[9.5px] font-medium text-slate-500">Renewable</div>
          <div className="flex items-center gap-0.5 font-mono text-[13px] font-semibold tabular-nums text-emerald-600">
            <Leaf className="h-3 w-3" />
            {snapshot.renewablePct.toFixed(1)}%
          </div>
        </div>
      </div>

      {/* Fuel mix */}
      <div className="border-t border-slate-100 pt-2.5">
        <div className="mb-1.5 flex items-center justify-between text-[10px]">
          <span className="font-semibold uppercase tracking-wider text-slate-500">Fuel Mix</span>
          <span className="font-mono tabular-nums text-slate-400">{totalFuelGw.toFixed(1)} GW gen</span>
        </div>
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
          {FUEL_META.map((fuel) => {
            const val = Math.max(0, snapshot.fuelsGw[fuel.key] || 0);
            const pct = totalFuelGw > 0 ? (val / totalFuelGw) * 100 : 0;
            if (pct <= 0.3) return null;
            return (
              <div
                key={fuel.key}
                className="h-full transition-all duration-300"
                style={{ width: `${pct}%`, backgroundColor: fuel.color }}
                title={`${fuel.label}: ${val.toFixed(1)} GW (${pct.toFixed(1)}%)`}
              />
            );
          })}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
          {FUEL_META.map((fuel) => {
            const val = Math.max(0, snapshot.fuelsGw[fuel.key] || 0);
            const pct = totalFuelGw > 0 ? (val / totalFuelGw) * 100 : 0;
            return (
              <div key={fuel.key} className="flex items-center justify-between text-[10.5px]">
                <span className="flex items-center gap-1.5 text-slate-600">
                  <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: fuel.color }} />
                  {fuel.label}
                </span>
                <span className="font-mono tabular-nums text-slate-700">
                  {val.toFixed(1)}
                  <span className="ml-1 text-slate-400">{pct.toFixed(0)}%</span>
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Sparkline */}
      <div className="border-t border-slate-100 pt-2.5">
        <DemandSparkline
          values={snapshot.sparkValues}
          whatIfDelta={snapshot.appliedDelta}
          hourIndex={hourIndex}
          onSelectHour={onSelectHour}
        />
      </div>
    </aside>
  );
}
