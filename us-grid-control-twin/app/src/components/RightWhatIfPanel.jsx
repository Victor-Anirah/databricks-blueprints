import React, { useMemo } from 'react';
import { FlaskConical, RotateCcw, Cpu, ArrowRight, Gauge, Activity } from 'lucide-react';
import { CARD_CLASS, clampIndex, getReserveStatus } from './gridMetrics';
import { REGION_CHARACTER } from '../scene/GridDataSchema';

export default function RightWhatIfPanel({
  narrow = false,
  data,
  hourIndex,
  whatIfRegionId,
  onChangeWhatIfRegionId,
  whatIfAiLoadGw,
  onChangeWhatIfAiLoadGw,
  onResetWhatIf,
}) {
  const sim = useMemo(() => {
    if (!data || !Array.isArray(data.regions) || data.regions.length === 0) return null;
    const region = data.regions.find((r) => r.id === whatIfRegionId) || data.regions[0];
    const idx = clampIndex(data, hourIndex);
    const pt = (region.series && region.series[idx]) || { demandGw: 0, rampGwHr: 0 };
    const capacityGw = Number(region.capacityGw) || 0;
    const baseDemandGw = Number(pt.demandGw) || 0;
    const deltaGw = Math.max(0, Number(whatIfAiLoadGw) || 0);
    const simDemandGw = baseDemandGw + deltaGw;
    const baseReservePct = capacityGw > 0 ? ((capacityGw - baseDemandGw) / capacityGw) * 100 : 0;
    const simReservePct = capacityGw > 0 ? ((capacityGw - simDemandGw) / capacityGw) * 100 : 0;
    const baseRamp = Number(pt.rampGwHr) || 0;
    // Worst-case ramp if the AI campus energizes within one operating hour.
    const simRamp = baseRamp + deltaGw;
    // Approximate annual energy: continuous AI load at a 90% load factor.
    const annualTwh = (deltaGw * 8760 * 0.9) / 1000;
    return {
      region,
      capacityGw,
      baseDemandGw,
      deltaGw,
      simDemandGw,
      baseReservePct,
      simReservePct,
      reserveDropPts: simReservePct - baseReservePct,
      baseRamp,
      simRamp,
      annualTwh,
      utilizationPct: capacityGw > 0 ? (simDemandGw / capacityGw) * 100 : 0,
    };
  }, [data, hourIndex, whatIfRegionId, whatIfAiLoadGw]);

  if (!sim) return null;

  const baseStatus = getReserveStatus(sim.baseReservePct);
  const status = getReserveStatus(sim.simReservePct);
  const StatusIcon = status.Icon;
  const modified = sim.deltaGw > 0;
  const statusChanged = baseStatus.label !== status.label;

  return (
    <aside
      className={
        narrow
          ? `pointer-events-auto relative z-20 flex w-full flex-col gap-3 p-3.5 ${CARD_CLASS}`
          : `pointer-events-auto fixed top-[76px] right-3.5 z-20 flex max-h-[calc(100vh-196px)] w-[268px] flex-col gap-3 overflow-y-auto p-3.5 ${CARD_CLASS}`
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 ring-1 ring-inset ring-amber-200">
            <FlaskConical className="h-3.5 w-3.5 text-[#B45309]" />
          </div>
          <div className="leading-tight">
            <h2 className="text-[13px] font-semibold text-[#0C1D33]">Test a Decision</h2>
            <p className="text-[10.5px] text-slate-500">AI data center interconnect</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onResetWhatIf}
          disabled={!modified}
          title="Reset simulated AI load to 0.0 GW"
          className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-600 shadow-sm transition-all hover:border-slate-300 hover:text-[#0C1D33] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw className="h-3 w-3" />
          Reset
        </button>
      </div>

      {/* Target region */}
      <div>
        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          Target Region
        </div>
        <div className="grid grid-cols-3 gap-1">
          {data.regions.map((r) => {
            const active = r.id === whatIfRegionId;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => onChangeWhatIfRegionId(r.id)}
                aria-pressed={active}
                className={`rounded-lg px-2 py-1 text-[10.5px] font-semibold transition-all ${
                  active
                    ? 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-300'
                    : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/80 hover:text-[#0C1D33]'
                }`}
              >
                {r.id}
              </button>
            );
          })}
        </div>
      </div>

      {/* Slider */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-2.5">
        <div className="mb-1 flex items-center justify-between">
          <label htmlFor="ai-load-slider" className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#0C1D33]">
            <Cpu className="h-3.5 w-3.5 text-[#D97706]" />+ AI Data Center Load
          </label>
          <span
            className={`font-mono text-[13px] font-semibold tabular-nums ${modified ? 'text-[#B45309]' : 'text-slate-400'}`}
          >
            +{sim.deltaGw.toFixed(1)} GW
          </span>
        </div>
        <input
          id="ai-load-slider"
          type="range"
          min="0"
          max="8"
          step="0.5"
          value={sim.deltaGw}
          onChange={(e) => onChangeWhatIfAiLoadGw(parseFloat(e.target.value))}
          className="h-4 w-full"
        />
        <div className="mt-1 flex justify-between font-mono text-[9.5px] text-slate-400">
          <span>0.0</span>
          <span>+4.0</span>
          <span>+8.0 GW</span>
        </div>
      </div>

      {/* Impact */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Impact on {sim.region.id}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold ${status.badgeClass}`}
          >
            <StatusIcon className="h-2.5 w-2.5" />
            {status.label}
          </span>
        </div>

        <Row label="Demand" icon={<Activity className="h-3 w-3 text-slate-400" />}>
          <span className="text-slate-400">{sim.baseDemandGw.toFixed(1)}</span>
          <ArrowRight className="h-3 w-3 text-slate-300" />
          <span className={`font-semibold ${modified ? 'text-[#B45309]' : 'text-[#0C1D33]'}`}>
            {sim.simDemandGw.toFixed(1)} GW
          </span>
        </Row>

        <Row label="Reserve Margin" icon={<span className="h-2 w-2 rounded-full" style={{ backgroundColor: status.barColor }} />}>
          <span className="text-slate-400">{sim.baseReservePct.toFixed(1)}%</span>
          <ArrowRight className="h-3 w-3 text-slate-300" />
          <span className={`font-semibold ${status.textClass}`}>{sim.simReservePct.toFixed(1)}%</span>
        </Row>

        <Row label="Ramp Stress" icon={<Gauge className="h-3 w-3 text-slate-400" />}>
          <span className="text-slate-400">{sim.baseRamp >= 0 ? '+' : ''}{sim.baseRamp.toFixed(2)}</span>
          <ArrowRight className="h-3 w-3 text-slate-300" />
          <span className={`font-semibold ${modified ? 'text-[#B45309]' : 'text-[#0C1D33]'}`}>
            {sim.simRamp >= 0 ? '+' : ''}
            {sim.simRamp.toFixed(2)} GW/h
          </span>
        </Row>
      </div>

      {/* Executive summary line */}
      <div
        className={`rounded-xl px-2.5 py-2 text-[10.5px] leading-snug ${
          modified ? 'bg-[#0C1D33] text-slate-200' : 'bg-slate-50 text-slate-500'
        }`}
      >
        {modified ? (
          <>
            Adding <span className="font-semibold text-[#F5B942]">{sim.deltaGw.toFixed(1)} GW</span> lifts{' '}
            {REGION_CHARACTER[sim.region.id]?.label || sim.region.id} to{' '}
            {sim.utilizationPct.toFixed(0)}% of capacity, cuts reserve by{' '}
            <span className="font-semibold text-white">{Math.abs(sim.reserveDropPts).toFixed(1)} pts</span>
            {statusChanged ? `, moving status to ${status.label}` : ''}, and adds about{' '}
            <span className="font-semibold text-white">{sim.annualTwh.toFixed(1)} TWh/yr</span>.
          </>
        ) : (
          'Move the slider to see how a new hyperscale AI campus stresses this grid at the current EIA hour.'
        )}
      </div>
    </aside>
  );
}

function Row({ label, icon, children }) {
  return (
    <div className="flex items-center justify-between rounded-lg border border-slate-100 bg-white px-2.5 py-1.5">
      <span className="flex items-center gap-1.5 text-[10.5px] font-medium text-slate-500">
        {icon}
        {label}
      </span>
      <div className="flex items-center gap-1 font-mono text-[11px] tabular-nums">{children}</div>
    </div>
  );
}
