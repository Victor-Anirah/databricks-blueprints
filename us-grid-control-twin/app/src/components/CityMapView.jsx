import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Map as MapLibreMap, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre parses tiles in a web worker it loads by URL. Left to itself the URL does
// not survive the production bundle, the worker fails, and the map shows "tiles
// unavailable" while the build stays green. Hand it the URL Vite emits for the
// worker file that ships with the package, so it resolves under base './' too.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

setWorkerUrl(maplibreWorkerUrl);
import { Building2, Loader2, MapPin, Search, X } from 'lucide-react';

/**
 * The ground level.
 *
 * The 3D model answers "how is each regional grid doing right now". It cannot answer
 * "what is actually near me", and that is the question that makes a stranger care.
 * This view puts every operating power plant in the six tracked balancing authorities
 * on a real street map, at its real coordinates, with its real nameplate capacity.
 *
 * Two deliberate constraints:
 *
 *   1. Basemap is OpenFreeMap. No API key, no request limit, commercial use allowed.
 *      The obvious alternative, Google Photorealistic 3D Tiles (what God's Eye View
 *      uses), bills per session and needs a key that a static site must ship to the
 *      browser. A link that takes off would then produce an uncapped invoice.
 *   2. Nothing here is invented. Hourly demand is published per balancing authority,
 *      not per city, so this view deliberately does NOT show city-level demand. It
 *      shows physical plant, which IS published per location, and says where the
 *      numbers come from.
 */

const VECTOR_STYLE = 'https://tiles.openfreemap.org/styles/positron';

/**
 * Real imagery, free and unambiguous.
 *
 * USGS "The National Map" imagery is a work of the U.S. federal government, so it is
 * public domain: no key, no quota, no licensing question. Esri's World Imagery renders
 * similarly but its terms are written around use with Esri products, which is a grey
 * area for a portfolio piece that may end up hosted commercially. Google's
 * Photorealistic 3D Tiles look the best of the three and bill per session against a
 * key that a static site has to ship to the browser.
 */
const IMAGERY_TILES =
  'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}';

/** Terrarium-encoded elevation, free and public, for real relief at state level. */
const DEM_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

const BASEMAPS = [
  { id: 'map', label: 'Map' },
  { id: 'satellite', label: 'Satellite' },
  { id: 'terrain', label: 'Terrain' }
];

/**
 * Glass has to adapt to what is behind it.
 *
 * At 62% white over a pale vector basemap it reads beautifully. Over aerial
 * photography the same material swallowed its own text: the plant count, the legend
 * labels and the unselected basemap buttons all disappeared against dark green
 * terrain. Real glass UI does the same thing, thickening the material over busy
 * content, so the photo variant is heavier and carries a hairline edge.
 */
const GLASS_BASE =
  'rounded-2xl backdrop-blur-2xl backdrop-saturate-150 ' +
  'shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(28,25,23,0.06),' +
  '0_18px_44px_-12px_rgba(28,25,23,0.3)]';

const glass = (overPhoto) =>
  `${GLASS_BASE} ${
    overPhoto
      ? 'border border-white/80 bg-white/[0.88] ring-1 ring-stone-900/5'
      : 'border border-white/70 bg-white/[0.62]'
  }`;

// Matches the warm palette of the 3D model so the two views read as one product.
const TECH_COLORS = {
  nuclear: '#5B8DB8',
  coal: '#6E6358',
  gas: '#E8822E',
  oil: '#8A6A4F',
  wind: '#5F9E6E',
  solar: '#F2B134',
  hydro: '#4D90A8',
  storage: '#9B6BB5',
  geothermal: '#C2603F',
  biomass: '#7D9B5F',
  other: '#9B8E7C'
};

const TECH_LABELS = {
  nuclear: 'Nuclear',
  coal: 'Coal',
  gas: 'Natural gas',
  oil: 'Oil',
  wind: 'Wind',
  solar: 'Solar',
  hydro: 'Hydro',
  storage: 'Battery storage',
  geothermal: 'Geothermal',
  biomass: 'Biomass',
  other: 'Other'
};

