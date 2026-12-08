import React, { Component, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame } from '@react-three/fiber';
import { Html, Line, OrbitControls, RoundedBox } from '@react-three/drei';
import {
  CAMERA_PRESETS,
  DEFAULT_CORRIDORS,
  DEFAULT_REGIONS,
  FUEL_COLORS,
  FUEL_LABELS,
  PALETTE,
  REGION_CHARACTER,
  US_OUTLINE_XZ,
  computeRegionMetrics,
  getStressColor,
  resolveCameraPresetKey
} from './GridDataSchema';

/**
 * U.S. Grid Control Twin, operations floor.
 *
 * A warm architectural model of the Lower 48 with recognisable plant standing on
 * it: lattice pylons, wind rows, solar fields, gas stacks, a data center. The
 * objects are not decoration. Which ones appear in a region comes from that
 * region's real fuel mix, and every height, colour and pulse is driven by the EIA
 * series in grid_data.json.
 *
 * Geography is deliberate. The six balancing authorities diverge BECAUSE they are
 * different places, and an abstract site throws that away.
 */

const COL_W = 0.3;
const COL_MIN_H = 0.22;
const COL_MAX_H = 1.75;
const FUEL_ORDER = ['gas', 'wind', 'solar', 'nuclear'];

/** Lightweight error boundary so a WebGL failure never takes down the app shell. */
class SceneErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#F6F1E8]">
          <div className="max-w-sm rounded-2xl border border-stone-200 bg-white px-5 py-4 text-[12.5px] shadow-sm">
            <div className="mb-1 font-semibold text-stone-700">3D view unavailable</div>
            <p className="text-stone-500">
              This browser could not start WebGL. Every number is still in the Report tab.
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

/* ------------------------------------------------------------------ */
/* Plant objects                                                       */
/* ------------------------------------------------------------------ */

/** Steel lattice transmission pylon. Reads as "grid" faster than any label. */
function Pylon({ position, scale = 1 }) {
  return (
    <group position={position} scale={scale}>
      {[-0.07, 0.07].map((dx) =>
        [-0.07, 0.07].map((dz) => (
          <mesh key={`${dx}-${dz}`} position={[dx, 0.3, dz]} castShadow>
            <boxGeometry args={[0.016, 0.6, 0.016]} />
            <meshStandardMaterial color={PALETTE.steelDark} roughness={0.7} />
          </mesh>
        ))
      )}
      {[0.22, 0.42].map((y) => (
        <mesh key={y} position={[0, y, 0]} castShadow>
          <boxGeometry args={[0.3, 0.015, 0.03]} />
          <meshStandardMaterial color={PALETTE.steelDark} roughness={0.7} />
        </mesh>
      ))}
      <mesh position={[0, 0.6, 0]} castShadow>
        <boxGeometry args={[0.04, 0.05, 0.04]} />
        <meshStandardMaterial color={PALETTE.steel} roughness={0.7} />
      </mesh>
    </group>
  );
}

/** Wind turbine. Rotor speed tracks how much wind the region is actually producing. */
function Turbine({ position, output = 0, scale = 1 }) {
  const rotor = useRef();
  useFrame((_, delta) => {
    if (rotor.current) rotor.current.rotation.z += delta * (0.4 + output * 2.4);
  });
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.26, 0]} castShadow>
        <cylinderGeometry args={[0.015, 0.025, 0.52, 8]} />
        <meshStandardMaterial color={PALETTE.white} roughness={0.55} />
      </mesh>
      <group ref={rotor} position={[0, 0.53, 0.03]}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} rotation={[0, 0, (i * Math.PI * 2) / 3]} castShadow>
            <boxGeometry args={[0.015, 0.22, 0.008]} />
            <meshStandardMaterial color={PALETTE.white} roughness={0.5} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** Tilted solar array. */
function SolarField({ position, scale = 1 }) {
  return (
    <group position={position} scale={scale}>
      {[0, 1, 2].map((r) =>
        [0, 1, 2].map((c) => (
          <mesh
            key={`${r}-${c}`}
            position={[(c - 1) * 0.15, 0.05, (r - 1) * 0.14]}
            rotation={[-0.55, 0, 0]}
            castShadow
          >
            <boxGeometry args={[0.13, 0.085, 0.012]} />
            <meshStandardMaterial color={PALETTE.navySoft} roughness={0.35} metalness={0.25} />
          </mesh>
        ))
      )}
    </group>
  );
}

