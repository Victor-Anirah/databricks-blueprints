import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Map as MapLibreMap, NavigationControl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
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

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';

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
  { name: 'Phoenix', center: [-112.07, 33.45], zoom: 9.4 }
];

const BA_LABEL = {
  ERCO: 'ERCOT',
  PJM: 'PJM',
  CISO: 'CAISO',
  MISO: 'MISO',
  SWPP: 'SPP',
  NYIS: 'NYISO'
};

export default function CityMapView({ active, selectedRegionId }) {
  const holder = useRef(null);
  const map = useRef(null);
  const [status, setStatus] = useState('loading');
  const [meta, setMeta] = useState(null);
  const [picked, setPicked] = useState(null);
  const [query, setQuery] = useState('');
  const [plants, setPlants] = useState(null);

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
      style: STYLE_URL,
      center: [-94.5, 38.6],
      zoom: 4.1,
      pitch: 0,
      maxZoom: 17,
      maxBounds: [[-132, 20], [-58, 54]],
      attributionControl: { compact: true }
    });
    map.current = m;
    m.addControl(new NavigationControl({ visualizePitch: true }), 'bottom-right');

    m.on('error', () => setStatus('error'));

    m.on('load', () => {
      // Real building footprints, extruded. This is what makes a city read as a city.
      const firstSymbol = (m.getStyle().layers || []).find((l) => l.type === 'symbol')?.id;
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
              'fill-extrusion-opacity': 0.75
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
          'circle-opacity': 0.88,
          'circle-stroke-width': 1,
          'circle-stroke-color': '#FFFDF8'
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

  const regionCount = plants
    ? plants.filter((p) => p.ba === selectedRegionId).length
    : 0;

  return (
    <div className="absolute inset-0 z-10 bg-[#F6F1E8]">
      <div ref={holder} className="absolute inset-0" />

      {status !== 'ready' && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="flex items-center gap-2 rounded-2xl border border-stone-200 bg-white/95 px-5 py-3 text-[12.5px] font-medium text-stone-600 shadow-lg">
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

      {/* Find a place. Deliberately plant and county search, not a geocoder, because a
          geocoder is another third-party service with another key and another bill. */}
      <div className="absolute left-5 top-24 z-20 w-[290px]">
        <div className="rounded-2xl border border-stone-200 bg-[#FFFDF8]/96 p-3 shadow-lg backdrop-blur">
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
      <div className="absolute bottom-28 left-5 z-20 rounded-2xl border border-stone-200 bg-[#FFFDF8]/96 px-3 py-2.5 shadow-lg backdrop-blur">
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
        <div className="absolute right-5 top-24 z-20 w-[300px] rounded-2xl border border-stone-200 bg-[#FFFDF8] p-4 shadow-xl">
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

          <p className="mt-2.5 text-[10px] leading-snug text-stone-400">
            Location and capacity as reported to EIA. Hourly output is published per grid
            operator, not per plant, so no hourly figure is shown here.
          </p>
        </div>
      )}

      <div className="pointer-events-none absolute bottom-5 left-1/2 z-20 -translate-x-1/2 rounded-full border border-stone-200 bg-[#FFFDF8]/92 px-4 py-1.5 text-[10.5px] text-stone-500 shadow-sm backdrop-blur">
        {meta?.source || 'U.S. Energy Information Administration, Form EIA-860M'}
        {meta?.file ? ` · ${meta.file.split('/').pop()}` : ''}
      </div>
    </div>
  );
}
