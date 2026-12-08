/**
 * Shared constants, palette tokens, map geometry, camera presets, and live EIA
 * metric helpers for the U.S. Grid Control Twin.
 *
 * The floor is the Lower 48, not a generic campus. The data is six balancing
 * authorities spread across the country, so the geography carries meaning that a
 * single site cannot: ERCOT and CAISO behave differently because they ARE different
 * places. Decorative buildings were considered and dropped for that reason.
 */

export const PALETTE = {
  navy: '#0C1D33',
  navyDeep: '#071220',
  navySoft: '#112A46',
  gold: '#F5B942',
  goldDeep: '#D97706',
  blue: '#60A5FA',
  emerald: '#10B981',
  coral: '#EF4444',
  amber: '#F59E0B',
  white: '#F8FAFC',
  muted: '#64748B',
  // Light architectural diorama tones
  sky: '#EEF2F6',
  skyAlt: '#E2E8F0',
  slab: '#E8EDF2',
  slabSide: '#CBD5E1',
  concrete: '#D9DEE5',
  concreteDark: '#BFC7D1',
  gravel: '#CDD3DA',
  asphalt: '#5E6875',
  marking: '#F1F5F9',
  steel: '#7B8794',
  steelDark: '#4B5563',
  cable: '#334155',
  sage: '#CBD8C4',
  leaf: '#8DB597',
  leafDeep: '#6E9E7B',
  trunk: '#8B6B4A'
};

export const FUEL_COLORS = {
  gas: '#E08A1E',
  wind: '#10B981',
  solar: '#F5B942',
  nuclear: '#3B82F6',
  ai: '#0C1D33'
};

export const FUEL_LABELS = {
  gas: 'Gas',
  wind: 'Wind',
  solar: 'Solar',
  nuclear: 'Nuclear',
  ai: 'AI Load'
};

export const DEFAULT_REGIONS = [
  { id: 'ERCO', name: 'ERCOT Texas', x: -1.4, z: 2.4, capacityGw: 92.0 },
  { id: 'PJM', name: 'PJM East', x: 3.2, z: -0.4, capacityGw: 165.0 },
  { id: 'CISO', name: 'CAISO California', x: -4.4, z: 0.5, capacityGw: 56.0 },
  { id: 'MISO', name: 'MISO Midcontinent', x: 1.0, z: -0.8, capacityGw: 132.0 },
  { id: 'SWPP', name: 'SPP Plains', x: -1.2, z: -0.2, capacityGw: 62.0 },
  { id: 'NYIS', name: 'NYISO New York', x: 4.4, z: -1.6, capacityGw: 38.0 }
];

export const DEFAULT_CORRIDORS = [
  { from: 'ERCO', to: 'SWPP' },
  { from: 'SWPP', to: 'MISO' },
  { from: 'MISO', to: 'PJM' },
  { from: 'PJM', to: 'NYIS' },
  { from: 'CISO', to: 'SWPP' },
  { from: 'MISO', to: 'ERCO' }
];



/* ------------------------------------------------------------------ */
/* Map geometry                                                        */
/* ------------------------------------------------------------------ */

/**
 * Simplified Lower 48 coastline and border, as [x, z] floor coordinates.
 * Decorative only: no number on screen is derived from it. It exists so the six
 * balancing authorities sit somewhere recognisable. x is east-west (negative is
 * west), z is north-south (negative is north), matching DEFAULT_REGIONS.
 */
export const US_OUTLINE_XZ = [
  [-6.20, -3.00], [-6.05, -2.20], [-6.30, -1.40], [-6.00, -0.60], [-5.60, 0.20],
  [-5.00, 0.90], [-4.60, 1.50], [-3.80, 1.62], [-3.00, 1.72], [-2.40, 1.90],
  [-2.00, 2.40], [-1.60, 2.90], [-1.10, 3.20], [-0.60, 3.00], [0.00, 2.62],
  [0.70, 2.60], [1.40, 2.52], [2.00, 2.60], [2.50, 2.70], [2.82, 3.20],
  [3.00, 3.58], [3.20, 3.00], [3.10, 2.40], [3.60, 1.90], [4.00, 1.30],
  [4.40, 0.70], [4.80, 0.10], [5.20, -0.50], [5.42, -1.10], [5.58, -1.80],
  [4.80, -2.00], [4.20, -1.90], [3.60, -2.20], [3.00, -2.40], [2.40, -2.10],
  [1.80, -2.40], [1.20, -2.60], [0.40, -2.80], [-0.60, -2.90], [-1.60, -2.92],
  [-2.80, -3.00], [-4.00, -3.00], [-5.20, -3.00]
];