/** Gas plant: a low hall with two stacks. */
function GasPlant({ position, scale = 1 }) {
  return (
    <group position={position} scale={scale}>
      <RoundedBox args={[0.34, 0.16, 0.24]} radius={0.02} smoothness={3} position={[0, 0.08, 0]} castShadow>
        <meshStandardMaterial color={PALETTE.brownSoft} roughness={0.85} />
      </RoundedBox>
      {[-0.08, 0.04].map((dx) => (
        <mesh key={dx} position={[dx, 0.26, -0.06]} castShadow>
          <cylinderGeometry args={[0.022, 0.028, 0.36, 10]} />
          <meshStandardMaterial color={PALETTE.concreteDark} roughness={0.8} />
        </mesh>
      ))}
    </group>
  );
}

/** Nuclear: the containment dome everyone recognises. */
function NuclearDome({ position, scale = 1 }) {
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.09, 0]} castShadow>
        <cylinderGeometry args={[0.12, 0.13, 0.18, 16]} />
        <meshStandardMaterial color={PALETTE.concrete} roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.18, 0]} castShadow>
        <sphereGeometry args={[0.12, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color={PALETTE.white} roughness={0.8} />
      </mesh>
    </group>
  );
}

/** Data center: the load that is actually changing the grid. Gold so it stands out. */
function DataCenter({ position, scale = 1, hot = false }) {
  return (
    <group position={position} scale={scale}>
      <RoundedBox args={[0.42, 0.13, 0.22]} radius={0.018} smoothness={3} position={[0, 0.065, 0]} castShadow>
        <meshStandardMaterial
          color={hot ? PALETTE.gold : PALETTE.white}
          roughness={0.7}
          emissive={hot ? PALETTE.gold : '#000000'}
          emissiveIntensity={hot ? 0.28 : 0}
        />
      </RoundedBox>
      {[-0.12, 0, 0.12].map((dx) => (
        <mesh key={dx} position={[dx, 0.145, 0]} castShadow>
          <boxGeometry args={[0.06, 0.03, 0.08]} />
          <meshStandardMaterial color={PALETTE.steel} roughness={0.7} />
        </mesh>
      ))}
    </group>
  );
}

const FEATURE_SLOTS = [
  [-0.52, 0.34],
  [0.5, 0.36],
  [-0.46, -0.34],
  [0.48, -0.3]
];

