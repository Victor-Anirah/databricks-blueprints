/**
 * Shared metric helpers and light executive theme tokens for the HUD and
 * Executive Report. Formulas mirror the Unity Catalog Metric View
 * (workspace.grid_twin.mv_us_grid_telemetry) so every surface agrees.
 */
import { ShieldCheck, AlertTriangle, ShieldAlert } from 'lucide-react';

export const BRAND = {
  navy: '#0C1D33',
  navyDeep: '#071220',
  gold: '#F5B942',
  goldText: '#B45309',
  goldStrong: '#D97706',
  border: '#E2E8F0',
  surface: '#F8FAFC',
};

// One fuel palette for every view: the 3D columns, the map dots and this report.
// They were three different sets, so the same fuel changed colour between tabs.
export const FUEL_META = [
  { key: 'gas', label: 'Gas', color: '#E8822E' },
  { key: 'wind', label: 'Wind', color: '#5F9E6E' },
  { key: 'solar', label: 'Solar', color: '#F2B134' },
  { key: 'nuclear', label: 'Nuclear', color: '#5B8DB8' },
  { key: 'other', label: 'Other', color: '#9B8E7C' },
];

/**
 * Glass surface, used by every floating panel.
 *
 * Three things make glass read as glass rather than as a translucent rectangle:
 * saturation (so colour behind it bleeds through warm instead of grey), a bright
 * inner top edge where light would catch the lip, and a shadow soft enough to
 * suggest the panel is floating a few millimetres above the scene rather than
 * stuck to it.
 */
export const CARD_CLASS =
  'rounded-2xl border border-white/70 bg-white/62 backdrop-blur-2xl backdrop-saturate-150 ' +
  'shadow-[inset_0_1px_0_rgba(255,255,255,0.85),inset_0_-1px_0_rgba(255,255,255,0.25),' +
  '0_1px_2px_rgba(28,25,23,0.05),0_16px_40px_-12px_rgba(28,25,23,0.22)]';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function parsePeriod(period) {
  if (!period || typeof period !== 'string') return null;
  const m = period.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2})/);
  if (!m) return null;
  return { year: +m[1], month: +m[2], day: +m[3], hour: +m[4] };
}

export function formatPeriodUtc(period) {
  const p = parsePeriod(period);
  if (!p) return 'Loading UTC';
  return `${MONTHS[p.month - 1]} ${String(p.day).padStart(2, '0')}, ${String(p.hour).padStart(2, '0')}:00 UTC`;
}

export function formatPeriodShort(period) {
  const p = parsePeriod(period);
  if (!p) return '';
  return `${MONTHS[p.month - 1]} ${String(p.day).padStart(2, '0')} ${String(p.hour).padStart(2, '0')}:00`;
}

export function formatDayLabel(period) {
  const p = parsePeriod(period);
  if (!p) return '';
  return `${MONTHS[p.month - 1]} ${String(p.day).padStart(2, '0')}`;
}

export function clampIndex(data, idx) {
  const count = data && Array.isArray(data.periods) ? data.periods.length : 0;
  if (count === 0) return 0;
  return Math.min(Math.max(Number.isFinite(idx) ? idx : 0, 0), count - 1);
}

