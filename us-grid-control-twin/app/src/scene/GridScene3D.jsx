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
  US_OUTLINE_XZ,
  computeRegionMetrics,
  getStressColor,
  resolveCameraPresetKey
} from './GridDataSchema';

/**
 * U.S. Grid Control Twin, operations floor.
 *
 * Design intent: an architectural model of the Lower 48, lit like a daylight
 * studio shot, not a neon control room. Every height, colour and pulse on screen
 * is driven by the EIA series in grid_data.json. Nothing here is decorative data.
 * Geography is kept because the six balancing authorities differ BECAUSE they are
 * different places; an abstract site would throw that away.
 */

const TOWER_W = 0.62;
const TOWER_MIN_H = 0.18;
const TOWER_MAX_H = 3.4;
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
        <div className="flex h-full w-full items-center justify-center bg-[#EEF2F6]">
          <div className="max-w-sm rounded-2xl border border-slate-200 bg-white px-5 py-4 text-[12.5px] shadow-sm">
            <div className="mb-1 font-semibold text-slate-700">3D view unavailable</div>
            <p className="text-slate-500">
              This browser could not start WebGL. Every metric is still available in the
              Executive Report tab.
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

/* ------------------------------------------------------------------ */
/* Floor                                                               */
/* ------------------------------------------------------------------ */