function RegionPlant({ features, fuels, hotDataCenter }) {
  const windOut = Math.min(1, (fuels.wind || 0) / 25);
  return (
    <group>
      {features.map((f, i) => {
        const [x, z] = FEATURE_SLOTS[i] || FEATURE_SLOTS[0];
        const pos = [x, 0, z];
        if (f === 'wind') {
          return (
            <group key={f}>
              <Turbine position={[x - 0.1, 0, z]} output={windOut} scale={0.9} />
              <Turbine position={[x + 0.1, 0, z + 0.08]} output={windOut} scale={0.75} />
            </group>
          );
        }
        if (f === 'solar') return <SolarField key={f} position={pos} scale={0.95} />;
        if (f === 'gas') return <GasPlant key={f} position={pos} scale={0.95} />;
        if (f === 'nuclear') return <NuclearDome key={f} position={pos} scale={0.9} />;
        if (f === 'datacenter') return <DataCenter key={f} position={pos} scale={0.95} hot={hotDataCenter} />;
        return null;
      })}
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Floor                                                               */
/* ------------------------------------------------------------------ */

function MapFloor() {
  // The country as a solid extruded landmass, not a stroke drawn on a big beige slab.
  // The old version put a thin line on a 17x10 plane, so ~40% of the canvas was empty
  // and the outline vanished at normal zoom. A shape with real thickness and a bevelled
  // edge catches the key light, which is what makes it read as a physical model.
  const geometry = useMemo(() => {
    const shape = new THREE.Shape();
    // Shape is built in XY, then laid flat by rotating -90deg about X, which maps
    // shape-y onto world -z. Hence the negated z here.
    US_OUTLINE_XZ.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.05,
      bevelSegments: 2,
      curveSegments: 2
    });
    geo.rotateX(-Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
  }, []);

  return (
    <group position={[0, -0.34, 0]}>
      <mesh geometry={geometry} castShadow receiveShadow>
        <meshStandardMaterial color={PALETTE.slab} roughness={0.94} metalness={0} />
      </mesh>
      {/* A soft ground plane under the landmass so the shadow has somewhere to land. */}
      <mesh position={[0, -0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[16, 48]} />
        <meshStandardMaterial color={PALETTE.skyAlt} roughness={1} />
      </mesh>
    </group>
  );
}

/** Region name painted flat on the ground, the way a site plan labels its zones. */
function FloorLabel({ x, z, text }) {
  return (
    <Html
      position={[x, 0.012, z + 0.74]}
      transform
      rotation={[-Math.PI / 2, 0, 0]}
      scale={0.3}
      zIndexRange={[2, 0]}
      occlude={false}
    >
      <div className="pointer-events-none select-none whitespace-nowrap text-[13px] font-bold uppercase tracking-[0.34em] text-stone-600/85">
        {text}
      </div>
    </Html>
  );
}

/* ------------------------------------------------------------------ */
/* Transmission corridors                                              */
/* ------------------------------------------------------------------ */

function Corridor({ from, to, intensity }) {
  const dot = useRef();
  const curve = useMemo(
    () =>
      new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(from.x, 0.55, from.z),
        new THREE.Vector3((from.x + to.x) / 2, 1.15, (from.z + to.z) / 2),
        new THREE.Vector3(to.x, 0.55, to.z)
      ),
    [from.x, from.z, to.x, to.z]
  );
  const points = useMemo(() => curve.getPoints(32).map((v) => [v.x, v.y, v.z]), [curve]);

  useFrame((state) => {
    if (!dot.current) return;
    const speed = 0.1 + Math.min(0.5, Math.abs(intensity) * 0.09);
    const p = curve.getPoint((state.clock.elapsedTime * speed) % 1);
    dot.current.position.set(p.x, p.y, p.z);
  });

  return (
    <group>
      <Line points={points} color={PALETTE.cable} lineWidth={1.2} transparent opacity={0.45} />
      <mesh ref={dot}>
        <sphereGeometry args={[0.05, 10, 10]} />
        <meshStandardMaterial color={PALETTE.gold} emissive={PALETTE.gold} emissiveIntensity={0.5} />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Region site                                                         */
/* ------------------------------------------------------------------ */

function RegionSite({ region, metrics, selected, showCallout, analytics, onSelect, onShowOnMap }) {
  const [hovered, setHovered] = useState(false);
  const col = useRef();
  const character = REGION_CHARACTER[region.id] || { label: region.id, sub: '', features: ['gas'] };

  const load = Math.max(0, Math.min(1.3, metrics.totalDemandGw / Math.max(1, metrics.capacityGw)));
  const targetH = Math.max(COL_MIN_H, load * COL_MAX_H);
  const stress = getStressColor(metrics.reserveHeadroomPct, metrics.aiDeltaGw);
  const stressed = metrics.reserveHeadroomPct < 36 || metrics.aiDeltaGw > 0;

  useFrame(() => {
    if (!col.current) return;
    const h = THREE.MathUtils.lerp(col.current.scale.y, analytics ? 0.06 : targetH, 0.12);
    col.current.scale.y = h;
    col.current.position.y = h / 2;
  });

  const fuels = metrics.fuelsGw || {};
  const fuelMax = Math.max(1, ...FUEL_ORDER.map((k) => fuels[k] || 0));
  const colTop = Math.max(COL_MIN_H, targetH);

  return (
    <group position={[region.x, 0, region.z]}>
      {/* Site apron. Generous click target, and it grounds the plant on the map. */}
      <mesh
        position={[0, 0.02, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(region.id);
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          setHovered(false);
          document.body.style.cursor = 'auto';
        }}
        receiveShadow
      >
        <circleGeometry args={[0.78, 44]} />
        <meshStandardMaterial
          color={selected ? PALETTE.gold : PALETTE.ground}
          transparent
          opacity={selected ? 0.55 : hovered ? 0.6 : 0.42}
          roughness={1}
        />
      </mesh>

      {!analytics && <group scale={1.55}><RegionPlant features={character.features} fuels={fuels} hotDataCenter={metrics.aiDeltaGw > 0} /></group>}

      {/* Demand column, with a pylon beside it so the site reads as grid infrastructure. */}
      <mesh ref={col} position={[0, targetH / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[COL_W, 1, COL_W]} />
        <meshStandardMaterial color={stress} roughness={0.45} metalness={0.05} />
      </mesh>
      {!analytics && <Pylon position={[0.3, 0, -0.14]} scale={1.25} />}

      {metrics.aiDeltaGw > 0 && !analytics && (
        <mesh position={[0, colTop + 0.07, 0]} castShadow>
          <boxGeometry args={[COL_W * 1.15, 0.07, COL_W * 1.15]} />
          <meshStandardMaterial color={PALETTE.coral} roughness={0.5} />
        </mesh>
      )}

      {analytics &&
        FUEL_ORDER.map((fuel, i) => {
          const h = Math.max(0.05, ((fuels[fuel] || 0) / fuelMax) * 1.7);
          return (
            <mesh key={fuel} position={[(i - 1.5) * 0.26, h / 2, 0.42]} castShadow>
              <boxGeometry args={[0.17, h, 0.17]} />
              <meshStandardMaterial color={FUEL_COLORS[fuel]} roughness={0.5} />
            </mesh>
          );
        })}

      {analytics && (
        <Html position={[0, 2.0, 0.42]} center distanceFactor={9} zIndexRange={[14, 0]}>
          <div className="pointer-events-none flex gap-2 rounded-lg border border-stone-200 bg-white/95 px-2 py-1 shadow-sm">
            {FUEL_ORDER.map((f) => (
              <span key={f} className="flex items-center gap-1 whitespace-nowrap text-[9px] text-stone-600">
                <i className="h-2 w-2 rounded-sm" style={{ background: FUEL_COLORS[f] }} />
                {FUEL_LABELS?.[f] || f} {(fuels[f] || 0).toFixed(1)}
              </span>
            ))}
          </div>
        </Html>
      )}

      {/* Callout chip on a leader line, anchored to the column it describes. */}
      {!analytics && showCallout && (
        <>
          <Line
            points={[
              [0, colTop, 0],
              [0, colTop + 0.5, 0],
              [0.34, colTop + 0.7, 0]
            ]}
            color={PALETTE.steelDark}
            lineWidth={1}
            transparent
            opacity={0.5}
          />
          <Html position={[0.34, colTop + 0.7, 0]} distanceFactor={9} zIndexRange={[16, 0]}>
            <span
              className={`pointer-events-auto flex -translate-y-1/2 items-center whitespace-nowrap rounded-full border bg-white/96 shadow-md backdrop-blur transition ${
                selected ? 'border-amber-400' : 'border-stone-200'
              }`}
            >
            <button
              type="button"
              onClick={() => onSelect(region.id)}
              className="rounded-l-full px-2.5 py-1 text-left transition hover:bg-stone-50"
            >
              <span className="flex items-center gap-1.5">
                <i className="h-2 w-2 rounded-full" style={{ background: stress }} />
                <span className="text-[10.5px] font-semibold text-stone-700">{character.label}</span>
                <span className="text-[10.5px] font-bold text-stone-900">
                  {metrics.totalDemandGw.toFixed(1)} GW
                </span>
                <span className="text-[9.5px] font-medium" style={{ color: stress }}>
                  {stressed
                    ? `${metrics.reserveHeadroomPct.toFixed(0)}% spare`
                    : `${metrics.reserveHeadroomPct.toFixed(0)}% spare`}
                </span>
              </span>
            </button>
            <button
              type="button"
              title={`See ${character.label} on the map`}
              onClick={(e) => {
                e.stopPropagation();
                onShowOnMap?.(region.id);
              }}
              className="rounded-r-full border-l border-stone-200 px-2 py-1 text-stone-500 transition hover:bg-amber-50 hover:text-stone-900"
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0Z" />
                <circle cx="12" cy="10" r="3" />
              </svg>
            </button>
            </span>
          </Html>
        </>
      )}

      {!analytics && <FloorLabel x={0} z={0} text={character.label} />}
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Camera                                                              */
/* ------------------------------------------------------------------ */

function CameraRig({ preset, controlsRef }) {
  const key = resolveCameraPresetKey(preset);
  const lastKey = useRef(null);
  const flying = useRef(false);

  // Animate ONLY when the preset changes, then stop and give the camera back.
  // Lerping every frame silently overrode OrbitControls: drag and scroll did nothing,
  // which a build check cannot see and a visitor notices in two seconds.
  if (lastKey.current !== key) {
    lastKey.current = key;
    flying.current = true;
  }

  useFrame(({ camera }) => {
    if (!flying.current) return;
    const target = CAMERA_PRESETS[key] || CAMERA_PRESETS.campus;
    const destPos = new THREE.Vector3(...target.position);
    const destTgt = new THREE.Vector3(...target.target);
    camera.position.lerp(destPos, 0.07);
    if (controlsRef.current) {
      controlsRef.current.target.lerp(destTgt, 0.07);
      controlsRef.current.update();
    }
    if (camera.position.distanceTo(destPos) < 0.12) flying.current = false;
  });

  return null;
}

/* ------------------------------------------------------------------ */
/* Scene                                                               */
/* ------------------------------------------------------------------ */

function SceneContents({
  data,
  hourIndex,
  selectedRegionId,
  onSelectRegion,
  viewMode,
  cameraPreset,
  whatIfAiLoadGw,
  whatIfRegionId,
  onShowOnMap
}) {
  const controlsRef = useRef();
  const analytics = viewMode === 'analytics';

  const regions = useMemo(() => {
    const live = Array.isArray(data?.regions) ? data.regions : [];
    return DEFAULT_REGIONS.map((base) => {
      const match = live.find((r) => r.id === base.id);
      return match ? { ...base, ...match } : base;
    });
  }, [data]);

  const byId = useMemo(() => Object.fromEntries(regions.map((r) => [r.id, r])), [regions]);

  const metrics = useMemo(
    () =>
      Object.fromEntries(
        regions.map((r) => [r.id, computeRegionMetrics(r, hourIndex, whatIfAiLoadGw, whatIfRegionId)])
      ),
    [regions, hourIndex, whatIfAiLoadGw, whatIfRegionId]
  );

  // Only three chips at once. A chip on every region is a wall of text, not a story:
  // the selected one, whatever is being stressed, and whichever has least slack.
  // Three chips, always three DIFFERENT regions. Selected and tightest are usually the
  // same, which is why only one chip used to render. Fill the remaining slots by demand
  // so the screen always has something to read.
  const calloutIds = useMemo(() => {
    const picked = [];
    const add = (id) => {
      if (id && !picked.includes(id) && picked.length < 3) picked.push(id);
    };
    add(selectedRegionId);
    if (whatIfAiLoadGw > 0) add(whatIfRegionId);
    const byTightest = [...regions].sort(
      (a, b) => metrics[a.id].reserveHeadroomPct - metrics[b.id].reserveHeadroomPct
    );
    byTightest.forEach((r) => add(r.id));
    const byDemand = [...regions].sort(
      (a, b) => metrics[b.id].totalDemandGw - metrics[a.id].totalDemandGw
    );
    byDemand.forEach((r) => add(r.id));
    return new Set(picked);
  }, [regions, metrics, selectedRegionId, whatIfRegionId, whatIfAiLoadGw]);

  const corridors = useMemo(() => {
    const list =
      Array.isArray(data?.corridors) && data.corridors.length ? data.corridors : DEFAULT_CORRIDORS;
    return list
      .map((c) => ({ from: byId[c.from], to: byId[c.to], id: `${c.from}-${c.to}` }))
      .filter((c) => c.from && c.to);
  }, [data, byId]);

  return (
    <>
      {/* Daylight studio rig: one warm key light, a soft fill, and a real shadow. */}
      <hemisphereLight args={['#FFF6E6', PALETTE.concreteDark, 1.0]} />
      <ambientLight intensity={0.45} />
      <directionalLight
        position={[7, 11, 6]}
        intensity={1.6}
        color="#FFF3DF"
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={1}
        shadow-camera-far={42}
        shadow-camera-left={-14}
        shadow-camera-right={14}
        shadow-camera-top={14}
        shadow-camera-bottom={-14}
        shadow-bias={-0.0005}
      />
      <directionalLight position={[-7, 5, -5]} intensity={0.28} color="#E8EEF6" />

      <MapFloor />

      {corridors.map((c) => (
        <Corridor key={c.id} from={c.from} to={c.to} intensity={metrics[c.from.id]?.interchangeGw || 0} />
      ))}

      {regions.map((r) => (
        <RegionSite
          key={r.id}
          region={r}
          metrics={metrics[r.id]}
          selected={selectedRegionId === r.id}
          showCallout={calloutIds.has(r.id)}
          analytics={analytics}
          onSelect={onSelectRegion}
          onShowOnMap={onShowOnMap}
        />
      ))}

      <CameraRig preset={cameraPreset} controlsRef={controlsRef} />
      <OrbitControls
        ref={controlsRef}
        enablePan
        enableDamping
        dampingFactor={0.08}
        minDistance={4}
        maxDistance={26}
        maxPolarAngle={Math.PI / 2.2}
      />
    </>
  );
}

export default function GridScene3D(props) {
  return (
    <SceneErrorBoundary>
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [8.6, 7.4, 11.2], fov: 40 }}
        gl={{ antialias: true }}
        onCreated={({ gl }) => {
          gl.setClearColor(PALETTE.sky);
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.08;
        }}
      >
        <fog attach="fog" args={[PALETTE.sky, 24, 48]} />
        <SceneContents {...props} />
      </Canvas>
    </SceneErrorBoundary>
  );
}