export function getReserveStatus(reservePct) {
  if (reservePct < 15) {
    return {
      label: 'CRITICAL',
      badgeClass: 'border-red-200 bg-red-50 text-red-700',
      textClass: 'text-red-600',
      barColor: '#EF4444',
      Icon: ShieldAlert,
    };
  }
  if (reservePct < 25) {
    return {
      label: 'WATCH',
      badgeClass: 'border-amber-200 bg-amber-50 text-amber-700',
      textClass: 'text-amber-600',
      barColor: '#F59E0B',
      Icon: AlertTriangle,
    };
  }
  return {
    label: 'NORMAL',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    textClass: 'text-emerald-600',
    barColor: '#10B981',
    Icon: ShieldCheck,
  };
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function emptyFuels() {
  return { gas: 0, wind: 0, solar: 0, nuclear: 0, other: 0 };
}

function fuelTotal(f) {
  return f.gas + f.wind + f.solar + f.nuclear + f.other;
}

/**
 * Per-hour U.S. 6-region totals: demand, fuels, renewable and clean share.
 */
export function computeUs6Series(data) {
  if (!data || !Array.isArray(data.regions) || !Array.isArray(data.periods)) return [];
  return data.periods.map((period, h) => {
    const fuelsGw = emptyFuels();
    let demandGw = 0;
    let rampGwHr = 0;
    let renewGw = 0;
    for (const r of data.regions) {
      const pt = r.series && r.series[h];
      if (!pt) continue;
      demandGw += num(pt.demandGw);
      rampGwHr += num(pt.rampGwHr);
      const f = pt.fuelsGw || {};
      const regionFuels = {
        gas: Math.max(0, num(f.gas)),
        wind: Math.max(0, num(f.wind)),
        solar: Math.max(0, num(f.solar)),
        nuclear: Math.max(0, num(f.nuclear)),
        other: Math.max(0, num(f.other)),
      };
      fuelsGw.gas += regionFuels.gas;
      fuelsGw.wind += regionFuels.wind;
      fuelsGw.solar += regionFuels.solar;
      fuelsGw.nuclear += regionFuels.nuclear;
      fuelsGw.other += regionFuels.other;
      renewGw += (num(pt.renewablePct) / 100) * fuelTotal(regionFuels);
    }
    const total = fuelTotal(fuelsGw);
    const renewablePct = total > 0 ? (renewGw / total) * 100 : 0;
    const nuclearPct = total > 0 ? (fuelsGw.nuclear / total) * 100 : 0;
    return {
      period,
      demandGw,
      rampGwHr,
      fuelsGw,
      totalGenGw: total,
      renewablePct,
      nuclearPct,
      cleanPct: renewablePct + nuclearPct,
    };
  });
}

/**
 * Per-hour series for a single region in the same shape as computeUs6Series.
 */
export function computeRegionSeries(region) {
  if (!region || !Array.isArray(region.series)) return [];
  return region.series.map((pt) => {
    const f = pt.fuelsGw || {};
    const fuelsGw = {
      gas: Math.max(0, num(f.gas)),
      wind: Math.max(0, num(f.wind)),
      solar: Math.max(0, num(f.solar)),
      nuclear: Math.max(0, num(f.nuclear)),
      other: Math.max(0, num(f.other)),
    };
    const total = fuelTotal(fuelsGw);
    const renewablePct = num(pt.renewablePct);
    const nuclearPct = total > 0 ? (fuelsGw.nuclear / total) * 100 : 0;
    return {
      period: pt.period,
      demandGw: num(pt.demandGw),
      rampGwHr: num(pt.rampGwHr),
      fuelsGw,
      totalGenGw: total,
      renewablePct,
      nuclearPct,
      cleanPct: renewablePct + nuclearPct,
    };
  });
}

/**
 * Snapshot for the selected region (or 'US6' aggregate) at an hour, including
 * the What-If AI data center load when it applies to that scope.
 */
export function computeSnapshot(data, hourIndex, regionId, whatIfAiLoadGw, whatIfRegionId) {
  if (!data || !Array.isArray(data.regions) || data.regions.length === 0) return null;
  const idx = clampIndex(data, hourIndex);
  const aiLoad = Math.max(0, num(whatIfAiLoadGw));

  if (regionId === 'US6') {
    const series = computeUs6Series(data);
    const pt = series[idx];
    const capacityGw = data.regions.reduce((acc, r) => acc + num(r.capacityGw), 0);
    const interchangeGw = data.regions.reduce((acc, r) => {
      const p = r.series && r.series[idx];
      return acc + (p ? num(p.interchangeGw) : 0);
    }, 0);
    const appliedDelta = aiLoad;
    const effectiveDemandGw = pt.demandGw + appliedDelta;
    const reserveHeadroomGw = capacityGw - effectiveDemandGw;
    return {
      id: 'US6',
      name: 'U.S. 6-Region Aggregate',
      baseDemandGw: pt.demandGw,
      effectiveDemandGw,
      appliedDelta,
      capacityGw,
      rampGwHr: pt.rampGwHr,
      interchangeGw,
      fuelsGw: pt.fuelsGw,
      totalGenGw: pt.totalGenGw,
      renewablePct: pt.renewablePct,
      cleanPct: pt.cleanPct,
      reserveHeadroomGw,
      reserveHeadroomPct: capacityGw > 0 ? (reserveHeadroomGw / capacityGw) * 100 : 0,
      sparkValues: series.map((s) => s.demandGw),
    };
  }

  const region = data.regions.find((r) => r.id === regionId) || data.regions[0];
  const series = computeRegionSeries(region);
  const pt = series[Math.min(idx, Math.max(series.length - 1, 0))] || {
    demandGw: 0,
    rampGwHr: 0,
    fuelsGw: emptyFuels(),
    totalGenGw: 0,
    renewablePct: 0,
    cleanPct: 0,
  };
  const raw = (region.series && region.series[idx]) || {};
  const capacityGw = num(region.capacityGw);
  const appliedDelta = region.id === whatIfRegionId ? aiLoad : 0;
  const effectiveDemandGw = pt.demandGw + appliedDelta;
  const reserveHeadroomGw = capacityGw - effectiveDemandGw;
  return {
    id: region.id,
    name: region.name || region.id,
    baseDemandGw: pt.demandGw,
    effectiveDemandGw,
    appliedDelta,
    capacityGw,
    rampGwHr: pt.rampGwHr,
    interchangeGw: num(raw.interchangeGw),
    fuelsGw: pt.fuelsGw,
    totalGenGw: pt.totalGenGw,
    renewablePct: pt.renewablePct,
    cleanPct: pt.cleanPct,
    reserveHeadroomGw,
    reserveHeadroomPct: capacityGw > 0 ? (reserveHeadroomGw / capacityGw) * 100 : 0,
    sparkValues: series.map((s) => s.demandGw),
  };
}

/**
 * Rounded "nice" axis ticks between 0 and max.
 */
export function niceTicks(maxValue, count = 4) {
  const max = Math.max(maxValue, 1);
  const rawStep = max / count;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let step;
  if (norm <= 1) step = 1 * mag;
  else if (norm <= 2) step = 2 * mag;
  else if (norm <= 2.5) step = 2.5 * mag;
  else if (norm <= 5) step = 5 * mag;
  else step = 10 * mag;
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top + step * 0.001; v += step) ticks.push(Number(v.toFixed(6)));
  return { ticks, top };
}
