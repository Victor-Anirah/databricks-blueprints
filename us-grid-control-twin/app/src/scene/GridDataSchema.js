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
  // Warm architectural model. Cream ground, brown structures, gold and amber
  // accents, navy reserved for UI chrome so the page still reads as Victor's brand.
  sky: '#F6F1E8',
  skyAlt: '#EFE7DB',
  slab: '#EDE6DA',
  slabSide: '#DCD1C0',
  concrete: '#E3DACB',
  concreteDark: '#C9BCA6',
  ground: '#E8E0D2',
  navy: '#1F2A37',
  navyDeep: '#141C26',
  navySoft: '#33404F',
  gold: '#F2B134',
  goldDeep: '#D98C1F',
  amber: '#E8822E',
  coral: '#D9503F',
  blue: '#5B8DB8',
  emerald: '#5F9E6E',
  brown: '#6B4F3A',
  brownDeep: '#4A3527',
  brownSoft: '#8A6A4F',
  steel: '#9B8E7C',
  steelDark: '#6E6358',
  cable: '#7A6B59',
  white: '#FFFDF8',
  muted: '#8A8276',
  ink: '#33302B'
};

export const FUEL_COLORS = {
  gas: '#E8822E',
  wind: '#5F9E6E',
  solar: '#F2B134',
  nuclear: '#5B8DB8',
  other: '#9B8E7C'
};

export const FUEL_LABELS = {
  gas: 'Gas',
  wind: 'Wind',
  solar: 'Solar',
  nuclear: 'Nuclear',
  ai: 'AI Load'
};

export const DEFAULT_REGIONS = [
  { id: 'ERCO', name: 'ERCOT Texas', x: -0.682, z: 1.785, capacityGw: 92.0 },
  { id: 'PJM', name: 'PJM Mid-Atlantic', x: 3.736, z: -0.938, capacityGw: 165.0 },
  { id: 'CISO', name: 'CAISO California', x: -5.188, z: 0.091, capacityGw: 56.0 },
  { id: 'MISO', name: 'MISO Midcontinent', x: 0.942, z: -1.543, capacityGw: 132.0 },
  { id: 'SWPP', name: 'SPP Plains', x: -0.726, z: -0.635, capacityGw: 62.0 },
  { id: 'NYIS', name: 'NYISO New York', x: 4.386, z: -1.785, capacityGw: 38.0 }
];

export const DEFAULT_CORRIDORS = [
  { from: 'ERCO', to: 'SWPP' },
  { from: 'SWPP', to: 'MISO' },
  { from: 'MISO', to: 'PJM' },
  { from: 'PJM', to: 'NYIS' },
  { from: 'CISO', to: 'SWPP' },
  { from: 'MISO', to: 'ERCO' }
];




/**
 * What physically sits in each region, so the model shows recognisable plant
 * instead of six identical blocks. Chosen from each BA's actual fuel mix in the
 * current EIA window, not for looks: SPP and CAISO really are wind and solar heavy,
 * PJM really is gas and nuclear dominated.
 */
export const REGION_CHARACTER = {
  ERCO: { label: 'ERCOT', sub: 'Texas', features: ['wind', 'gas'] },
  PJM: { label: 'PJM', sub: 'Mid-Atlantic', features: ['nuclear', 'gas', 'datacenter'] },
  CISO: { label: 'CAISO', sub: 'California', features: ['solar', 'gas'] },
  MISO: { label: 'MISO', sub: 'Midcontinent', features: ['gas', 'wind'] },
  SWPP: { label: 'SPP', sub: 'Plains', features: ['wind'] },
  NYIS: { label: 'NYISO', sub: 'New York', features: ['nuclear', 'gas'] }
};

/* ------------------------------------------------------------------ */
/* Map geometry                                                        */
/* ------------------------------------------------------------------ */

/**
 * Simplified Lower 48 coastline and border, projected from real lon/lat.
 * Generated, not sketched: an earlier hand-drawn outline had a spiked Florida and a
 * wrong Gulf, which is exactly the kind of thing a US viewer spots instantly and then
 * stops trusting the data. Balancing authorities below use the SAME projection, so the
 * map and the sites cannot drift apart.
 * Decorative only: no number on screen is derived from it. It exists so the six
 * balancing authorities sit somewhere recognisable. x is east-west (negative is
 * west), z is north-south (negative is north), matching DEFAULT_REGIONS.
 */
export const US_OUTLINE_XZ = [
  [-6.249, -3.418], [-6.141, -2.692], [-6.097, -1.936], [-6.184, -1.482],
  [-6.054, -0.998], [-5.751, -0.212], [-5.447, 0.333], [-5.361, 0.787],
  [-4.906, 0.938], [-4.603, 1.392], [-4.083, 1.331], [-3.281, 1.755],
  [-2.675, 1.755], [-2.307, 1.603], [-1.96, 1.966], [-1.549, 2.45],
  [-1.202, 2.208], [-0.704, 3.237], [-0.336, 3.388], [-0.292, 2.813],
  [0.184, 2.45], [0.444, 2.239], [1.051, 2.39], [1.397, 2.36],
  [1.7, 2.027], [2.35, 2.239], [2.567, 2.117], [2.827, 2.45],
  [3.0, 3.086], [3.195, 3.6], [3.411, 3.418], [3.346, 2.783],
  [3.13, 1.936], [3.238, 1.543], [3.671, 0.998], [4.3, 0.575],
  [4.408, 0.03], [4.516, -0.514], [4.733, -1.028], [5.188, -1.27],
  [5.599, -1.422], [5.426, -1.785], [6.249, -2.329], [5.772, -3.116],
  [5.274, -2.39], [4.581, -2.39], [4.126, -1.966], [3.606, -1.875],
  [2.913, -1.392], [2.762, -1.573], [2.892, -2.48], [2.48, -2.843],
  [1.614, -3.388], [0.769, -2.904], [0.141, -3.6], [-1.765, -3.6],
  [-4.581, -3.6], [-5.881, -3.6]
];

/* ------------------------------------------------------------------ */
/* Camera presets                                                      */
/* ------------------------------------------------------------------ */

export const CAMERA_PRESETS = {
  campus: { position: [5.4, 10.2, 14.6], target: [0.0, 0.0, 0.1] },
  substations: { position: [-1.8, 4.6, 7.2], target: [-1.4, 0.3, 2.2] },
  aicampus: { position: [8.2, 4.4, 4.8], target: [3.4, 0.3, -0.4] },
  top: { position: [0.0, 14.0, 0.4], target: [0.0, 0.0, 0.0] }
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
  // Warm ramp. The old default was a cold blue that fought the cream model and made
  // a healthy grid look like a different product from a stressed one.
  if (reserveHeadroomPct < 25 || aiDeltaGw >= 5.5) return PALETTE.coral;
  if (reserveHeadroomPct < 36 || aiDeltaGw >= 2.0) return PALETTE.amber;
  return PALETTE.goldDeep;
}