const LEGEND_ORDER = ['gas', 'solar', 'wind', 'nuclear', 'coal', 'hydro', 'storage', 'other'];

// A few anchors so a first-time visitor can land somewhere instead of hunting.
const PLACES = [
  { name: 'Houston', center: [-95.37, 29.76], zoom: 9.4 },
  { name: 'Dallas', center: [-96.8, 32.78], zoom: 9.4 },
  { name: 'Chicago', center: [-87.63, 41.88], zoom: 9.6 },
  { name: 'Philadelphia', center: [-75.16, 39.95], zoom: 9.8 },
  { name: 'New York', center: [-74.0, 40.71], zoom: 9.8 },
  { name: 'Los Angeles', center: [-118.24, 34.05], zoom: 9.4 },
  { name: 'Phoenix', center: [-112.07, 33.45], zoom: 9.4 },
  // Relief only reads where there is relief; these two make Terrain mode worth the click.
  { name: 'Denver', center: [-105.2, 39.72], zoom: 9.2 },
  { name: 'Palm Springs', center: [-116.5, 33.86], zoom: 9.8 }
];

const EMPTY_FC = { type: 'FeatureCollection', features: [] };

const BA_LABEL = {
  ERCO: 'ERCOT',
  PJM: 'PJM',
  CISO: 'CAISO',
  MISO: 'MISO',
  SWPP: 'SPP',
  NYIS: 'NYISO'
};

