/**
 * Shared constants, palette tokens, campus layout, camera presets, and
 * live EIA metric helpers for the U.S. Grid Control Twin V2 architectural campus.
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

export const REGION_CHARACTER = {
  ERCO: { label: 'ERCOT', sub: 'Texas', features: ['wind', 'gas'] },
  PJM: { label: 'PJM', sub: 'Mid-Atlantic', features: ['nuclear', 'gas', 'datacenter'] },
  CISO: { label: 'CAISO', sub: 'California', features: ['solar', 'gas'] },
  MISO: { label: 'MISO', sub: 'Midcontinent', features: ['gas', 'wind'] },
  SWPP: { label: 'SPP', sub: 'Plains', features: ['wind'] },
  NYIS: { label: 'NYISO', sub: 'New York', features: ['nuclear', 'gas'] }
};

/** Approximate standard-time UTC offsets used to derive local solar hour per region. */
export const REGION_UTC_OFFSET = {
  ERCO: -6,
  PJM: -5,
  CISO: -8,
  MISO: -6,
  SWPP: -6,
  NYIS: -5,
  US6: -6
};

/* ------------------------------------------------------------------ */
/* Camera presets                                                      */
/* ------------------------------------------------------------------ */

export const CAMERA_PRESETS = {
  campus: {
    position: [24.2, 22.4, 30.8],
    target: [-0.2, 0.35, 0.1]
  },
  substations: {
    position: [6.4, 7.6, 9.2],
    target: [-0.8, 0.85, -1.5]
  },
  aicampus: {
    position: [15.4, 7.8, 13.8],
    target: [7.5, 0.9, 4.7]
  },
  top: {
    position: [0.0, 44.0, 0.6],
    target: [0.0, 0.0, 0.0]
  }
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

/** Close-up focus shots when a facility zone is clicked. */
export const ZONE_FOCUS = {
  gas: { position: [5.2, 6.4, 2.2], target: [-1.0, 1.4, -5.6] },
  wind: { position: [-2.6, 7.2, 3.6], target: [-9.0, 2.0, -5.8] },
  solar: { position: [-2.4, 6.2, 13.0], target: [-8.3, 0.3, 5.3] },
  nuclear: { position: [13.6, 6.6, 1.8], target: [7.4, 1.2, -5.6] },
  substation: CAMERA_PRESETS.substations,
  datacenter: CAMERA_PRESETS.aicampus
};

/* ------------------------------------------------------------------ */
/* Campus layout (floor XZ coordinates, platform spans x -13..13, z -9..9) */
/* ------------------------------------------------------------------ */

export const PLATFORM = { width: 26, depth: 18, thickness: 0.7 };

export const ROAD_SEGMENTS = [
  // [xMin, xMax, zMin, zMax]
  [-12.8, 12.45, 0.75, 1.65], // Main east-west spine + loop north edge
  [2.75, 12.45, 7.35, 8.25], // Loop south edge
  [2.75, 3.65, 0.75, 8.25], // Loop west edge
  [11.55, 12.45, 0.75, 8.25], // Loop east edge
  [2.45, 3.35, -8.4, 0.75], // North service road between gas and nuclear
  [-0.95, -0.25, 1.65, 4.0] // Operations center driveway
];

export const LANE_MARKINGS = [
  // [x1, z1, x2, z2] dashed centerlines
  [-12.4, 1.2, 12.0, 1.2],
  [3.2, 1.7, 3.2, 7.8],
  [3.6, 7.8, 12.0, 7.8],
  [12.0, 1.7, 12.0, 7.4],
  [2.9, -8.1, 2.9, 0.7]
];

export const WIND_MOUND = { x: -9.0, z: -5.7, rx: 3.8, ry: 1.0, rz: 3.0 };

export const WIND_TURBINES = [
  { x: -10.9, z: -6.9, phase: 0.0 },
  { x: -8.4, z: -7.6, phase: 1.1 },
  { x: -6.8, z: -5.4, phase: 2.3 },
  { x: -10.3, z: -4.3, phase: 3.4 }
];

export function moundHeightAt(x, z) {
  const dx = (x - WIND_MOUND.x) / WIND_MOUND.rx;
  const dz = (z - WIND_MOUND.z) / WIND_MOUND.rz;
  const v = 1 - dx * dx - dz * dz;
  return v > 0 ? WIND_MOUND.ry * Math.sqrt(v) : 0;
}

export const TRANSMISSION_ROUTES = [
  {
    id: 'wind',
    fuel: 'wind',
    nodes: [
      { kind: 'gantry', x: -6.0, z: -2.5 },
      { kind: 'pylon', x: -4.3, z: -2.2 },
      { kind: 'gantry', x: -2.3, z: -1.65 }
    ]
  },
  {
    id: 'gas',
    fuel: 'gas',
    nodes: [
      { kind: 'gantry', x: -0.4, z: -3.45 },
      { kind: 'gantry', x: -0.4, z: -2.2 }
    ]
  },
  {
    id: 'nuclear',
    fuel: 'nuclear',
    nodes: [
      { kind: 'gantry', x: 7.6, z: -3.55 },
      { kind: 'pylon', x: 5.4, z: -3.0 },
      { kind: 'pylon', x: 3.85, z: -2.55 },
      { kind: 'gantry', x: 0.75, z: -1.95 }
    ]
  },
  {
    id: 'solar',
    fuel: 'solar',
    nodes: [
      { kind: 'gantry', x: -3.9, z: 2.25 },
      { kind: 'pylon', x: -3.15, z: 0.25 },
      { kind: 'gantry', x: -2.15, z: -0.3 }
    ]
  },
  {
    id: 'datacenter',
    fuel: 'demand',
    nodes: [
      { kind: 'gantry', x: 0.75, z: -0.35 },
      { kind: 'pylon', x: 2.15, z: 0.15 },
      { kind: 'gantry', x: 4.15, z: 2.15 }
    ]
  }
];

/** Truck loop around the AI data center block, including a pull-in at the east loading dock. */
export const TRUCK_PATH_POINTS = [
  [4.2, 7.8],
  [6.5, 7.8],
  [9.0, 7.8],
  [11.3, 7.8],
  [12.0, 7.2],
  [12.0, 6.3],
  [11.45, 5.4],
  [11.2, 4.4],
  [11.45, 3.4],
  [12.0, 2.5],
  [12.0, 1.85],
  [11.4, 1.2],
  [8.5, 1.2],
  [5.5, 1.2],
  [3.85, 1.2],
  [3.2, 1.85],
  [3.2, 4.5],
  [3.2, 7.15]
];
export const TRUCK_DOCK_POINT = [11.2, 4.4];

/** Positions where analytics columns rise above each physical zone. */
export const ANALYTICS_ANCHORS = {
  gas: { x: -1.0, y: 1.34, z: -4.6 },
  wind: { x: -9.0, y: 1.02, z: -5.7 },
  solar: { x: -8.3, y: 0.78, z: 5.35 },
  nuclear: { x: 7.5, y: 1.34, z: -5.8 },
  ai: { x: 7.4, y: 1.8, z: 4.4 }
};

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

/**
 * Pre-computes per-region (and US6 aggregate) maxima over the full series so
 * animation intensities can be normalized against each region's own 96h range.
 */
export function computeSeriesStats(data, regionId) {
  const regions = data && Array.isArray(data.regions) ? data.regions : [];
  const useAll = regionId === 'US6' || !regions.some((r) => r.id === regionId);
  const chosen = useAll ? regions : regions.filter((r) => r.id === regionId);
  const len = chosen.reduce((m, r) => Math.max(m, Array.isArray(r.series) ? r.series.length : 0), 0);

  const stats = { gas: 0, wind: 0, solar: 0, nuclear: 0, demand: 0, fuelMax: 0, capacityGw: 0 };
  chosen.forEach((r) => {
    stats.capacityGw += num(r.capacityGw, 0);
  });

  for (let i = 0; i < len; i += 1) {
    const agg = { gas: 0, wind: 0, solar: 0, nuclear: 0, demand: 0 };
    chosen.forEach((r) => {
      const p = readPoint(Array.isArray(r.series) ? r.series[i] : null);
      agg.gas += p.gas;
      agg.wind += p.wind;
      agg.solar += p.solar;
      agg.nuclear += p.nuclear;
      agg.demand += Number.isFinite(p.demandGw) ? p.demandGw : 0;
    });
    stats.gas = Math.max(stats.gas, agg.gas);
    stats.wind = Math.max(stats.wind, agg.wind);
    stats.solar = Math.max(stats.solar, agg.solar);
    stats.nuclear = Math.max(stats.nuclear, agg.nuclear);
    stats.demand = Math.max(stats.demand, agg.demand);
  }
  stats.fuelMax = Math.max(stats.gas, stats.wind, stats.solar, stats.nuclear, 1);
  stats.gas = Math.max(stats.gas, 0.1);
  stats.wind = Math.max(stats.wind, 0.1);
  stats.solar = Math.max(stats.solar, 0.1);
  stats.nuclear = Math.max(stats.nuclear, 0.1);
  stats.demand = Math.max(stats.demand, 1);
  if (stats.capacityGw <= 0) stats.capacityGw = 92;
  return stats;
}

/**
 * Live campus snapshot for the selected Balancing Authority (or US6 aggregate)
 * at the active hour, including What-If AI data center load when it targets
 * the campus currently on screen.
 */
export function computeCampusSnapshot(data, regionId, hourIndex, whatIfAiLoadGw = 0, whatIfRegionId = null) {
  const regions = data && Array.isArray(data.regions) ? data.regions : [];
  const periods = data && Array.isArray(data.periods) ? data.periods : [];
  const hasData = regions.length > 0;
  const isAggregate = regionId === 'US6' || !regions.some((r) => r.id === regionId);
  const chosen = isAggregate ? regions : regions.filter((r) => r.id === regionId);
  const seriesLen = chosen.reduce((m, r) => Math.max(m, Array.isArray(r.series) ? r.series.length : 0), 0);
  const idx = clampIndex(hourIndex, seriesLen || periods.length);

  const agg = { demandGw: 0, rampGwHr: 0, interchangeGw: 0, gas: 0, wind: 0, solar: 0, nuclear: 0, other: 0, capacityGw: 0 };
  chosen.forEach((r) => {
    const p = readPoint(Array.isArray(r.series) ? r.series[idx] : null);
    agg.demandGw += Number.isFinite(p.demandGw) ? p.demandGw : 0;
    agg.rampGwHr += p.rampGwHr;
    agg.interchangeGw += p.interchangeGw;
    agg.gas += p.gas;
    agg.wind += p.wind;
    agg.solar += p.solar;
    agg.nuclear += p.nuclear;
    agg.other += p.other;
    agg.capacityGw += num(r.capacityGw, 0);
  });

  if (!hasData) {
    // Neutral placeholder values while live EIA data loads
    Object.assign(agg, { demandGw: 50, gas: 20, wind: 12, solar: 6, nuclear: 5, other: 7, capacityGw: 92 });
  }

  const resolvedId = isAggregate ? 'US6' : regionId;
  const aiApplies = Number(whatIfAiLoadGw) > 0 && (
    !whatIfRegionId || isAggregate || whatIfRegionId === resolvedId
  );
  const aiGw = aiApplies ? Math.max(0, Math.min(8, num(whatIfAiLoadGw))) : 0;
  const totalGenGw = agg.gas + agg.wind + agg.solar + agg.nuclear + agg.other;
  const totalDemandGw = agg.demandGw + aiGw;
  const capacityGw = agg.capacityGw > 0 ? agg.capacityGw : 92;
  const reserveHeadroomPct = ((capacityGw - totalDemandGw) / capacityGw) * 100;
  const share = (v) => (totalGenGw > 0 ? (v / totalGenGw) * 100 : 0);

  return {
    regionId: resolvedId,
    hasData,
    period: periods[idx] || null,
    hourIndex: idx,
    demandGw: agg.demandGw,
    totalDemandGw,
    aiGw,
    rampGwHr: agg.rampGwHr,
    interchangeGw: agg.interchangeGw,
    capacityGw,
    reserveHeadroomPct,
    totalGenGw,
    fuels: {
      gas: agg.gas,
      wind: agg.wind,
      solar: agg.solar,
      nuclear: agg.nuclear,
      other: agg.other
    },
    shares: {
      gas: share(agg.gas),
      wind: share(agg.wind),
      solar: share(agg.solar),
      nuclear: share(agg.nuclear),
      ai: totalDemandGw > 0 ? (aiGw / totalDemandGw) * 100 : 0
    }
  };
}

/**
 * Approximate local solar state from the EIA UTC period string so the diorama
 * moves through bright daylight, golden hour, and slate dusk.
 */
export function computeSunState(period, regionId) {
  let utcHour = 18;
  if (typeof period === 'string') {
    const m = period.match(/T(\d{1,2})/);
    if (m) utcHour = Number(m[1]);
  }
  const offset = REGION_UTC_OFFSET[regionId] ?? -6;
  const localHour = (((utcHour + offset + 0.5) % 24) + 24) % 24;

  // Elevation proxy: peaks near 12:15 local, slightly shortened winter day
  const elevation = Math.cos((2 * Math.PI * (localHour - 12.25)) / 24) - 0.12;
  const smooth = (a, b, x) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const dayF = smooth(0.06, 0.42, elevation);
  const nightF = 1 - smooth(-0.26, 0.04, elevation);
  const goldenF = Math.max(0, 1 - dayF - nightF);
  // Azimuth: -PI/2 at sunrise (east, +x), 0 at noon (south, +z), +PI/2 at sunset (west, -x)
  const azimuth = Math.max(-1.35, Math.min(1.35, ((localHour - 12.25) / 6.0) * (Math.PI / 2)));

  return { utcHour, localHour, elevation, dayF, nightF, goldenF, azimuth };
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