/* ------------------------------------------------------------------ */
/* Camera presets                                                      */
/* ------------------------------------------------------------------ */

export const CAMERA_PRESETS = {
  campus: { position: [0.0, 11.5, 12.8], target: [-0.2, 0.0, 0.2] },
  substations: { position: [-3.6, 6.2, 7.4], target: [-1.4, 0.0, 2.0] },
  aicampus: { position: [6.2, 6.0, 5.6], target: [3.4, 0.0, -0.6] },
  top: { position: [0.0, 16.5, 0.35], target: [0.0, 0.0, 0.0] }
};

/** Backwards compatible aliases: overview and campus share the hero shot, ERCO maps to substations, PJM maps to aicampus. */
export const CAMERA_PRESET_ALIASES = {
  overview: 'campus',
  campus: 'campus',
  substations: 'substations',
  ERCO: 'substations',
  aicampus: 'aicampus',
  PJM: 'aicampus',
  top: 'top'
};

export function resolveCameraPresetKey(preset) {
  return CAMERA_PRESET_ALIASES[preset] || 'campus';
}


/* ------------------------------------------------------------------ */
/* Live EIA metric helpers                                             */
/* ------------------------------------------------------------------ */

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clampIndex(idx, len) {
  if (!len) return 0;
  const i = Number.isFinite(Number(idx)) ? Math.floor(Number(idx)) : 0;
  return Math.max(0, Math.min(len - 1, i));
}

function readPoint(point) {
  const f = (point && point.fuelsGw) || {};
  return {
    demandGw: num(point && point.demandGw, NaN),
    rampGwHr: num(point && point.rampGwHr, 0),
    interchangeGw: num(point && point.interchangeGw, 0),
    gas: Math.max(0, num(f.gas)),
    wind: Math.max(0, num(f.wind)),
    solar: Math.max(0, num(f.solar)),
    nuclear: Math.max(0, num(f.nuclear)),
    other: Math.max(0, num(f.other))
  };
}




/* ------------------------------------------------------------------ */
/* Backwards compatible V1 helpers                                     */
/* ------------------------------------------------------------------ */

export function computeRegionMetrics(region, hourIndex, whatIfAiLoadGw = 0, whatIfRegionId = null) {
  const safeRegion = region || DEFAULT_REGIONS[0];
  const series = Array.isArray(safeRegion.series) ? safeRegion.series : [];
  const point = series[clampIndex(hourIndex, series.length)] || null;
  const p = readPoint(point);
  const capacityGw = num(safeRegion.capacityGw, 0) > 0 ? num(safeRegion.capacityGw) : 80;
  const baseDemandGw = Number.isFinite(p.demandGw) ? p.demandGw : capacityGw * 0.55;
  const aiDeltaGw = safeRegion.id === whatIfRegionId ? Math.max(0, num(whatIfAiLoadGw)) : 0;
  const totalDemandGw = baseDemandGw + aiDeltaGw;
  const reserveHeadroomPct = ((capacityGw - totalDemandGw) / capacityGw) * 100;
  let peakDemandGw = totalDemandGw;
  series.forEach((s) => {
    const v = num(s && s.demandGw, NaN);
    if (Number.isFinite(v) && v > peakDemandGw) peakDemandGw = v;
  });
  return {
    id: safeRegion.id,
    name: safeRegion.name || safeRegion.id,
    capacityGw,
    baseDemandGw,
    aiDeltaGw,
    totalDemandGw,
    peakDemandGw,
    reserveHeadroomPct,
    rampGwHr: p.rampGwHr,
    interchangeGw: p.interchangeGw,
    fuelsGw: { gas: p.gas, wind: p.wind, solar: p.solar, nuclear: p.nuclear, other: p.other },
    renewablePct: Math.max(0, Math.min(100, num(point && point.renewablePct, 0))),
    hasLiveData: Boolean(point)
  };
}

export function getStressColor(reserveHeadroomPct, aiDeltaGw = 0) {
  if (reserveHeadroomPct < 25 || aiDeltaGw >= 5.5) return PALETTE.coral;
  if (reserveHeadroomPct < 36 || aiDeltaGw >= 2.0) return PALETTE.amber;
  return PALETTE.blue;
}