export default function CityMapView({ active, selectedRegionId, data, hourIndex }) {
  const holder = useRef(null);
  const map = useRef(null);
  // Current operator load, read by the rAF pulse loop without restarting it every
  // hour. Declared here, above the `if (!active) return null` below: a hook after
  // that line changes the hook count when the tab opens.
  const loadRef = useRef(0);
  const [status, setStatus] = useState('loading');
  const [meta, setMeta] = useState(null);
  const [picked, setPicked] = useState(null);
  const [query, setQuery] = useState('');
  const [plants, setPlants] = useState(null);
  const [basemap, setBasemap] = useState('map');

  // Load the plant file once, and only when this view is first opened: it is 1.3 MB
  // and most visitors never leave the 3D model.
  useEffect(() => {
    if (!active || plants) return undefined;
    let alive = true;
    fetch('./data/plants.json')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((json) => {
        if (!alive) return;
        setPlants(json.plants || []);
        setMeta({ source: json.source, file: json.sourceFile });
      })
      .catch(() => alive && setStatus('error'));
    return () => {
      alive = false;
    };
  }, [active, plants]);

  const geojson = useMemo(() => {
    if (!plants) return null;
    return {
      type: 'FeatureCollection',
      features: plants.map((p) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
        properties: {
          name: p.name,
          mw: p.mw,
          tech: p.tech,
          ba: p.ba,
          county: p.county,
          state: p.state
        }
      }))
    };
  }, [plants]);

  // Build the map once the container is on screen and the data has arrived.
  useEffect(() => {
    if (!active || !geojson || map.current || !holder.current) return undefined;

    const m = new MapLibreMap({
      container: holder.current,
      style: VECTOR_STYLE,
      center: [-94.5, 38.6],
      zoom: 4.1,
      pitch: 0,
      maxZoom: 17,
      maxBounds: [[-132, 20], [-58, 54]],
      maxPitch: 75,
      attributionControl: { compact: true }
    });
    map.current = m;
    m.addControl(new NavigationControl({ visualizePitch: true }), 'bottom-right');

    m.on('error', () => setStatus('error'));

    m.on('load', () => {
      const layers = m.getStyle().layers || [];
      // Insert imagery above the background and land fills but BELOW roads and labels,
      // so street names and highways still draw on top of the photo. Picking the first
      // line layer is what gives that ordering.
      const firstLine = layers.find((l) => l.type === 'line')?.id;
      const firstSymbol = layers.find((l) => l.type === 'symbol')?.id;

      m.addSource('imagery', {
        type: 'raster',
        tiles: [IMAGERY_TILES],
        tileSize: 256,
        maxzoom: 16,
        attribution: 'Imagery: USGS The National Map'
      });
      m.addLayer(
        {
          id: 'imagery',
          type: 'raster',
          source: 'imagery',
          layout: { visibility: 'none' },
          paint: { 'raster-opacity': 1, 'raster-fade-duration': 300 }
        },
        firstLine || firstSymbol
      );

      // USGS imagery stops at the coastline and serves grey no-data tiles over open
      // water, which looked like a broken map. Paint the vector ocean back over it.
      if (m.getSource('openmaptiles')) {
        m.addLayer(
          {
            id: 'ocean-over-imagery',
            type: 'fill',
            source: 'openmaptiles',
            'source-layer': 'water',
            filter: ['==', ['get', 'class'], 'ocean'],
            layout: { visibility: 'none' },
            paint: { 'fill-color': '#8FB5C9' }
          },
          firstLine || firstSymbol
        );
      }

      m.addSource('dem', {
        type: 'raster-dem',
        tiles: [DEM_TILES],
        tileSize: 256,
        maxzoom: 13,
        encoding: 'terrarium',
        attribution: 'Elevation: AWS Terrain Tiles'
      });

      // Real building footprints, extruded. This is what makes a city read as a city.
      if (m.getSource('openmaptiles')) {
        m.addLayer(
          {
            id: 'buildings-3d',
            source: 'openmaptiles',
            'source-layer': 'building',
            type: 'fill-extrusion',
            minzoom: 13,
            paint: {
              'fill-extrusion-color': '#CFC7B8',
              'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 12],
              'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
              'fill-extrusion-opacity': 0.82
            }
          },
          firstSymbol
        );
      }

      m.addSource('plants', { type: 'geojson', data: geojson });

      // Radius by capacity, colour by fuel. A 4 GW coal station and a 2 MW solar farm
      // should not look the same, so the scale is explicitly by nameplate MW.
      m.addLayer({
        id: 'plants-dot',
        type: 'circle',
        source: 'plants',
        paint: {
          'circle-color': [
            'match',
            ['get', 'tech'],
            ...Object.entries(TECH_COLORS).flatMap(([k, v]) => [k, v]),
            TECH_COLORS.other
          ],
          'circle-radius': [
            'interpolate',
            ['linear'],
            ['zoom'],
            3,
            ['interpolate', ['linear'], ['get', 'mw'], 0, 1.4, 500, 3.2, 4000, 7],
            10,
            ['interpolate', ['linear'], ['get', 'mw'], 0, 3.5, 500, 9, 4000, 22]
          ],
          'circle-opacity': 0.9,
          'circle-stroke-width': 1.2,
          'circle-stroke-color': '#FFFDF8'
        }
      });

      // Motion, kept honest and kept cheap.
      //
      // A still map of 9,253 dots reads as a printed chart. Two animated layers fix that
      // without implying data nobody publishes: a slow radar pulse on the largest
      // stations, which is where the capacity actually is, and a strong ring on whatever
      // is selected. Only ~70 features animate, so the frame cost stays flat.
      m.addLayer({
        id: 'plants-pulse',
        type: 'circle',
        source: 'plants',
        filter: ['>', ['get', 'mw'], 900],
        paint: {
          'circle-color': 'rgba(0,0,0,0)',
          'circle-radius': 10,
          'circle-stroke-width': 1.6,
          'circle-stroke-color': [
            'match',
            ['get', 'tech'],
            ...Object.entries(TECH_COLORS).flatMap(([k, v]) => [k, v]),
            TECH_COLORS.other
          ],
          'circle-stroke-opacity': 0.5
        }
      });
      m.moveLayer('plants-pulse', 'plants-dot');

      m.addSource('selected', { type: 'geojson', data: EMPTY_FC });
      m.addLayer({
        id: 'selected-pulse',
        type: 'circle',
        source: 'selected',
        paint: {
          'circle-color': 'rgba(0,0,0,0)',
          'circle-radius': 14,
          'circle-stroke-width': 2.4,
          'circle-stroke-color': '#F2B134',
          'circle-stroke-opacity': 0.9
        }
      });

      m.on('click', 'plants-dot', (e) => {
        const f = e.features?.[0];
        if (f) setPicked({ ...f.properties, lngLat: e.lngLat });
      });
      m.on('mouseenter', 'plants-dot', () => (m.getCanvas().style.cursor = 'pointer'));
      m.on('mouseleave', 'plants-dot', () => (m.getCanvas().style.cursor = ''));

      setStatus('ready');
    });

    return () => {
      m.remove();
      map.current = null;
    };
  }, [active, geojson]);

  // MapLibre measures the container on creation; if it was hidden the canvas is 0x0.
  useEffect(() => {
    if (active && map.current) setTimeout(() => map.current?.resize(), 60);
  }, [active]);

  // Close the navigation gap: arriving on the map lands you on the operator you were
  // just looking at in the 3D model, instead of dropping you on the whole country and
  // making you find it again.
  const fitRegion = useCallback(
    (regionId, opts = {}) => {
      const m = map.current;
      if (!m || !plants) return;
      const pts = plants.filter((p) => p.ba === regionId);
      if (pts.length < 2) return;
      const lons = pts.map((p) => p.lon);
      const lats = pts.map((p) => p.lat);
      m.fitBounds(
        [
          [Math.min(...lons), Math.min(...lats)],
          [Math.max(...lons), Math.max(...lats)]
        ],
        { padding: { top: 120, bottom: 140, left: 340, right: 360 }, duration: opts.duration ?? 2000 }
      );
    },
    [plants]
  );

  const lastFocus = useRef(null);
  useEffect(() => {
    if (!active || status !== 'ready' || !selectedRegionId) return;
    if (lastFocus.current === selectedRegionId) return;
    lastFocus.current = selectedRegionId;
    fitRegion(selectedRegionId);
  }, [active, status, selectedRegionId, fitRegion]);

  // Basemap modes. Terrain is satellite plus real elevation and a tilted camera,
  // because relief is invisible looking straight down.
  useEffect(() => {
    const m = map.current;
    if (!m || status !== 'ready') return;
    const photo = basemap !== 'map';

    if (m.getLayer('imagery')) {
      m.setLayoutProperty('imagery', 'visibility', photo ? 'visible' : 'none');
    }
    if (m.getLayer('ocean-over-imagery')) {
      m.setLayoutProperty('ocean-over-imagery', 'visibility', photo ? 'visible' : 'none');
    }
    // Pale building tops disappear against aerial photography; darken them on imagery.
    if (m.getLayer('buildings-3d')) {
      m.setPaintProperty('buildings-3d', 'fill-extrusion-color', photo ? '#B9B1A3' : '#CFC7B8');
      m.setPaintProperty('buildings-3d', 'fill-extrusion-opacity', photo ? 0.92 : 0.82);
    }

    if (basemap === 'terrain') {
      m.setTerrain({ source: 'dem', exaggeration: 1.45 });
      if (typeof m.setSky === 'function') {
        m.setSky({
          'sky-color': '#9CC6E8',
          'horizon-color': '#E8DFD0',
          'fog-color': '#F0E9DC',
          'sky-horizon-blend': 0.6,
          'horizon-fog-blend': 0.6,
          'fog-ground-blend': 0.2
        });
      }
      if (m.getPitch() < 40) m.easeTo({ pitch: 58, duration: 1400 });
    } else {
      m.setTerrain(null);
      if (typeof m.setSky === 'function') m.setSky(null);
      if (basemap === 'map' && m.getPitch() > 10) m.easeTo({ pitch: 0, duration: 900 });
    }
  }, [basemap, status]);

  // One rAF loop drives every pulse. Two sine waves out of phase, so the ambient
  // breathing and the selection ring never beat against each other.
  useEffect(() => {
    const m = map.current;
    if (!m || status !== 'ready') return undefined;
    let raf;
    const tick = () => {
      const t = performance.now() / 1000;
      // Rate and depth track how hard the operator is working this hour, so the
      // map reads as loaded or slack at a glance instead of breathing on a timer.
      const load = loadRef.current;
      const rate = 0.75 + load * 1.6;
      const depth = 0.35 + load * 0.65;
      const breathe = 0.5 + 0.5 * Math.sin(t * rate);
      if (m.getLayer('plants-pulse')) {
        m.setPaintProperty('plants-pulse', 'circle-radius', 7 + breathe * depth * 14);
        m.setPaintProperty('plants-pulse', 'circle-stroke-opacity', (0.22 + depth * 0.34) * (1 - breathe));
      }
      if (m.getLayer('selected-pulse')) {
        const s = (t * 0.85) % 1;
        m.setPaintProperty('selected-pulse', 'circle-radius', 13 + s * 34);
        m.setPaintProperty('selected-pulse', 'circle-stroke-opacity', 0.95 * (1 - s));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [status]);

  // Keep the selection ring on whatever is picked.
  useEffect(() => {
    const m = map.current;
    const src = m?.getSource('selected');
    if (!src) return;
    src.setData(
      picked
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                geometry: {
                  type: 'Point',
                  coordinates: [picked.lngLat.lng, picked.lngLat.lat]
                },
                properties: {}
              }
            ]
          }
        : EMPTY_FC
    );
  }, [picked, status]);

  const flyTo = useCallback((center, zoom, pitch = 45) => {
    map.current?.flyTo({ center, zoom, pitch, duration: 2200, essential: true });
  }, []);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2 || !plants) return [];
    return plants
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.county.toLowerCase().includes(q) ||
          p.state.toLowerCase() === q
      )
      .slice(0, 7);
  }, [query, plants]);

  if (!active) return null;

  const overPhoto = basemap !== 'map';
  const GLASS = glass(overPhoto);

  const regionCount = plants
    ? plants.filter((p) => p.ba === selectedRegionId).length
    : 0;

  // Live state of the operator this plant belongs to, straight from the same EIA
  // series the 3D view runs on. This is the only live number the map shows, and it is
  // labelled as operator-level precisely because plant-level hourly output is not published.
  // The operator the map is focused on, at the hour the timeline is sitting on.
  // This is what makes the map move when you press play. It is operator level,
  // and labelled as such, because EIA does not publish plant level hourly output.
  const selectedBaNow = (() => {
    if (!Array.isArray(data?.regions)) return null;
    const r = data.regions.find((x) => x.id === selectedRegionId);
    const pt = r?.series?.[hourIndex];
    const gw = Number(pt?.demandGw);
    const cap = Number(r?.capacityGw) || 0;
    if (!r || !Number.isFinite(gw) || !cap) return null;
    return {
      id: r.id,
      name: r.name || r.id,
      gw,
      cap,
      load: Math.max(0, Math.min(1, gw / cap)),
      sparePct: Math.round(((cap - gw) / cap) * 100),
      period: data.periods?.[hourIndex] || ''
    };
  })();

  loadRef.current = selectedBaNow ? selectedBaNow.load : 0;

  const pickedBaNow = (() => {
    if (!picked || !Array.isArray(data?.regions)) return null;
    const r = data.regions.find((x) => x.id === picked.ba);
    const pt = r?.series?.[hourIndex];
    if (!r || !pt || !Number.isFinite(Number(pt.demandGw))) return null;
    const cap = Number(r.capacityGw) || 0;
    const gw = Number(pt.demandGw);
    return {
      gw: gw.toFixed(1),
      sparePct: cap ? Math.round(((cap - gw) / cap) * 100) : null,
      period: data.periods?.[hourIndex]
    };
  })();

  return (
    <div className="absolute inset-0 z-10 bg-[#F6F1E8]">
      <div ref={holder} className="absolute inset-0" />

      {status !== 'ready' && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className={`flex items-center gap-2 px-5 py-3 text-[12.5px] font-medium text-stone-700 ${glass(basemap !== 'map')}`}>
            {status === 'error' ? (
              'Map tiles unavailable. The 3D view and the report still work.'
            ) : (
              <>
                <Loader2 size={14} className="animate-spin" />
                Loading {plants ? plants.length.toLocaleString() : ''} power plants...
              </>
            )}
          </div>
        </div>
      )}

      {/* Live clock. Reads from the same EIA series the 3D model runs on, so pressing
          play on the timeline visibly moves the map. */}
      {selectedBaNow && (
        <div
          className={`pointer-events-none absolute left-1/2 top-24 z-30 -translate-x-1/2 px-4 py-2.5 ${GLASS}`}
        >
          <div className="flex items-center gap-3.5">
            <div>
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-stone-500">
                {selectedBaNow.name}
              </div>
              <div className="font-mono text-[11px] text-stone-600">
                {selectedBaNow.period.replace('T', '  ')}:00 UTC
              </div>
            </div>
            <div className="h-7 w-px bg-stone-900/10" />
            <div className="text-right">
              <div className="font-mono text-[17px] font-semibold leading-none text-stone-800">
                {selectedBaNow.gw.toFixed(1)}
                <span className="ml-1 text-[10px] font-normal text-stone-500">GW</span>
              </div>
              <div className="mt-1 text-[10px] text-stone-500">
                {selectedBaNow.sparePct}% spare
              </div>
            </div>
          </div>
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-stone-900/10">
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{
                width: `${selectedBaNow.load * 100}%`,
                background: selectedBaNow.load > 0.85 ? '#B4654A' : '#5B8DB8'
              }}
            />
          </div>
          <div className="mt-1.5 text-[9px] uppercase tracking-wider text-stone-400">
            Operator level · EIA hourly
          </div>
        </div>
      )}

      {/* Basemap switcher. Satellite and terrain are what make it look like a place
          rather than a diagram. */}
      <div
        className={`absolute top-24 z-30 flex gap-1 p-1 ${GLASS}`}
        style={{ right: picked ? '21.75rem' : '1.5rem' }}
      >
        {BASEMAPS.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setBasemap(b.id)}
            className={`rounded-xl px-3 py-1.5 text-[11.5px] font-semibold transition ${
              basemap === b.id
                ? 'bg-stone-900 text-white shadow-sm'
                : 'text-stone-700 hover:bg-white/80'
            }`}
          >
            {b.label}
          </button>
        ))}
      </div>

      {/* Find a place. Deliberately plant and county search, not a geocoder, because a
          geocoder is another third-party service with another key and another bill. */}
      <div className="absolute left-5 top-24 z-20 w-[290px]">
        <div className={`${GLASS} p-3`}>
          <div className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-stone-500">
            <MapPin size={12} /> Find the grid near you
          </div>
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-2.5 text-stone-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Plant, county or state (TX)"
              className="w-full rounded-lg border border-stone-200 bg-white py-1.5 pl-8 pr-2 text-[12.5px] text-stone-700 outline-none placeholder:text-stone-400 focus:border-amber-400"
            />
          </div>

          {matches.length > 0 && (
            <div className="mt-2 max-h-56 overflow-auto rounded-lg border border-stone-200 bg-white">
              {matches.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    flyTo([p.lon, p.lat], 12.5);
                    setPicked({ ...p, lngLat: { lng: p.lon, lat: p.lat } });
                    setQuery('');
                  }}
                  className="flex w-full items-center justify-between gap-2 border-b border-stone-100 px-2.5 py-1.5 text-left last:border-0 hover:bg-amber-50"
                >
                  <span className="truncate text-[12px] text-stone-700">{p.name}</span>
                  <span className="shrink-0 text-[10.5px] tabular-nums text-stone-400">
                    {p.mw.toFixed(0)} MW
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-1.5">
            {PLACES.map((c) => (
              <button
                key={c.name}
                type="button"
                onClick={() => flyTo(c.center, c.zoom)}
                className="rounded-md border border-stone-200 bg-white px-2 py-1 text-[11px] font-medium text-stone-600 transition hover:border-amber-400 hover:text-stone-900"
              >
                {c.name}
              </button>
            ))}
          </div>

          <p className="mt-3 border-t border-stone-200 pt-2 text-[10.5px] leading-snug text-stone-500">
            {plants ? (
              <>
                <span className="font-semibold text-stone-700">
                  {plants.length.toLocaleString()}
                </span>{' '}
                operating plants across six grid operators
                {regionCount ? (
                  <>
                    , <span className="font-semibold text-stone-700">{regionCount}</span> in{' '}
                    {BA_LABEL[selectedRegionId] || selectedRegionId}
                  </>
                ) : null}
                . Zoom past street level for buildings.
              </>
            ) : (
              'Loading plant locations...'
            )}
          </p>
        </div>
      </div>

      {/* Legend: identity is never colour alone, so every swatch is named. */}
      <div className={`absolute bottom-28 left-5 z-20 px-3 py-2.5 ${GLASS}`}>
        <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-stone-500">
          Fuel · dot size is capacity
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1">
          {LEGEND_ORDER.map((k) => (
            <span key={k} className="flex items-center gap-1.5 text-[11px] text-stone-600">
              <i
                className="h-2.5 w-2.5 rounded-full ring-1 ring-white"
                style={{ background: TECH_COLORS[k] }}
              />
              {TECH_LABELS[k]}
            </span>
          ))}
        </div>
      </div>

      {picked && (
        <div className={`absolute right-5 top-24 z-20 w-[300px] p-4 ${GLASS}`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                {BA_LABEL[picked.ba] || picked.ba}
              </div>
              <h3 className="mt-0.5 text-[16px] font-bold leading-tight text-stone-900">
                {picked.name}
              </h3>
              <div className="mt-0.5 text-[12px] text-stone-500">
                {picked.county} County, {picked.state}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPicked(null)}
              className="rounded-md p-1 text-stone-400 transition hover:bg-stone-100 hover:text-stone-700"
              aria-label="Close"
            >
              <X size={14} />
            </button>
          </div>

          <div className="mt-3 flex items-end gap-2">
            <span className="text-[30px] font-bold leading-none tabular-nums text-stone-900">
              {Number(picked.mw).toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </span>
            <span className="pb-1 text-[12px] font-medium text-stone-500">MW nameplate</span>
          </div>

          <div className="mt-3 flex items-center gap-2 rounded-lg bg-stone-100/70 px-2.5 py-2">
            <i
              className="h-3 w-3 shrink-0 rounded-full"
              style={{ background: TECH_COLORS[picked.tech] || TECH_COLORS.other }}
            />
            <span className="text-[12px] font-medium text-stone-700">
              {TECH_LABELS[picked.tech] || 'Other'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => flyTo([picked.lngLat.lng, picked.lngLat.lat], 15.2, 60)}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-3 py-2 text-[12.5px] font-semibold text-white transition hover:bg-stone-800"
          >
            <Building2 size={13} /> Drop into the street
          </button>

          {pickedBaNow && (
            <div className="mt-3 rounded-xl border border-stone-900/10 bg-stone-900/[0.04] px-2.5 py-2">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-stone-500">
                {BA_LABEL[picked.ba] || picked.ba} right now
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="text-[17px] font-bold tabular-nums text-stone-900">
                  {pickedBaNow.gw} GW
                </span>
                {pickedBaNow.sparePct !== null && (
                  <span className="text-[11.5px] font-medium text-stone-600">
                    demand · {pickedBaNow.sparePct}% spare
                  </span>
                )}
              </div>
              {pickedBaNow.period && (
                <div className="mt-0.5 text-[10px] text-stone-400">
                  {pickedBaNow.period.replace('T', ' ')}:00 UTC
                </div>
              )}
            </div>
          )}

          <p className="mt-2.5 text-[10px] leading-snug text-stone-500">
            Location and capacity as reported to EIA. Hourly output is published per grid
            operator, not per plant, so this plant has no hourly figure of its own.
          </p>
        </div>
      )}

      <div className="pointer-events-none absolute bottom-24 right-5 z-20 rounded-full border border-white/70 bg-white/60 px-4 py-1.5 text-[10.5px] text-stone-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.8),0_8px_24px_-10px_rgba(28,25,23,0.3)] backdrop-blur-xl backdrop-saturate-150">
        {meta?.source || 'U.S. Energy Information Administration, Form EIA-860M'}
        {meta?.file ? ` · ${meta.file.split('/').pop()}` : ''}
      </div>
    </div>
  );
}