function MapFloor() {
  const outline = useMemo(() => US_OUTLINE_XZ.map(([x, z]) => [x, 0.04, z]), []);
  const inner = useMemo(() => US_OUTLINE_XZ.map(([x, z]) => [x * 0.978, 0.028, z * 0.978]), []);

  return (
    <group>
      {/* Base slab. Receives the sun shadow, which is what makes it read as a model. */}
      <RoundedBox
        args={[17.5, 0.5, 10.5]}
        radius={0.22}
        smoothness={5}
        position={[0, -0.26, 0.2]}
        receiveShadow
        castShadow
      >
        <meshStandardMaterial color={PALETTE.slab} roughness={0.92} metalness={0.02} />
      </RoundedBox>

      {/* Slab edge, a touch darker so the model has a visible thickness. */}
      <mesh position={[0, -0.52, 0.2]} receiveShadow>
        <boxGeometry args={[17.2, 0.06, 10.2]} />
        <meshStandardMaterial color={PALETTE.slabSide} roughness={1} />
      </mesh>

      {/* Survey grid, deliberately faint: orientation only, never a reading aid. */}
      <gridHelper
        args={[17, 34, PALETTE.concreteDark, PALETTE.concrete]}
        position={[0, 0.012, 0.2]}
      />

      <Line points={outline} color={PALETTE.steel} lineWidth={2.1} />
      <Line points={inner} color={PALETTE.concreteDark} lineWidth={1} transparent opacity={0.65} />
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Transmission corridors                                              */
/* ------------------------------------------------------------------ */

function Corridor({ from, to, intensity }) {
  const dot = useRef();
  const mid = useMemo(
    () => [(from.x + to.x) / 2, 0.92, (from.z + to.z) / 2],
    [from.x, from.z, to.x, to.z]
  );
  const curve = useMemo(
    () =>
      new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(from.x, 0.1, from.z),
        new THREE.Vector3(mid[0], mid[1], mid[2]),
        new THREE.Vector3(to.x, 0.1, to.z)
      ),
    [from.x, from.z, to.x, to.z, mid]
  );
  const points = useMemo(() => curve.getPoints(36).map((v) => [v.x, v.y, v.z]), [curve]);

  // Pulse speed tracks interchange magnitude, so a busy tie visibly moves faster.
  useFrame((state) => {
    if (!dot.current) return;
    const speed = 0.12 + Math.min(0.55, Math.abs(intensity) * 0.1);
    const t = (state.clock.elapsedTime * speed) % 1;
    const p = curve.getPoint(t);
    dot.current.position.set(p.x, p.y, p.z);
  });

  return (
    <group>
      <Line points={points} color={PALETTE.cable} lineWidth={1.1} transparent opacity={0.42} />
      <mesh ref={dot}>
        <sphereGeometry args={[0.055, 12, 12]} />
        <meshStandardMaterial
          color={PALETTE.gold}
          emissive={PALETTE.gold}
          emissiveIntensity={0.35}
          roughness={0.4}
        />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Region tower                                                        */
/* ------------------------------------------------------------------ */

function RegionTower({ region, metrics, selected, analytics, onSelect }) {
  const [hovered, setHovered] = useState(false);
  const col = useRef();

  const load = Math.max(0, Math.min(1.25, metrics.totalDemandGw / Math.max(1, metrics.capacityGw)));
  const targetH = Math.max(TOWER_MIN_H, load * TOWER_MAX_H);
  const stress = getStressColor(metrics.reserveHeadroomPct, metrics.aiDeltaGw);

  // Ease toward the target so scrubbing the timeline animates instead of snapping.
  useFrame(() => {
    if (!col.current) return;
    const h = THREE.MathUtils.lerp(col.current.scale.y, analytics ? 0.08 : targetH, 0.12);
    col.current.scale.y = h;
    col.current.position.y = h / 2;
  });

  const fuels = metrics.fuelsGw || {};
  const fuelMax = Math.max(1, ...FUEL_ORDER.map((k) => fuels[k] || 0));

  return (
    <group position={[region.x, 0, region.z]}>
      {/* Footprint pad. Also the click target, which is far easier to hit than a column. */}
      <mesh
        position={[0, 0.03, 0]}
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
        <circleGeometry args={[0.62, 40]} />
        <meshStandardMaterial
          color={selected ? PALETTE.gold : PALETTE.concreteDark}
          transparent
          opacity={selected ? 0.9 : hovered ? 0.75 : 0.5}
          roughness={0.95}
        />
      </mesh>

      {/* Demand column. One mark, one meaning: height is load against capacity. */}
      <mesh ref={col} position={[0, targetH / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[TOWER_W, 1, TOWER_W]} />
        <meshStandardMaterial
          color={stress}
          roughness={0.35}
          metalness={0.12}
          emissive={stress}
          emissiveIntensity={selected ? 0.22 : 0.08}
        />
      </mesh>

      {/* What-if headroom cap: the slice of the column added by simulated AI load. */}
      {metrics.aiDeltaGw > 0 && !analytics && (
        <mesh position={[0, targetH + 0.09, 0]} castShadow>
          <boxGeometry args={[TOWER_W * 1.08, 0.08, TOWER_W * 1.08]} />
          <meshStandardMaterial color={PALETTE.coral} roughness={0.4} />
        </mesh>
      )}

      {/* Analytics mode: fuel mix as four columns, reading left to right. */}
      {analytics &&
        FUEL_ORDER.map((fuel, i) => {
          const gw = fuels[fuel] || 0;
          const h = Math.max(0.05, (gw / fuelMax) * 1.9);
          return (
            <group key={fuel} position={[(i - 1.5) * 0.3, 0, 0.5]}>
              <mesh position={[0, h / 2, 0]} castShadow>
                <boxGeometry args={[0.2, h, 0.2]} />
                <meshStandardMaterial color={FUEL_COLORS[fuel]} roughness={0.45} />
              </mesh>
            </group>
          );
        })}

      {analytics && (
        <Html position={[0, 2.25, 0.5]} center distanceFactor={11} zIndexRange={[12, 0]}>
          <div className="pointer-events-none flex gap-2 rounded-md border border-slate-200 bg-white/95 px-2 py-1 shadow-sm">
            {FUEL_ORDER.map((f) => (
              <span key={f} className="flex items-center gap-1 whitespace-nowrap text-[9px] text-slate-600">
                <i className="h-2 w-2 rounded-sm" style={{ background: FUEL_COLORS[f] }} />
                {FUEL_LABELS?.[f] || f} {(fuels[f] || 0).toFixed(1)}
              </span>
            ))}
          </div>
        </Html>
      )}

      {/* Label. Identity and value are text, never colour alone. */}
      {!analytics && (
        <Html
          position={[0, Math.max(TOWER_MIN_H, targetH) + 0.42, 0]}
          center
          distanceFactor={11}
          zIndexRange={[12, 0]}
        >
          <button
            type="button"
            onClick={() => onSelect(region.id)}
            className={`pointer-events-auto whitespace-nowrap rounded-lg border px-2 py-1 text-left shadow-sm transition ${
              selected
                ? 'border-amber-400 bg-white'
                : 'border-slate-200 bg-white/92 hover:border-slate-300'
            }`}
          >
            <div className="text-[10px] font-semibold leading-tight text-slate-700">
              {region.id}
            </div>
            <div className="text-[11px] font-bold leading-tight text-slate-900">
              {metrics.totalDemandGw.toFixed(1)} GW
            </div>
            <div
              className="text-[9px] font-medium leading-tight"
              style={{ color: stress }}
            >
              {metrics.reserveHeadroomPct.toFixed(0)}% reserve
            </div>
          </button>
        </Html>
      )}
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Camera                                                              */
/* ------------------------------------------------------------------ */

function CameraRig({ preset, controlsRef }) {
  const target = useMemo(
    () => CAMERA_PRESETS[resolveCameraPresetKey(preset)] || CAMERA_PRESETS.campus,
    [preset]
  );

  useFrame(({ camera }) => {
    camera.position.lerp(
      new THREE.Vector3(target.position[0], target.position[1], target.position[2]),
      0.045
    );
    if (controlsRef.current) {
      controlsRef.current.target.lerp(
        new THREE.Vector3(target.target[0], target.target[1], target.target[2]),
        0.045
      );
      controlsRef.current.update();
    }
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
  whatIfRegionId
}) {
  const controlsRef = useRef();
  const analytics = viewMode === 'analytics';

  // Merge live regions onto the layout. Falling back to DEFAULT_REGIONS keeps the
  // model standing if a region drops out of the feed rather than blanking the floor.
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

  const corridors = useMemo(() => {
    const list = Array.isArray(data?.corridors) && data.corridors.length
      ? data.corridors
      : DEFAULT_CORRIDORS;
    return list
      .map((c) => ({ from: byId[c.from], to: byId[c.to], id: `${c.from}-${c.to}` }))
      .filter((c) => c.from && c.to);
  }, [data, byId]);

  return (
    <>
      {/* Daylight studio rig. One key light casts the shadow that sells the model. */}
      <hemisphereLight args={[PALETTE.sky, PALETTE.concreteDark, 1.05]} />
      <ambientLight intensity={0.5} />
      <directionalLight
        position={[9, 13, 7]}
        intensity={1.45}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={1}
        shadow-camera-far={48}
        shadow-camera-left={-16}
        shadow-camera-right={16}
        shadow-camera-top={16}
        shadow-camera-bottom={-16}
        shadow-bias={-0.0006}
      />
      <directionalLight position={[-8, 6, -6]} intensity={0.3} />

      <MapFloor />

      {corridors.map((c) => (
        <Corridor
          key={c.id}
          from={c.from}
          to={c.to}
          intensity={metrics[c.from.id]?.interchangeGw || 0}
        />
      ))}

      {regions.map((r) => (
        <RegionTower
          key={r.id}
          region={r}
          metrics={metrics[r.id]}
          selected={selectedRegionId === r.id}
          analytics={analytics}
          onSelect={onSelectRegion}
        />
      ))}

      <CameraRig preset={cameraPreset} controlsRef={controlsRef} />
      <OrbitControls
        ref={controlsRef}
        enablePan
        enableDamping
        dampingFactor={0.08}
        minDistance={5}
        maxDistance={30}
        maxPolarAngle={Math.PI / 2.15}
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
        camera={{ position: [0, 11.5, 12.8], fov: 42 }}
        gl={{ antialias: true, preserveDrawingBuffer: false }}
        onCreated={({ gl }) => {
          gl.setClearColor(PALETTE.sky);
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
        }}
      >
        <fog attach="fog" args={[PALETTE.sky, 26, 52]} />
        <SceneContents {...props} />
      </Canvas>
    </SceneErrorBoundary>
  );
}
