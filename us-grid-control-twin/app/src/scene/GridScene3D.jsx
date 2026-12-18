import React, {
  Component,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, Instance, Instances, Line, OrbitControls, useCursor } from '@react-three/drei';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  ANALYTICS_ANCHORS,
  CAMERA_PRESETS,
  FUEL_COLORS,
  FUEL_LABELS,
  LANE_MARKINGS,
  PALETTE,
  PLATFORM,
  ROAD_SEGMENTS,
  TRANSMISSION_ROUTES,
  TRUCK_DOCK_POINT,
  TRUCK_PATH_POINTS,
  WIND_MOUND,
  WIND_TURBINES,
  ZONE_FOCUS,
  computeCampusSnapshot,
  computeSeriesStats,
  computeSunState,
  moundHeightAt,
  resolveCameraPresetKey
} from './GridDataSchema';

/* ================================================================== */
/* Error boundary and shared scene context                             */
/* ================================================================== */

class SceneErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-full flex items-center justify-center bg-[#EEF2F6] text-[#64748B] text-sm">
          3D campus viewport is unavailable in this browser context.
        </div>
      );
    }
    return this.props.children;
  }
}

const SceneEnvContext = createContext(null);
const useSceneEnv = () => useContext(SceneEnvContext);

const clamp01 = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
const damp = (current, target, rate, dt) => current + (target - current) * (1 - Math.exp(-rate * dt));
const fmtGw = (v) => (Number.isFinite(v) ? v.toFixed(1) : '0.0');

/* ================================================================== */
/* Cached procedural geometries (built once, shared by every instance) */
/* ================================================================== */

const GEO_CACHE = {};
function cachedGeo(key, build) {
  if (!GEO_CACHE[key]) GEO_CACHE[key] = build();
  return GEO_CACHE[key];
}

function beamGeo(a, b, t) {
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  const dir = B.clone().sub(A);
  const len = Math.max(0.0001, dir.length());
  const g = new THREE.BoxGeometry(t, len, t);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const mid = A.clone().add(B).multiplyScalar(0.5);
  g.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
  return g;
}

/** Steel lattice transmission pylon. Conductor attachment points: (+-0.7, 1.32, 0). */
function getPylonGeo() {
  return cachedGeo('pylon', () => {
    const parts = [];
    const H = 1.95;
    const base = 0.3;
    const top = 0.075;
    const w = (y) => base + (top - base) * (y / H);
    const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
    corners.forEach(([sx, sz]) => parts.push(beamGeo([sx * base, 0, sz * base], [sx * top, H, sz * top], 0.04)));
    const levels = [0.03, 0.5, 0.98, 1.45, H];
    levels.forEach((y) => {
      const ww = w(y);
      for (let k = 0; k < 4; k += 1) {
        const a = corners[k];
        const b = corners[(k + 1) % 4];
        parts.push(beamGeo([a[0] * ww, y, a[1] * ww], [b[0] * ww, y, b[1] * ww], 0.022));
      }
    });
    for (let li = 0; li < levels.length - 1; li += 1) {
      const y0 = levels[li];
      const y1 = levels[li + 1];
      const w0 = w(y0);
      const w1 = w(y1);
      for (let k = 0; k < 4; k += 1) {
        const a = corners[k];
        const b = corners[(k + 1) % 4];
        parts.push(beamGeo([a[0] * w0, y0, a[1] * w0], [b[0] * w1, y1, b[1] * w1], 0.016));
        parts.push(beamGeo([b[0] * w0, y0, b[1] * w0], [a[0] * w1, y1, a[1] * w1], 0.016));
      }
    }
    corners.forEach(([sx, sz]) => parts.push(beamGeo([sx * top, H, sz * top], [0, H + 0.32, 0], 0.025)));
    const armY = 1.5;
    parts.push(beamGeo([-0.74, armY, 0], [0.74, armY, 0], 0.035));
    parts.push(beamGeo([-0.74, armY, 0], [-w(1.8), 1.8, 0], 0.02));
    parts.push(beamGeo([0.74, armY, 0], [w(1.8), 1.8, 0], 0.02));
    [-0.7, 0.7].forEach((x) => {
      const g = new THREE.CylinderGeometry(0.024, 0.024, 0.17, 8);
      g.translate(x, armY - 0.095, 0);
      parts.push(g);
    });
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });
}

/** Substation / generator take-off gantry. Conductor attachment points: (+-0.42, 1.22, 0). */
function getGantryGeo() {
  return cachedGeo('gantry', () => {
    const parts = [];
    [-0.55, 0.55].forEach((x) => {
      parts.push(beamGeo([x - 0.04, 0, 0], [x - 0.04, 1.46, 0], 0.04));
      parts.push(beamGeo([x + 0.04, 0, 0], [x + 0.04, 1.46, 0], 0.04));
      for (let y = 0.1; y < 1.4; y += 0.32) {
        parts.push(beamGeo([x - 0.04, y, 0], [x + 0.04, y + 0.3, 0], 0.014));
      }
      const foot = new THREE.BoxGeometry(0.22, 0.06, 0.22);
      foot.translate(x, 0.03, 0);
      parts.push(foot);
    });
    parts.push(beamGeo([-0.64, 1.44, 0], [0.64, 1.44, 0], 0.05));
    parts.push(beamGeo([-0.6, 1.33, 0], [0.6, 1.33, 0], 0.025));
    for (let x = -0.5; x < 0.5; x += 0.25) {
      parts.push(beamGeo([x, 1.33, 0], [x + 0.25, 1.44, 0], 0.012));
    }
    [-0.42, 0.42].forEach((x) => {
      const g = new THREE.CylinderGeometry(0.024, 0.024, 0.16, 8);
      g.translate(x, 1.3, 0);
      parts.push(g);
    });
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });
}

function getCoolingTowerGeo() {
  return cachedGeo('coolingTower', () => {
    const profile = [
      [1.05, 0], [0.99, 0.3], [0.86, 0.95], [0.74, 1.65], [0.69, 2.2], [0.72, 2.65], [0.79, 3.0]
    ].map(([r, y]) => new THREE.Vector2(r, y));
    return new THREE.LatheGeometry(profile, 36);
  });
}

function getBladeGeo() {
  return cachedGeo('blade', () => {
    const s = new THREE.Shape();
    s.moveTo(-0.045, 0);
    s.lineTo(0.055, 0);
    s.quadraticCurveTo(0.1, 0.42, 0.03, 1.45);
    s.lineTo(-0.008, 1.45);
    s.quadraticCurveTo(-0.06, 0.5, -0.045, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.022, bevelEnabled: false, curveSegments: 6 });
    g.translate(0, 0.07, -0.011);
    return g;
  });
}

const getPuffGeo = () => cachedGeo('puff', () => new THREE.IcosahedronGeometry(0.5, 1));
const getPulseGeo = () => cachedGeo('pulse', () => new THREE.SphereGeometry(0.055, 12, 8));

let PULSE_MAT = null;
function getPulseMat() {
  if (!PULSE_MAT) {
    PULSE_MAT = new THREE.MeshBasicMaterial({ color: '#F5B942', toneMapped: false });
  }
  return PULSE_MAT;
}

/* ================================================================== */
/* Day / dusk lighting rig                                             */
/* ================================================================== */

const LIGHT_KEYS = {
  sky: { d: new THREE.Color('#EEF2F6'), g: new THREE.Color('#EFE7DC'), n: new THREE.Color('#D5DFEC') },
  sun: { d: new THREE.Color('#FFF7EA'), g: new THREE.Color('#FFD096'), n: new THREE.Color('#DCE7F7') },
  amb: { d: new THREE.Color('#FFFFFF'), g: new THREE.Color('#FFF0DC'), n: new THREE.Color('#D7E2F0') },
  hemiSky: { d: new THREE.Color('#FFFFFF'), g: new THREE.Color('#FFEAD0'), n: new THREE.Color('#CBD9EC') },
  hemiGround: { d: new THREE.Color('#D1DAE4'), g: new THREE.Color('#DDD1C2'), n: new THREE.Color('#9AA9BC') }
};

function mixKey(out, key, wd, wg, wn) {
  out.setRGB(
    key.d.r * wd + key.g.r * wg + key.n.r * wn,
    key.d.g * wd + key.g.g * wg + key.n.g * wn,
    key.d.b * wd + key.g.b * wg + key.n.b * wn
  );
}

function LightingRig({ sun }) {
  const { scene } = useThree();
  const { envRef, mats } = useSceneEnv();
  const sunRef = useRef(null);
  const ambRef = useRef(null);
  const hemiRef = useRef(null);
  const dcGlowRef = useRef(null);
  const opsGlowRef = useRef(null);
  const sunPropRef = useRef(sun);
  sunPropRef.current = sun;

  const bg = useMemo(() => new THREE.Color(PALETTE.sky), []);
  const weights = useRef({ d: sun.dayF, g: sun.goldenF, n: sun.nightF });
  const vec = useMemo(() => ({
    dir: new THREE.Vector3(),
    moon: new THREE.Vector3(-0.35, 0.86, 0.38).normalize(),
    cur: new THREE.Vector3(0.45, 0.8, 0.55).normalize()
  }), []);

  useEffect(() => {
    scene.background = bg;
    return () => {
      if (scene.background === bg) scene.background = null;
    };
  }, [scene, bg]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const s = sunPropRef.current;
    const w = weights.current;
    w.d = damp(w.d, s.dayF, 2.4, dt);
    w.g = damp(w.g, s.goldenF, 2.4, dt);
    w.n = damp(w.n, s.nightF, 2.4, dt);
    const sum = w.d + w.g + w.n || 1;
    const wd = w.d / sum;
    const wg = w.g / sum;
    const wn = w.n / sum;

    mixKey(bg, LIGHT_KEYS.sky, wd, wg, wn);

    if (sunRef.current) {
      mixKey(sunRef.current.color, LIGHT_KEYS.sun, wd, wg, wn);
      sunRef.current.intensity = 2.55 * wd + 2.05 * wg + 1.55 * wn;
      const alt = Math.max(0.26, Math.asin(Math.max(0, Math.min(1, s.elevation + 0.12))) * 0.92);
      vec.dir.set(
        -Math.sin(s.azimuth) * Math.cos(alt),
        Math.sin(alt),
        Math.cos(s.azimuth) * Math.cos(alt) * 0.85 + 0.2
      ).normalize();
      vec.dir.lerp(vec.moon, wn * 0.65).normalize();
      vec.cur.lerp(vec.dir, 1 - Math.exp(-2.4 * dt)).normalize();
      sunRef.current.position.copy(vec.cur).multiplyScalar(32);
    }
    if (ambRef.current) {
      mixKey(ambRef.current.color, LIGHT_KEYS.amb, wd, wg, wn);
      ambRef.current.intensity = 0.62 * wd + 0.56 * wg + 0.54 * wn;
    }
    if (hemiRef.current) {
      mixKey(hemiRef.current.color, LIGHT_KEYS.hemiSky, wd, wg, wn);
      mixKey(hemiRef.current.groundColor, LIGHT_KEYS.hemiGround, wd, wg, wn);
      hemiRef.current.intensity = 0.72 * wd + 0.64 * wg + 0.6 * wn;
    }
    if (dcGlowRef.current) dcGlowRef.current.intensity = wn * 4.2 + wg * 1.4;
    if (opsGlowRef.current) opsGlowRef.current.intensity = wn * 2.8 + wg * 0.9;

    envRef.current.night = wn;
    envRef.current.day = wd;
    mats.windowGlow.emissiveIntensity = 0.06 + wn * 1.7 + wg * 0.55;
    mats.headlight.emissiveIntensity = 0.3 + (wn + wg * 0.5) * 2.6;
    mats.taillight.emissiveIntensity = 0.35 + wn * 1.6;
    mats.lamp.emissiveIntensity = 0.02 + (wn + wg * 0.4) * 2.4;
    const blink = Math.sin(state.clock.elapsedTime * 3.2) > 0.55 ? 1 : 0.15;
    mats.beacon.emissiveIntensity = (0.4 + wn * 2.2) * blink;
  });

  return (
    <>
      <ambientLight ref={ambRef} intensity={0.5} />
      <hemisphereLight ref={hemiRef} args={['#FFFFFF', '#C9D3DF', 0.65]} />
      <directionalLight
        ref={sunRef}
        castShadow
        position={[14, 24, 16]}
        intensity={2.4}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-21}
        shadow-camera-right={21}
        shadow-camera-top={21}
        shadow-camera-bottom={-21}
        shadow-camera-near={2}
        shadow-camera-far={80}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
      />
      <directionalLight position={[-12, 9, -8]} intensity={0.35} color="#C7D6EA" />
      <pointLight ref={dcGlowRef} position={[7.4, 2.4, 7.2]} intensity={0} distance={10} decay={1.6} color="#FFC56B" />
      <pointLight ref={opsGlowRef} position={[-0.6, 2.0, 6.0]} intensity={0} distance={7} decay={1.6} color="#FFC56B" />
    </>
  );
}

/* ================================================================== */
/* Camera rig: smooth preset / zone fly-to that yields to OrbitControls */
/* ================================================================== */

function CameraRig({ presetKey, focusZone, focusNonce }) {
  const { camera } = useThree();
  const controlsRef = useRef(null);
  const initializedRef = useRef(false);
  const flyingRef = useRef(false);
  const desiredPos = useRef(new THREE.Vector3(...CAMERA_PRESETS.campus.position));
  const desiredTarget = useRef(new THREE.Vector3(...CAMERA_PRESETS.campus.target));

  useEffect(() => {
    const shot = (focusZone && ZONE_FOCUS[focusZone]) || CAMERA_PRESETS[presetKey] || CAMERA_PRESETS.campus;
    desiredPos.current.set(...shot.position);
    desiredTarget.current.set(...shot.target);
    if (!initializedRef.current && controlsRef.current) {
      camera.position.copy(desiredPos.current);
      controlsRef.current.target.copy(desiredTarget.current);
      controlsRef.current.update();
      initializedRef.current = true;
      flyingRef.current = false;
      return;
    }
    initializedRef.current = true;
    flyingRef.current = true;
  }, [camera, presetKey, focusZone, focusNonce]);

  useFrame((_, delta) => {
    if (!flyingRef.current || !controlsRef.current) return;
    const f = 1 - Math.exp(-Math.min(delta, 0.1) * 3.6);
    camera.position.lerp(desiredPos.current, f);
    controlsRef.current.target.lerp(desiredTarget.current, f);
    controlsRef.current.update();
    if (
      camera.position.distanceTo(desiredPos.current) < 0.03 &&
      controlsRef.current.target.distanceTo(desiredTarget.current) < 0.03
    ) {
      flyingRef.current = false;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      rotateSpeed={0.6}
      zoomSpeed={0.8}
      panSpeed={0.7}
      minDistance={3.5}
      maxDistance={62}
      maxPolarAngle={1.38}
      minPolarAngle={0.05}
      onStart={() => {
        flyingRef.current = false;
      }}
    />
  );
}

/* ================================================================== */
/* Diorama platform, ground pads, roads, landscaping                    */
/* ================================================================== */

function Platform() {
  const { width: W, depth: D, thickness: T } = PLATFORM;
  return (
    <group>
      <mesh position={[0, -T / 2 - 0.02, 0]} castShadow receiveShadow>
        <boxGeometry args={[W, T, D]} />
        <meshStandardMaterial color={PALETTE.slabSide} roughness={0.92} />
      </mesh>
      <mesh position={[0, -0.01, 0]} receiveShadow>
        <boxGeometry args={[W, 0.02, D]} />
        <meshStandardMaterial color={PALETTE.slab} roughness={0.96} />
      </mesh>
      <mesh position={[0, -T - 0.035, 0]}>
        <boxGeometry args={[W + 0.06, 0.03, D + 0.06]} />
        <meshStandardMaterial color={PALETTE.gold} roughness={0.4} metalness={0.35} />
      </mesh>
      <mesh position={[0, -T - 0.14, 0]} castShadow>
        <boxGeometry args={[W + 0.3, 0.18, D + 0.3]} />
        <meshStandardMaterial color={PALETTE.navy} roughness={0.6} metalness={0.2} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, -2.6, 0]} receiveShadow>
        <planeGeometry args={[160, 160]} />
        <shadowMaterial transparent opacity={0.13} />
      </mesh>
    </group>
  );
}

const GROUND_PADS = [
  [-3.9, 1.7, -8.65, -3.0, PALETTE.concrete],
  [4.2, 10.9, -8.0, -3.1, PALETTE.concrete],
  [3.65, 11.55, 1.65, 7.35, '#E1E6EC'],
  [10.4, 11.55, 3.0, 5.8, PALETTE.concreteDark],
  [-2.2, 1.0, 3.85, 5.45, PALETTE.concrete],
  [-12.2, -4.4, 2.5, 8.35, '#DDE4DA'],
  [4.2, 10.4, 6.25, 7.2, '#D3E0CF'],
  [-12.8, -4.6, -2.4, 0.6, '#DCE5D6'],
  [10.95, 12.8, -8.7, 0.6, '#DCE5D6'],
  [-4.4, -2.4, 1.85, 8.7, '#DCE5D6'],
  [1.1, 2.5, 1.85, 8.7, '#DCE5D6'],
  [-2.6, 1.1, -2.55, 0.2, PALETTE.gravel]
];

function GroundPads() {
  return (
    <group>
      {GROUND_PADS.map(([x0, x1, z0, z1, color], i) => (
        <mesh
          key={i}
          rotation-x={-Math.PI / 2}
          position={[(x0 + x1) / 2, 0.002 + i * 0.0014, (z0 + z1) / 2]}
          receiveShadow
        >
          <planeGeometry args={[x1 - x0, z1 - z0]} />
          <meshStandardMaterial color={color} roughness={0.95} />
        </mesh>
      ))}
    </group>
  );
}

function Roads() {
  const dashes = useMemo(() => {
    const out = [];
    LANE_MARKINGS.forEach(([x1, z1, x2, z2]) => {
      const len = Math.hypot(x2 - x1, z2 - z1);
      const n = Math.floor(len / 0.75);
      const horizontal = Math.abs(x2 - x1) > Math.abs(z2 - z1);
      for (let i = 0; i <= n; i += 1) {
        const t = n > 0 ? i / n : 0;
        out.push({ x: x1 + (x2 - x1) * t, z: z1 + (z2 - z1) * t, horizontal });
      }
    });
    return out;
  }, []);

  const stallLines = useMemo(() => {
    const out = [];
    for (let x = -1.95; x <= 0.8; x += 0.45) {
      out.push([x, 6.05]);
      out.push([x, 6.95]);
    }
    return out;
  }, []);

  return (
    <group>
      {ROAD_SEGMENTS.map(([x0, x1, z0, z1], i) => (
        <mesh key={i} position={[(x0 + x1) / 2, 0.012, (z0 + z1) / 2]} receiveShadow>
          <boxGeometry args={[x1 - x0, 0.02, z1 - z0]} />
          <meshStandardMaterial color={PALETTE.asphalt} roughness={0.9} />
        </mesh>
      ))}
      {/* Parking lot */}
      <mesh position={[-0.6, 0.012, 6.5]} receiveShadow>
        <boxGeometry args={[3.0, 0.02, 1.8]} />
        <meshStandardMaterial color={PALETTE.asphalt} roughness={0.9} />
      </mesh>
      <Instances limit={dashes.length} receiveShadow>
        <boxGeometry args={[0.34, 0.008, 0.06]} />
        <meshStandardMaterial color={PALETTE.marking} roughness={0.7} />
        {dashes.map((d, i) => (
          <Instance key={i} position={[d.x, 0.025, d.z]} rotation={[0, d.horizontal ? 0 : Math.PI / 2, 0]} />
        ))}
      </Instances>
      <Instances limit={stallLines.length}>
        <boxGeometry args={[0.03, 0.008, 0.7]} />
        <meshStandardMaterial color={PALETTE.marking} roughness={0.7} />
        {stallLines.map(([x, z], i) => (
          <Instance key={i} position={[x, 0.025, z]} />
        ))}
      </Instances>
    </group>
  );
}

function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TREE_EXCLUSIONS = [
  [-12.3, -4.3, 2.4, 8.4],
  [-13, 12.6, 0.55, 1.85],
  [2.5, 12.7, 0.55, 8.5],
  [2.2, 3.6, -9, 1.9],
  [-3.9, 1.7, -8.7, -2.9],
  [4.1, 11.0, -8.0, -3.0],
  [-12.9, -5.0, -8.8, -2.6],
  [-2.8, 1.3, -2.8, 0.45],
  [-2.4, 1.2, 1.8, 7.7],
  [-3.9, -2.8, -1.35, -0.45],
  [-4.7, -3.6, 1.95, 4.0]
];

function generateTrees() {
  const rng = mulberry32(20261207);
  const spots = [];
  TRANSMISSION_ROUTES.forEach((r) => r.nodes.forEach((n) => spots.push([n.x, n.z])));
  const greens = ['#8DB597', '#6E9E7B', '#A3C4A8', '#7FAE8C'];
  const trees = [];
  for (let attempt = 0; attempt < 900 && trees.length < 48; attempt += 1) {
    const x = -12.6 + rng() * 25.2;
    const z = -8.6 + rng() * 17.2;
    const blocked =
      TREE_EXCLUSIONS.some(([x0, x1, z0, z1]) => x > x0 && x < x1 && z > z0 && z < z1) ||
      spots.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 0.8) ||
      trees.some((t) => Math.hypot(t.x - x, t.z - z) < 0.55);
    if (blocked) continue;
    trees.push({
      x,
      z,
      s: 0.75 + rng() * 0.55,
      cone: rng() < 0.55,
      color: greens[Math.floor(rng() * greens.length)]
    });
  }
  return trees;
}

function Trees() {
  const trees = useMemo(generateTrees, []);
  const cones = trees.filter((t) => t.cone);
  const rounds = trees.filter((t) => !t.cone);
  const hedges = useMemo(() => {
    const out = [];
    for (let x = 4.75; x <= 10.0; x += 0.78) out.push(x);
    return out;
  }, []);

  return (
    <group>
      <Instances limit={Math.max(1, trees.length)} castShadow>
        <cylinderGeometry args={[0.045, 0.06, 0.32, 6]} />
        <meshStandardMaterial color={PALETTE.trunk} roughness={0.9} />
        {trees.map((t, i) => (
          <Instance key={i} position={[t.x, 0.16 * t.s, t.z]} scale={t.s} />
        ))}
      </Instances>
      <Instances limit={Math.max(1, cones.length)} castShadow>
        <coneGeometry args={[0.3, 0.82, 7]} />
        <meshStandardMaterial color="#FFFFFF" roughness={0.85} flatShading />
        {cones.map((t, i) => (
          <Instance key={i} position={[t.x, 0.69 * t.s, t.z]} scale={t.s} color={t.color} />
        ))}
      </Instances>
      <Instances limit={Math.max(1, rounds.length)} castShadow>
        <icosahedronGeometry args={[0.34, 0]} />
        <meshStandardMaterial color="#FFFFFF" roughness={0.85} flatShading />
        {rounds.map((t, i) => (
          <Instance key={i} position={[t.x, 0.6 * t.s, t.z]} scale={t.s} color={t.color} />
        ))}
      </Instances>
      <Instances limit={hedges.length} castShadow receiveShadow>
        <boxGeometry args={[0.55, 0.2, 0.24]} />
        <meshStandardMaterial color={PALETTE.leafDeep} roughness={0.95} />
        {hedges.map((x, i) => (
          <Instance key={i} position={[x, 0.11, 6.78]} />
        ))}
      </Instances>
    </group>
  );
}

const LAMP_SPOTS = [
  [-10, 0.55], [-6.5, 0.55], [-3, 0.55], [1.6, 0.55], [5.5, 0.5], [9.5, 0.5],
  [12.7, 3.0], [12.7, 6.0], [10.5, 8.5], [6.5, 8.5], [2.55, 4.5]
];

function StreetLamps() {
  const { mats } = useSceneEnv();
  return (
    <group>
      <Instances limit={LAMP_SPOTS.length} castShadow>
        <cylinderGeometry args={[0.022, 0.03, 1.0, 6]} />
        <meshStandardMaterial color={PALETTE.steelDark} roughness={0.6} metalness={0.4} />
        {LAMP_SPOTS.map(([x, z], i) => (
          <Instance key={i} position={[x, 0.5, z]} />
        ))}
      </Instances>
      {LAMP_SPOTS.map(([x, z], i) => (
        <mesh key={i} position={[x, 1.0, z]} material={mats.lamp}>
          <boxGeometry args={[0.16, 0.05, 0.16]} />
        </mesh>
      ))}
    </group>
  );
}

/* ================================================================== */
/* Interactive zone wrapper and labels                                  */
/* ================================================================== */

function Zone({ id, onFocus, children }) {
  const [hovered, setHovered] = useState(false);
  useCursor(hovered);
  return (
    <group
      onClick={(e) => {
        if (e.delta > 6) return;
        e.stopPropagation();
        onFocus(id);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
    >
      {children}
    </group>
  );
}

function ZoneLabel({ position, title, value, accent, visible, active, onClick }) {
  return (
    <Html position={position} center zIndexRange={[8, 0]}>
      <button
        type="button"
        onClick={onClick}
        className={`flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none text-[#0C1D33] shadow-[0_4px_14px_rgba(12,29,51,0.14)] backdrop-blur-sm transition-all duration-300 ${
          active ? 'border-[#F5B942] bg-white' : 'border-[#E2E8F0] bg-white/95 hover:border-[#F5B942]'
        } ${visible ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'}`}
      >
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: accent }} />
        <span>{title}</span>
        <span className="font-mono text-[10.5px] font-medium tabular-nums text-[#475569]">{value}</span>
      </button>
    </Html>
  );
}

/* ================================================================== */
/* Natural gas station with live steam                                  */
/* ================================================================== */

function SteamPlume({ position, intensity, scale = 1, count = 12 }) {
  const refs = useRef([]);
  const phase = useRef((position[0] * 0.37 + position[2] * 0.21) % 1);
  const cur = useRef(intensity);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    cur.current = damp(cur.current, intensity, 1.6, dt);
    const I = cur.current;
    phase.current += dt * (0.11 + I * 0.3);
    for (let i = 0; i < count; i += 1) {
      const m = refs.current[i];
      if (!m) continue;
      const p = (phase.current + i / count) % 1;
      const wobble = Math.sin((phase.current + i) * 2.3) * 0.08 * scale;
      m.position.set(p * 1.05 * scale + wobble, p * 2.7 * scale, p * 0.35 * scale);
      m.scale.setScalar(scale * (0.34 + p * 1.25) * (0.65 + I * 0.55));
      m.material.opacity = Math.min(1, p * 8) * Math.pow(1 - p, 1.35) * (0.12 + I * 0.72);
    }
  });

  return (
    <group position={position}>
      {Array.from({ length: count }).map((_, i) => (
        <mesh
          key={i}
          geometry={getPuffGeo()}
          ref={(el) => {
            refs.current[i] = el;
          }}
        >
          <meshStandardMaterial color="#FFFFFF" roughness={1} transparent opacity={0} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

const COOLING_TOWER_X = [-2.5, 0.3];

function GasStation({ gasN, onFocus }) {
  const { mats } = useSceneEnv();
  return (
    <Zone id="gas" onFocus={onFocus}>
      <mesh position={[-1.0, 0.65, -4.6]} castShadow receiveShadow>
        <boxGeometry args={[3.0, 1.3, 1.6]} />
        <meshStandardMaterial color="#E3E8EE" roughness={0.85} />
      </mesh>
      <mesh position={[-1.0, 1.34, -4.6]} castShadow>
        <boxGeometry args={[3.1, 0.08, 1.7]} />
        <meshStandardMaterial color="#9AA6B5" roughness={0.8} />
      </mesh>
      <mesh position={[-1.0, 0.95, -3.795]} material={mats.windowGlow}>
        <boxGeometry args={[2.5, 0.16, 0.02]} />
      </mesh>
      <mesh position={[-1.0, 1.24, -3.795]}>
        <boxGeometry args={[3.0, 0.05, 0.02]} />
        <meshStandardMaterial color={PALETTE.gold} roughness={0.45} />
      </mesh>
      <mesh position={[-2.0, 0.36, -3.795]}>
        <boxGeometry args={[0.55, 0.7, 0.02]} />
        <meshStandardMaterial color="#C9D1DB" roughness={0.7} />
      </mesh>
      {[-1.85, -0.15].map((x) => (
        <mesh key={x} position={[x, 0.5, -5.7]} castShadow receiveShadow>
          <boxGeometry args={[0.85, 1.0, 0.8]} />
          <meshStandardMaterial color="#CDD4DD" roughness={0.85} />
        </mesh>
      ))}
      <mesh position={[1.0, 1.4, -4.6]} castShadow>
        <cylinderGeometry args={[0.15, 0.2, 2.8, 16]} />
        <meshStandardMaterial color="#D5DAE1" roughness={0.75} />
      </mesh>
      <mesh position={[1.0, 2.79, -4.6]}>
        <cylinderGeometry args={[0.165, 0.165, 0.07, 16]} />
        <meshStandardMaterial color={PALETTE.gold} roughness={0.45} />
      </mesh>
      <mesh position={[1.0, 2.88, -4.6]} material={mats.beacon}>
        <sphereGeometry args={[0.035, 8, 6]} />
      </mesh>
      {COOLING_TOWER_X.map((x) => (
        <group key={x} position={[x, 0, -7.3]}>
          <mesh geometry={getCoolingTowerGeo()} castShadow receiveShadow>
            <meshStandardMaterial color="#D3D9E0" roughness={0.92} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, 3.0, 0]} rotation-x={Math.PI / 2}>
            <torusGeometry args={[0.79, 0.03, 6, 36]} />
            <meshStandardMaterial color="#AEB7C2" roughness={0.8} />
          </mesh>
        </group>
      ))}
      {COOLING_TOWER_X.map((x) => (
        <SteamPlume key={`steam-${x}`} position={[x, 3.0, -7.3]} intensity={gasN} />
      ))}
      <SteamPlume position={[1.0, 2.85, -4.6]} intensity={gasN * 0.8} scale={0.42} count={8} />
    </Zone>
  );
}

/* ================================================================== */
/* Wind farm ridge                                                      */
/* ================================================================== */

function WindTurbine({ position, phase, speedRef, index }) {
  const { mats } = useSceneEnv();
  const rotor = useRef(null);
  useFrame((_, delta) => {
    if (rotor.current) rotor.current.rotation.z -= Math.min(delta, 0.1) * speedRef.current * (0.94 + index * 0.03);
  });
  return (
    <group position={position} rotation-y={0.62}>
      <mesh position={[0, 0.06, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.24, 0.28, 0.12, 16]} />
        <meshStandardMaterial color={PALETTE.concrete} roughness={0.9} />
      </mesh>
      <mesh position={[0, 1.72, 0]} castShadow>
        <cylinderGeometry args={[0.045, 0.095, 3.3, 14]} />
        <meshStandardMaterial color="#F4F6F8" roughness={0.55} />
      </mesh>
      <mesh position={[0, 3.42, -0.05]} castShadow>
        <boxGeometry args={[0.17, 0.17, 0.48]} />
        <meshStandardMaterial color="#F1F4F7" roughness={0.5} />
      </mesh>
      <mesh position={[0, 3.42, -0.22]}>
        <boxGeometry args={[0.174, 0.035, 0.1]} />
        <meshStandardMaterial color={PALETTE.gold} roughness={0.45} />
      </mesh>
      <mesh position={[0, 3.53, -0.2]} material={mats.beacon}>
        <sphereGeometry args={[0.03, 8, 6]} />
      </mesh>
      <group ref={rotor} position={[0, 3.42, 0.22]} rotation-z={phase}>
        <mesh rotation-x={Math.PI / 2}>
          <coneGeometry args={[0.075, 0.18, 14]} />
          <meshStandardMaterial color="#FFFFFF" roughness={0.45} />
        </mesh>
        {[0, 1, 2].map((k) => (
          <mesh key={k} geometry={getBladeGeo()} rotation-z={(k * 2 * Math.PI) / 3} castShadow>
            <meshStandardMaterial color="#F8FAFC" roughness={0.5} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function WindFarm({ windN, onFocus }) {
  const speedRef = useRef(0.35 + windN * 3.6);
  useFrame((_, delta) => {
    speedRef.current = damp(speedRef.current, 0.35 + windN * 3.6, 1.2, Math.min(delta, 0.1));
  });
  return (
    <Zone id="wind" onFocus={onFocus}>
      <mesh position={[WIND_MOUND.x, 0, WIND_MOUND.z]} scale={[WIND_MOUND.rx, WIND_MOUND.ry, WIND_MOUND.rz]} castShadow receiveShadow>
        <sphereGeometry args={[1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color={PALETTE.sage} roughness={1} flatShading />
      </mesh>
      {WIND_TURBINES.map((t, i) => (
        <WindTurbine
          key={i}
          index={i}
          phase={t.phase}
          speedRef={speedRef}
          position={[t.x, moundHeightAt(t.x, t.z) - 0.03, t.z]}
        />
      ))}
    </Zone>
  );
}

/* ================================================================== */
/* Solar PV field                                                       */
/* ================================================================== */

const SOLAR_ROWS = [3.0, 3.95, 4.9, 5.85, 6.8, 7.75];
const SOLAR_COLS = 9;
const SOLAR_X0 = -11.55;
const SOLAR_PITCH = 0.76;
const SOLAR_TILT = 0.42;

function SolarField({ solarN, onFocus }) {
  const { envRef } = useSceneEnv();
  const panelMat = useRef(null);
  const cur = useRef(solarN);

  const layout = useMemo(() => {
    const panels = [];
    const frames = [];
    const posts = [];
    const rails = [];
    const nY = Math.cos(SOLAR_TILT);
    const nZ = Math.sin(SOLAR_TILT);
    SOLAR_ROWS.forEach((z) => {
      for (let i = 0; i < SOLAR_COLS; i += 1) {
        const x = SOLAR_X0 + i * SOLAR_PITCH;
        panels.push([x, 0.52, z]);
        frames.push([x, 0.52 - nY * 0.02, z - nZ * 0.02]);
      }
      const rowCenter = SOLAR_X0 + ((SOLAR_COLS - 1) * SOLAR_PITCH) / 2;
      rails.push([rowCenter, 0.42, z]);
      [0, 3, 6, 8].forEach((i) => {
        const x = SOLAR_X0 + i * SOLAR_PITCH;
        posts.push([x, 0.21, z + 0.2, 0.42]);
        posts.push([x, 0.3, z - 0.2, 0.6]);
      });
    });
    return { panels, frames, posts, rails };
  }, []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    cur.current = damp(cur.current, solarN, 1.5, dt);
    const m = panelMat.current;
    if (!m) return;
    const night = envRef.current.night || 0;
    m.emissiveIntensity = cur.current * 0.5 * (1 - night * 0.9);
    m.roughness = 0.6 - cur.current * 0.38;
    m.metalness = 0.35 + cur.current * 0.35;
  });

  const railLen = (SOLAR_COLS - 1) * SOLAR_PITCH + 0.7;

  return (
    <Zone id="solar" onFocus={onFocus}>
      <Instances limit={layout.frames.length} castShadow receiveShadow>
        <boxGeometry args={[0.74, 0.02, 0.66]} />
        <meshStandardMaterial color="#D5DBE3" roughness={0.6} metalness={0.4} />
        {layout.frames.map((p, i) => (
          <Instance key={i} position={p} rotation={[SOLAR_TILT, 0, 0]} />
        ))}
      </Instances>
      <Instances limit={layout.panels.length} castShadow>
        <boxGeometry args={[0.7, 0.03, 0.62]} />
        <meshStandardMaterial
          ref={panelMat}
          color="#14294A"
          emissive="#4C7DBF"
          emissiveIntensity={0.2}
          roughness={0.5}
          metalness={0.5}
        />
        {layout.panels.map((p, i) => (
          <Instance key={i} position={p} rotation={[SOLAR_TILT, 0, 0]} />
        ))}
      </Instances>
      <Instances limit={layout.rails.length}>
        <boxGeometry args={[railLen, 0.035, 0.035]} />
        <meshStandardMaterial color={PALETTE.steel} roughness={0.6} metalness={0.4} />
        {layout.rails.map((p, i) => (
          <Instance key={i} position={p} />
        ))}
      </Instances>
      <Instances limit={layout.posts.length}>
        <cylinderGeometry args={[0.02, 0.02, 1, 6]} />
        <meshStandardMaterial color={PALETTE.steel} roughness={0.6} metalness={0.4} />
        {layout.posts.map(([x, y, z, h], i) => (
          <Instance key={i} position={[x, y, z]} scale={[1, h, 1]} />
        ))}
      </Instances>
      {[2.75, 3.55].map((z) => (
        <group key={z} position={[-4.2, 0, z]}>
          <mesh position={[0, 0.24, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.5, 0.48, 0.5]} />
            <meshStandardMaterial color="#F1F4F7" roughness={0.75} />
          </mesh>
          <mesh position={[0.252, 0.22, 0]}>
            <boxGeometry args={[0.01, 0.32, 0.26]} />
            <meshStandardMaterial color={PALETTE.navy} roughness={0.6} />
          </mesh>
        </group>
      ))}
    </Zone>
  );
}

/* ================================================================== */
/* Nuclear baseload unit                                                */
/* ================================================================== */

function NuclearUnit({ nuclearN, onFocus }) {
  const { mats } = useSceneEnv();
  const bandMat = useRef(null);
  const cur = useRef(nuclearN);
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    cur.current = damp(cur.current, nuclearN, 1.5, dt);
    if (bandMat.current) bandMat.current.emissiveIntensity = 0.15 + cur.current * 1.1;
  });
  return (
    <Zone id="nuclear" onFocus={onFocus}>
      <mesh position={[6.0, 0.8, -6.2]} castShadow receiveShadow>
        <cylinderGeometry args={[1.35, 1.35, 1.6, 40]} />
        <meshStandardMaterial color="#F4F6F8" roughness={0.7} />
      </mesh>
      <mesh position={[6.0, 1.6, -6.2]} castShadow>
        <sphereGeometry args={[1.35, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#F8FAFC" roughness={0.6} />
      </mesh>
      <mesh position={[6.0, 1.58, -6.2]}>
        <cylinderGeometry args={[1.372, 1.372, 0.07, 40]} />
        <meshStandardMaterial color={PALETTE.gold} roughness={0.4} />
      </mesh>
      <mesh position={[6.0, 0.2, -6.2]}>
        <cylinderGeometry args={[1.37, 1.37, 0.08, 40]} />
        <meshStandardMaterial ref={bandMat} color="#3B82F6" emissive="#60A5FA" emissiveIntensity={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[9.0, 0.65, -5.8]} castShadow receiveShadow>
        <boxGeometry args={[3.0, 1.3, 1.8]} />
        <meshStandardMaterial color="#E3E8EE" roughness={0.85} />
      </mesh>
      <mesh position={[9.0, 1.34, -5.8]} castShadow>
        <boxGeometry args={[3.1, 0.08, 1.9]} />
        <meshStandardMaterial color="#9AA6B5" roughness={0.8} />
      </mesh>
      <mesh position={[9.0, 0.95, -4.895]} material={mats.windowGlow}>
        <boxGeometry args={[2.5, 0.16, 0.02]} />
      </mesh>
      <mesh position={[9.0, 0.36, -4.15]} castShadow receiveShadow>
        <boxGeometry args={[1.8, 0.72, 0.9]} />
        <meshStandardMaterial color="#EEF1F5" roughness={0.8} />
      </mesh>
      <mesh position={[9.0, 0.74, -4.15]}>
        <boxGeometry args={[1.84, 0.05, 0.94]} />
        <meshStandardMaterial color={PALETTE.gold} roughness={0.45} />
      </mesh>
      <mesh position={[7.7, 1.6, -7.3]} castShadow>
        <cylinderGeometry args={[0.09, 0.12, 3.2, 12]} />
        <meshStandardMaterial color="#D5DAE1" roughness={0.75} />
      </mesh>
      <mesh position={[7.7, 3.24, -7.3]} material={mats.beacon}>
        <sphereGeometry args={[0.035, 8, 6]} />
      </mesh>
      <SteamPlume position={[10.0, 1.4, -5.8]} intensity={nuclearN * 0.55} scale={0.45} count={8} />
    </Zone>
  );
}

/* ================================================================== */
/* High-voltage substation                                              */
/* ================================================================== */

const TRANSFORMER_X = [-1.5, -0.75, 0.0];

function Substation({ onFocus }) {
  const { mats } = useSceneEnv();
  return (
    <Zone id="substation" onFocus={onFocus}>
      {TRANSFORMER_X.map((x) => (
        <group key={x} position={[x, 0, -1.15]}>
          <mesh position={[0, 0.26, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.46, 0.44, 0.36]} />
            <meshStandardMaterial color="#8E9AAA" roughness={0.6} metalness={0.3} />
          </mesh>
          {[-0.26, 0.26].map((dx) => (
            <mesh key={dx} position={[dx, 0.24, 0]} castShadow>
              <boxGeometry args={[0.06, 0.32, 0.3]} />
              <meshStandardMaterial color="#7A8696" roughness={0.6} metalness={0.3} />
            </mesh>
          ))}
          {[-0.12, 0, 0.12].map((dx) => (
            <mesh key={dx} position={[dx, 0.58, 0]}>
              <cylinderGeometry args={[0.022, 0.03, 0.22, 8]} />
              <meshStandardMaterial color="#E5E7EB" roughness={0.4} />
            </mesh>
          ))}
          <Line points={[[0, 0.69, 0], [0, 1.0, -0.5]]} color={PALETTE.cable} lineWidth={1} />
        </group>
      ))}
      <Line points={[[-2.3, 1.0, -1.65], [0.75, 1.0, -1.95]]} color={PALETTE.cable} lineWidth={1.3} />
      <Line points={[[-2.15, 1.0, -0.3], [0.75, 1.0, -0.35]]} color={PALETTE.cable} lineWidth={1.3} />
      {[[-2.6, 1.1, -2.55, -2.55], [-2.6, 1.1, 0.2, 0.2], [-2.6, -2.6, -2.55, 0.2], [1.1, 1.1, -2.55, 0.2]].map(
        ([x0, x1, z0, z1], i) => (
          <mesh key={i} position={[(x0 + x1) / 2, 0.1, (z0 + z1) / 2]}>
            <boxGeometry args={[Math.max(0.015, x1 - x0), 0.2, Math.max(0.015, z1 - z0)]} />
            <meshStandardMaterial color="#AEB6C1" roughness={0.6} transparent opacity={0.7} />
          </mesh>
        )
      )}
      <group position={[-3.3, 0, -0.9]}>
        <mesh position={[0, 0.24, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.9, 0.48, 0.6]} />
          <meshStandardMaterial color="#F5F7FA" roughness={0.8} />
        </mesh>
        <mesh position={[0, 0.5, 0]}>
          <boxGeometry args={[0.94, 0.04, 0.64]} />
          <meshStandardMaterial color={PALETTE.navy} roughness={0.6} />
        </mesh>
        <mesh position={[0.1, 0.3, 0.302]} material={mats.windowGlow}>
          <boxGeometry args={[0.5, 0.14, 0.01]} />
        </mesh>
      </group>
    </Zone>
  );
}

/* ================================================================== */
/* Transmission network: pylons, sagging conductors, gold power pulses  */
/* ================================================================== */

function makeSampler(points) {
  const cum = [0];
  for (let i = 1; i < points.length; i += 1) cum.push(cum[i - 1] + points[i].distanceTo(points[i - 1]));
  const total = cum[cum.length - 1] || 1;
  return {
    total,
    at(d, out) {
      let lo = 0;
      let hi = cum.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] <= d) lo = mid;
        else hi = mid;
      }
      const seg = cum[hi] - cum[lo] || 1;
      return out.lerpVectors(points[lo], points[hi], (d - cum[lo]) / seg);
    }
  };
}

function buildRouteGeometry(route) {
  const nodes = route.nodes.map((n, i, arr) => {
    const prev = arr[Math.max(0, i - 1)];
    const next = arr[Math.min(arr.length - 1, i + 1)];
    let dx = next.x - prev.x;
    let dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const rotY = Math.atan2(dx, dz);
    const px = Math.cos(rotY);
    const pz = -Math.sin(rotY);
    const ax = n.kind === 'pylon' ? 0.7 : 0.42;
    const ay = n.kind === 'pylon' ? 1.32 : 1.22;
    return {
      ...n,
      rotY,
      attach: [
        new THREE.Vector3(n.x + px * ax, ay, n.z + pz * ax),
        new THREE.Vector3(n.x - px * ax, ay, n.z - pz * ax)
      ]
    };
  });
  const conductors = [0, 1].map((c) => {
    const pts = [];
    for (let i = 0; i < nodes.length - 1; i += 1) {
      const a = nodes[i].attach[c];
      const b = nodes[i + 1].attach[c];
      const sag = 0.08 + a.distanceTo(b) * 0.045;
      const steps = 14;
      for (let k = i === 0 ? 0 : 1; k <= steps; k += 1) {
        const t = k / steps;
        const p = new THREE.Vector3().lerpVectors(a, b, t);
        p.y -= sag * 4 * t * (1 - t);
        pts.push(p);
      }
    }
    return pts;
  });
  return { id: route.id, nodes, conductors, samplers: conductors.map(makeSampler) };
}

const PULSES_PER_CONDUCTOR = 3;

function RouteView({ route, intensity }) {
  const pulseRefs = useRef([]);
  const dist = useRef(0);
  const cur = useRef(intensity);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    cur.current = damp(cur.current, intensity, 2, dt);
    const I = cur.current;
    dist.current += dt * (0.9 + I * 2.6);
    const show = I > 0.035;
    route.samplers.forEach((smp, c) => {
      for (let k = 0; k < PULSES_PER_CONDUCTOR; k += 1) {
        const mesh = pulseRefs.current[c * PULSES_PER_CONDUCTOR + k];
        if (!mesh) continue;
        mesh.visible = show;
        if (!show) continue;
        const offset = (k / PULSES_PER_CONDUCTOR + c * 0.5 / PULSES_PER_CONDUCTOR) * smp.total;
        smp.at((dist.current + offset) % smp.total, mesh.position);
        mesh.scale.setScalar(0.75 + I * 0.6);
      }
    });
  });

  return (
    <group>
      {route.nodes.map((n, i) => (
        <mesh
          key={i}
          geometry={n.kind === 'pylon' ? getPylonGeo() : getGantryGeo()}
          position={[n.x, 0, n.z]}
          rotation-y={n.rotY}
          castShadow
        >
          <meshStandardMaterial color={n.kind === 'pylon' ? PALETTE.steel : '#8C97A5'} roughness={0.55} metalness={0.45} />
        </mesh>
      ))}
      {route.conductors.map((pts, c) => (
        <Line key={c} points={pts} color={PALETTE.cable} lineWidth={1.25} />
      ))}
      {Array.from({ length: PULSES_PER_CONDUCTOR * 2 }).map((_, i) => (
        <mesh
          key={i}
          geometry={getPulseGeo()}
          material={getPulseMat()}
          ref={(el) => {
            pulseRefs.current[i] = el;
          }}
        />
      ))}
    </group>
  );
}

function TransmissionNetwork({ intensities }) {
  const routes = useMemo(() => TRANSMISSION_ROUTES.map(buildRouteGeometry), []);
  return (
    <group>
      {routes.map((r) => (
        <RouteView key={r.id} route={r} intensity={intensities[r.id] || 0} />
      ))}
    </group>
  );
}

/* ================================================================== */
/* Hyperscale AI data center                                            */
/* ================================================================== */

const BAY_COUNT = 8;
const BAY_COLORS = ['#F5B942', '#F5B942', '#F5B942', '#F59E0B', '#F59E0B', '#F59E0B', '#EF4444', '#EF4444'];
const FAN_SPOTS = [5.15, 6.0, 8.8, 9.65].flatMap((x) => [[x, 3.55], [x, 5.25]]);

function DataCenter({ aiGw, demandN, onFocus }) {
  const { mats } = useSceneEnv();
  const bayMats = useMemo(
    () =>
      BAY_COLORS.map(
        (c) =>
          new THREE.MeshStandardMaterial({
            color: '#1A3150',
            emissive: new THREE.Color(c),
            emissiveIntensity: 0.05,
            roughness: 0.35,
            metalness: 0.25
          })
      ),
    []
  );
  useEffect(() => () => bayMats.forEach((m) => m.dispose()), [bayMats]);

  const fanRefs = useRef([]);
  const aiCur = useRef(aiGw);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    aiCur.current = damp(aiCur.current, aiGw, 3, dt);
    const level = aiCur.current;
    for (let i = 0; i < BAY_COUNT; i += 1) {
      const b = Math.max(0, Math.min(1, level - i));
      bayMats[i].emissiveIntensity = 0.05 + b * 1.6;
    }
    const speed = 1.6 + demandN * 1.6 + (level / 8) * 15;
    fanRefs.current.forEach((f) => {
      if (f) f.rotation.y += dt * speed;
    });
  });

  const finXs = useMemo(() => Array.from({ length: BAY_COUNT + 1 }, (_, i) => 4.6 + i * 0.7), []);

  return (
    <Zone id="datacenter" onFocus={onFocus}>
      {/* Main compute hall */}
      <mesh position={[7.4, 0.85, 4.4]} castShadow receiveShadow>
        <boxGeometry args={[6.0, 1.7, 3.4]} />
        <meshStandardMaterial color={PALETTE.navy} roughness={0.55} metalness={0.15} />
      </mesh>
      <mesh position={[7.4, 1.67, 4.4]}>
        <boxGeometry args={[6.26, 0.06, 3.66]} />
        <meshStandardMaterial color={PALETTE.gold} roughness={0.4} metalness={0.3} />
      </mesh>
      <mesh position={[7.4, 1.75, 4.4]} castShadow receiveShadow>
        <boxGeometry args={[6.2, 0.1, 3.6]} />
        <meshStandardMaterial color="#F5F7FA" roughness={0.8} />
      </mesh>
      <mesh position={[10.42, 0.85, 6.12]}>
        <boxGeometry args={[0.1, 1.7, 0.1]} />
        <meshStandardMaterial color={PALETTE.gold} roughness={0.4} />
      </mesh>
      {/* Compute hall indicator bays (light sequentially with What-If AI load) */}
      {bayMats.map((m, i) => (
        <mesh key={i} position={[4.95 + i * 0.7, 0.85, 6.108]} material={m}>
          <boxGeometry args={[0.46, 1.0, 0.02]} />
        </mesh>
      ))}
      <Instances limit={finXs.length} castShadow>
        <boxGeometry args={[0.07, 1.62, 0.08]} />
        <meshStandardMaterial color="#F8FAFC" roughness={0.6} />
        {finXs.map((x, i) => (
          <Instance key={i} position={[x, 0.83, 6.13]} />
        ))}
      </Instances>
      {/* East loading dock */}
      <mesh position={[10.85, 1.25, 4.4]} castShadow>
        <boxGeometry args={[0.9, 0.06, 2.8]} />
        <meshStandardMaterial color="#F5F7FA" roughness={0.7} />
      </mesh>
      {[3.55, 4.4, 5.25].map((z) => (
        <group key={z}>
          <mesh position={[10.41, 0.46, z]}>
            <boxGeometry args={[0.03, 0.86, 0.7]} />
            <meshStandardMaterial color={PALETTE.gold} roughness={0.45} />
          </mesh>
          <mesh position={[10.43, 0.44, z]}>
            <boxGeometry args={[0.03, 0.78, 0.62]} />
            <meshStandardMaterial color="#D7DDE5" roughness={0.65} />
          </mesh>
          <mesh position={[10.47, 0.1, z]}>
            <boxGeometry args={[0.08, 0.1, 0.5]} />
            <meshStandardMaterial color="#1F2937" roughness={0.8} />
          </mesh>
          <mesh position={[10.44, 0.95, z]} material={mats.lamp}>
            <boxGeometry args={[0.03, 0.04, 0.2]} />
          </mesh>
        </group>
      ))}
      {/* Rooftop chiller fans */}
      {FAN_SPOTS.map(([x, z], i) => (
        <group key={i} position={[x, 1.8, z]}>
          <mesh position={[0, 0.11, 0]} castShadow>
            <boxGeometry args={[0.72, 0.22, 0.72]} />
            <meshStandardMaterial color="#E5E9EF" roughness={0.7} />
          </mesh>
          <mesh position={[0, 0.235, 0]}>
            <cylinderGeometry args={[0.29, 0.29, 0.03, 24]} />
            <meshStandardMaterial color={PALETTE.navy} roughness={0.6} />
          </mesh>
          <group
            position={[0, 0.26, 0]}
            ref={(el) => {
              fanRefs.current[i] = el;
            }}
          >
            {[0, 1, 2, 3].map((k) => (
              <mesh key={k} rotation-y={(k * Math.PI) / 2} position={[0, 0, 0]}>
                <boxGeometry args={[0.5, 0.012, 0.08]} />
                <meshStandardMaterial color="#94A3B8" roughness={0.5} metalness={0.4} />
              </mesh>
            ))}
            <mesh>
              <cylinderGeometry args={[0.05, 0.05, 0.03, 12]} />
              <meshStandardMaterial color={PALETTE.gold} roughness={0.4} />
            </mesh>
          </group>
        </group>
      ))}
      {/* North office annex */}
      <mesh position={[8.6, 0.45, 2.2]} castShadow receiveShadow>
        <boxGeometry args={[2.2, 0.9, 0.9]} />
        <meshStandardMaterial color="#F5F7FA" roughness={0.75} />
      </mesh>
      <mesh position={[8.6, 0.92, 2.2]}>
        <boxGeometry args={[2.24, 0.05, 0.94]} />
        <meshStandardMaterial color={PALETTE.gold} roughness={0.4} />
      </mesh>
      <mesh position={[8.6, 0.52, 1.745]} material={mats.windowGlow}>
        <boxGeometry args={[1.9, 0.24, 0.01]} />
      </mesh>
      {/* DC yard transformer */}
      <mesh position={[3.95, 0.2, 2.95]} castShadow>
        <boxGeometry args={[0.36, 0.4, 0.3]} />
        <meshStandardMaterial color="#8E9AAA" roughness={0.6} metalness={0.3} />
      </mesh>
    </Zone>
  );
}

/* ================================================================== */
/* Animated service semi-trucks                                          */
/* ================================================================== */

const TRUCK_LIVERIES = [
  { body: '#F8FAFC', panel: PALETTE.navy },
  { body: PALETTE.navy, panel: '#F8FAFC' },
  { body: '#F8FAFC', panel: PALETTE.navy }
];
const WHEEL_SPOTS = [[0.2, 0.62], [-0.2, 0.62], [0.2, -0.5], [-0.2, -0.5], [0.2, -0.78], [-0.2, -0.78]];

function TruckModel({ api, livery }) {
  const { mats } = useSceneEnv();
  return (
    <group
      ref={(el) => {
        api.group = el;
      }}
    >
      <mesh position={[0, 0.12, -0.08]} castShadow>
        <boxGeometry args={[0.34, 0.08, 1.9]} />
        <meshStandardMaterial color="#334155" roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.43, -0.35]} castShadow receiveShadow>
        <boxGeometry args={[0.42, 0.5, 1.4]} />
        <meshStandardMaterial color={livery.body} roughness={0.55} />
      </mesh>
      <mesh position={[0, 0.3, -0.35]}>
        <boxGeometry args={[0.43, 0.05, 1.41]} />
        <meshStandardMaterial color={PALETTE.gold} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.5, -0.35]}>
        <boxGeometry args={[0.425, 0.16, 0.56]} />
        <meshStandardMaterial color={livery.panel} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.35, 0.63]} castShadow>
        <boxGeometry args={[0.42, 0.42, 0.42]} />
        <meshStandardMaterial color="#F8FAFC" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.47, 0.842]}>
        <boxGeometry args={[0.36, 0.14, 0.01]} />
        <meshStandardMaterial color="#1E3352" roughness={0.25} metalness={0.4} />
      </mesh>
      <mesh position={[0, 0.3, 0.632]}>
        <boxGeometry args={[0.425, 0.05, 0.425]} />
        <meshStandardMaterial color={PALETTE.gold} roughness={0.4} />
      </mesh>
      {[-0.14, 0.14].map((x) => (
        <mesh key={`h${x}`} position={[x, 0.22, 0.845]} material={mats.headlight}>
          <boxGeometry args={[0.08, 0.05, 0.012]} />
        </mesh>
      ))}
      {[-0.15, 0.15].map((x) => (
        <mesh key={`t${x}`} position={[x, 0.24, -1.055]} material={mats.taillight}>
          <boxGeometry args={[0.06, 0.04, 0.012]} />
        </mesh>
      ))}
      {WHEEL_SPOTS.map(([x, z], j) => (
        <group
          key={j}
          position={[x, 0.09, z]}
          ref={(el) => {
            api.wheels[j] = el;
          }}
        >
          <mesh rotation-z={Math.PI / 2} castShadow>
            <cylinderGeometry args={[0.09, 0.09, 0.07, 14]} />
            <meshStandardMaterial color="#1F2937" roughness={0.85} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function TruckFleet({ aiN }) {
  const path = useMemo(() => {
    const pts = TRUCK_PATH_POINTS.map(([x, z]) => new THREE.Vector3(x, 0.02, z));
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    curve.arcLengthDivisions = 600;
    const length = curve.getLength();
    const tmp = new THREE.Vector3();
    let bestU = 0;
    let bestD = Infinity;
    for (let i = 0; i <= 600; i += 1) {
      const u = i / 600;
      curve.getPointAt(u, tmp);
      const d = Math.hypot(tmp.x - TRUCK_DOCK_POINT[0], tmp.z - TRUCK_DOCK_POINT[1]);
      if (d < bestD) {
        bestD = d;
        bestU = u;
      }
    }
    return { curve, length, dockS: bestU * length };
  }, []);

  const trucksRef = useRef(null);
  if (!trucksRef.current) {
    trucksRef.current = [0, 1, 2].map((i) => ({
      group: null,
      wheels: [],
      s: (path.dockS + 1.5 + (i * path.length) / 3) % path.length,
      wait: 0,
      docked: false
    }));
  }

  const aiCur = useRef(aiN);
  const tmp = useMemo(() => ({ p: new THREE.Vector3(), t: new THREE.Vector3() }), []);

  const place = useCallback(
    (truck, step) => {
      if (!truck.group) return;
      const u = (((truck.s / path.length) % 1) + 1) % 1;
      path.curve.getPointAt(u, tmp.p);
      path.curve.getTangentAt(u, tmp.t);
      truck.group.position.copy(tmp.p);
      truck.group.rotation.y = Math.atan2(tmp.t.x, tmp.t.z);
      if (step) {
        truck.wheels.forEach((w) => {
          if (w) w.rotation.x += step / 0.09;
        });
      }
    },
    [path, tmp]
  );

  useLayoutEffect(() => {
    trucksRef.current.forEach((t) => place(t, 0));
  }, [place]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const L = path.length;
    const trucks = trucksRef.current;
    aiCur.current = damp(aiCur.current, aiN, 2, dt);
    const vMax = 1.25 + aiCur.current * 0.9;

    trucks.forEach((t, i) => {
      let gap = Infinity;
      trucks.forEach((o, j) => {
        if (j === i) return;
        const g = (o.s - t.s + L) % L;
        if (g < gap) gap = g;
      });
      let step = 0;
      if (t.wait > 0) {
        t.wait -= dt;
      } else {
        const dDock = (path.dockS - t.s + L) % L;
        if (t.docked && dDock > 3 && dDock < L - 3) t.docked = false;
        let v = vMax;
        if (!t.docked && dDock < 2.6) v *= 0.16 + 0.84 * (dDock / 2.6);
        if (gap < 2.75) v *= Math.max(0, Math.min(1, (gap - 2.3) / 0.45));
        step = v * dt;
        if (!t.docked && dDock < 2.6 && step >= dDock) {
          step = dDock;
          t.s = path.dockS;
          t.wait = 2.8;
          t.docked = true;
        } else {
          t.s = (t.s + step) % L;
        }
      }
      place(t, step);
    });
  });

  return (
    <group>
      {trucksRef.current.map((api, i) => (
        <TruckModel key={i} api={api} livery={TRUCK_LIVERIES[i]} />
      ))}
    </group>
  );
}

/* ================================================================== */
/* Grid operations center and parking                                   */
/* ================================================================== */

const PARKED_CARS = [
  [-1.75, 6.05, '#F8FAFC'], [-0.85, 6.05, PALETTE.navy], [0.05, 6.05, PALETTE.gold],
  [-1.3, 6.95, '#CBD5E1'], [-0.4, 6.95, '#F8FAFC'], [0.5, 6.95, '#475569']
];

function OpsCenter() {
  const { mats } = useSceneEnv();
  return (
    <group>
      <mesh position={[-0.6, 0.45, 4.6]} castShadow receiveShadow>
        <boxGeometry args={[2.4, 0.9, 1.4]} />
        <meshStandardMaterial color="#F5F7FA" roughness={0.75} />
      </mesh>
      <mesh position={[-0.6, 0.92, 4.6]}>
        <boxGeometry args={[2.46, 0.05, 1.46]} />
        <meshStandardMaterial color={PALETTE.gold} roughness={0.4} />
      </mesh>
      <mesh position={[-0.6, 0.97, 4.6]} castShadow>
        <boxGeometry args={[2.5, 0.06, 1.5]} />
        <meshStandardMaterial color="#E2E8F0" roughness={0.8} />
      </mesh>
      <mesh position={[-0.6, 0.5, 5.305]} material={mats.windowGlow}>
        <boxGeometry args={[2.1, 0.3, 0.01]} />
      </mesh>
      <mesh position={[-0.6, 0.5, 3.895]} material={mats.windowGlow}>
        <boxGeometry args={[2.1, 0.3, 0.01]} />
      </mesh>
      <mesh position={[0.2, 1.35, 4.4]} castShadow>
        <cylinderGeometry args={[0.015, 0.02, 0.7, 6]} />
        <meshStandardMaterial color={PALETTE.steelDark} roughness={0.6} />
      </mesh>
      {PARKED_CARS.map(([x, z, color], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.09, 0]} castShadow>
            <boxGeometry args={[0.24, 0.1, 0.44]} />
            <meshStandardMaterial color={color} roughness={0.45} />
          </mesh>
          <mesh position={[0, 0.17, -0.02]}>
            <boxGeometry args={[0.2, 0.08, 0.24]} />
            <meshStandardMaterial color="#1E3352" roughness={0.3} metalness={0.3} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* ================================================================== */
/* Analytics 3D overlay: matte columns rising above each zone           */
/* ================================================================== */

function AnalyticsColumn({ anchor, color, capColor, targetHeight, active, title, valueText }) {
  const root = useRef(null);
  const col = useRef(null);
  const cap = useRef(null);
  const plinth = useRef(null);
  const labelGroup = useRef(null);
  const anim = useRef({ w: active ? 1 : 0, h: targetHeight });

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const a = anim.current;
    a.w = damp(a.w, active ? 1 : 0, 4.5, dt);
    a.h = damp(a.h, targetHeight, 4.5, dt);
    const h = Math.max(0.001, a.h * a.w);
    if (root.current) root.current.visible = a.w > 0.01;
    if (col.current) {
      col.current.scale.set(1, h, 1);
      col.current.position.y = 0.06 + h / 2;
    }
    if (cap.current) cap.current.position.y = 0.06 + h + 0.02;
    if (plinth.current) plinth.current.scale.set(Math.max(0.001, a.w), 1, Math.max(0.001, a.w));
    if (labelGroup.current) labelGroup.current.position.y = 0.06 + h + 0.42;
  });

  return (
    <group ref={root} position={[anchor.x, anchor.y, anchor.z]}>
      <mesh ref={plinth} position={[0, 0.03, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.12, 0.06, 1.12]} />
        <meshStandardMaterial color="#F8FAFC" roughness={0.7} />
      </mesh>
      <mesh ref={col} position={[0, 0.5, 0]} castShadow>
        <boxGeometry args={[0.82, 1, 0.82]} />
        <meshStandardMaterial color={color} roughness={0.62} metalness={0.05} />
      </mesh>
      <mesh ref={cap} castShadow>
        <boxGeometry args={[0.86, 0.04, 0.86]} />
        <meshStandardMaterial color={capColor || '#FFFFFF'} roughness={0.5} />
      </mesh>
      <group ref={labelGroup}>
        <Html center zIndexRange={[8, 0]} style={{ pointerEvents: 'none' }}>
          <div
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E2E8F0] bg-white/95 px-2.5 py-1 text-[11px] font-semibold leading-none text-[#0C1D33] shadow-[0_4px_14px_rgba(12,29,51,0.14)] transition-opacity duration-500 ${
              active ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <span className="h-2 w-2 shrink-0 rounded-sm" style={{ backgroundColor: color }} />
            <span>{title}</span>
            <span className="font-mono text-[10.5px] font-medium tabular-nums text-[#475569]">{valueText}</span>
          </div>
        </Html>
      </group>
    </group>
  );
}

function AnalyticsLayer({ active, snap, stats }) {
  const scale = 4.4 / Math.max(1, stats.fuelMax);
  const items = [
    { key: 'gas', gw: snap.fuels.gas, share: snap.shares.gas },
    { key: 'wind', gw: snap.fuels.wind, share: snap.shares.wind },
    { key: 'solar', gw: snap.fuels.solar, share: snap.shares.solar },
    { key: 'nuclear', gw: snap.fuels.nuclear, share: snap.shares.nuclear },
    { key: 'ai', gw: snap.aiGw, share: snap.shares.ai }
  ];
  return (
    <group>
      {items.map((it) => {
        const valueText = !snap.hasData
          ? 'Loading'
          : it.key === 'ai'
            ? `+${fmtGw(it.gw)} GW \u00b7 ${it.share.toFixed(0)}% of load`
            : `${fmtGw(it.gw)} GW \u00b7 ${it.share.toFixed(0)}%`;
        return (
          <AnalyticsColumn
            key={it.key}
            anchor={ANALYTICS_ANCHORS[it.key]}
            color={FUEL_COLORS[it.key]}
            capColor={it.key === 'ai' ? PALETTE.gold : '#FFFFFF'}
            targetHeight={0.12 + Math.max(0, it.gw) * scale}
            active={active}
            title={FUEL_LABELS[it.key]}
            valueText={valueText}
          />
        );
      })}
    </group>
  );
}

/* ================================================================== */
/* Operations labels                                                    */
/* ================================================================== */

function OperationLabels({ visible, snap, focusZone, onFocus }) {
  const v = (gw, suffix = 'GW') => (snap.hasData ? `${fmtGw(gw)} ${suffix}` : 'Loading');
  const labels = [
    { id: 'gas', position: [-1.0, 4.0, -6.2], title: 'Natural Gas', value: v(snap.fuels.gas), accent: FUEL_COLORS.gas },
    { id: 'wind', position: [-9.0, 5.5, -5.8], title: 'Wind Farm', value: v(snap.fuels.wind), accent: FUEL_COLORS.wind },
    { id: 'solar', position: [-8.4, 1.5, 5.3], title: 'Solar PV', value: v(snap.fuels.solar), accent: FUEL_COLORS.solar },
    { id: 'nuclear', position: [6.0, 3.6, -6.2], title: 'Nuclear', value: v(snap.fuels.nuclear), accent: FUEL_COLORS.nuclear },
    { id: 'substation', position: [-0.75, 2.3, -1.15], title: 'HV Substation', value: v(snap.demandGw, 'GW load'), accent: PALETTE.navy },
    {
      id: 'datacenter',
      position: [7.4, 3.0, 4.4],
      title: 'AI Data Center',
      value: snap.aiGw > 0 ? `+${fmtGw(snap.aiGw)} GW What-If` : 'Baseline load',
      accent: snap.aiGw >= 6 ? PALETTE.coral : snap.aiGw > 0 ? PALETTE.amber : PALETTE.gold
    }
  ];
  return (
    <group>
      {labels.map((l) => (
        <ZoneLabel
          key={l.id}
          position={l.position}
          title={l.title}
          value={l.value}
          accent={l.accent}
          visible={visible}
          active={focusZone === l.id}
          onClick={() => onFocus(l.id)}
        />
      ))}
    </group>
  );
}

/* ================================================================== */
/* Scene assembly                                                       */
/* ================================================================== */

function GridSceneContent({
  data,
  hourIndex,
  selectedRegionId,
  viewMode,
  cameraPreset,
  whatIfAiLoadGw,
  whatIfRegionId,
  focusZone,
  focusNonce,
  onFocusZone
}) {
  const regionId = selectedRegionId || 'ERCO';
  const stats = useMemo(() => computeSeriesStats(data, regionId), [data, regionId]);
  const snap = useMemo(
    () => computeCampusSnapshot(data, regionId, hourIndex, whatIfAiLoadGw, whatIfRegionId),
    [data, regionId, hourIndex, whatIfAiLoadGw, whatIfRegionId]
  );
  const sun = useMemo(() => computeSunState(snap.period, snap.regionId), [snap.period, snap.regionId]);

  const envRef = useRef({ night: 0, day: 1 });
  const mats = useMemo(
    () => ({
      windowGlow: new THREE.MeshStandardMaterial({
        color: '#2A4365',
        emissive: new THREE.Color('#FFC965'),
        emissiveIntensity: 0.06,
        roughness: 0.3,
        metalness: 0.3
      }),
      headlight: new THREE.MeshStandardMaterial({ color: '#F8FAFC', emissive: new THREE.Color('#FFF1C1'), emissiveIntensity: 0.3 }),
      taillight: new THREE.MeshStandardMaterial({ color: '#B91C1C', emissive: new THREE.Color('#EF4444'), emissiveIntensity: 0.35 }),
      lamp: new THREE.MeshStandardMaterial({ color: '#E2E8F0', emissive: new THREE.Color('#FFD58A'), emissiveIntensity: 0.02 }),
      beacon: new THREE.MeshStandardMaterial({ color: '#B91C1C', emissive: new THREE.Color('#EF4444'), emissiveIntensity: 0.4 })
    }),
    []
  );
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  const ctx = useMemo(() => ({ envRef, mats }), [mats]);

  const norm = useMemo(
    () => ({
      gas: clamp01(snap.fuels.gas / stats.gas),
      wind: clamp01(snap.fuels.wind / stats.wind),
      solar: clamp01(snap.fuels.solar / stats.solar),
      nuclear: clamp01(snap.fuels.nuclear / stats.nuclear),
      demand: clamp01(snap.demandGw / stats.demand),
      ai: clamp01(snap.aiGw / 8)
    }),
    [snap, stats]
  );

  const intensities = useMemo(
    () => ({
      wind: norm.wind,
      gas: norm.gas,
      nuclear: norm.nuclear,
      solar: norm.solar,
      datacenter: clamp01(norm.demand * 0.8 + norm.ai * 0.45)
    }),
    [norm]
  );

  const isAnalytics = viewMode === 'analytics';

  return (
    <SceneEnvContext.Provider value={ctx}>
      <LightingRig sun={sun} />
      <CameraRig presetKey={resolveCameraPresetKey(cameraPreset)} focusZone={focusZone} focusNonce={focusNonce} />
      <Platform />
      <GroundPads />
      <Roads />
      <Trees />
      <StreetLamps />
      <GasStation gasN={norm.gas} onFocus={onFocusZone} />
      <WindFarm windN={norm.wind} onFocus={onFocusZone} />
      <SolarField solarN={norm.solar} onFocus={onFocusZone} />
      <NuclearUnit nuclearN={norm.nuclear} onFocus={onFocusZone} />
      <Substation onFocus={onFocusZone} />
      <TransmissionNetwork intensities={intensities} />
      <DataCenter aiGw={snap.aiGw} demandN={norm.demand} onFocus={onFocusZone} />
      <TruckFleet aiN={norm.ai} />
      <OpsCenter />
      <AnalyticsLayer active={isAnalytics} snap={snap} stats={stats} />
      <OperationLabels visible={!isAnalytics} snap={snap} focusZone={focusZone} onFocus={onFocusZone} />
    </SceneEnvContext.Provider>
  );
}

const ZONE_NAMES = {
  gas: 'Natural Gas Station',
  wind: 'Wind Farm Ridge',
  solar: 'Solar PV Field',
  nuclear: 'Nuclear Baseload Unit',
  substation: 'HV Substation',
  datacenter: 'AI Data Center'
};

/**
 * Living, sunlit 3D architectural power and AI data center campus for the
 * selected Balancing Authority, driven by live EIA telemetry.
 */
export default function GridScene3D({
  data = null,
  hourIndex = 0,
  selectedRegionId = 'ERCO',
  onSelectRegion = () => {},
  viewMode = 'operations',
  cameraPreset = 'overview',
  whatIfAiLoadGw = 0,
  whatIfRegionId = 'ERCO'
}) {
  const [focus, setFocus] = useState({ zone: null, nonce: 0 });

  useEffect(() => {
    setFocus((f) => (f.zone ? { zone: null, nonce: f.nonce + 1 } : f));
  }, [cameraPreset]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') setFocus((f) => (f.zone ? { zone: null, nonce: f.nonce + 1 } : f));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleFocusZone = useCallback((zone) => {
    setFocus((f) => ({ zone, nonce: f.nonce + 1 }));
  }, []);

  const clearFocus = useCallback(() => {
    setFocus((f) => ({ zone: null, nonce: f.nonce + 1 }));
  }, []);

  // onSelectRegion is part of the stable scene contract; region selection lives in the HUD pills.
  void onSelectRegion;

  return (
    <SceneErrorBoundary>
      <div className="relative h-full w-full bg-[#EEF2F6]">
        <Canvas
          shadows
          dpr={[1, 1.75]}
          camera={{ position: CAMERA_PRESETS.campus.position, fov: 32, near: 0.1, far: 220 }}
          gl={{ antialias: true, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            gl.toneMapping = THREE.NeutralToneMapping !== undefined ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.0;
          }}
        >
          <GridSceneContent
            data={data}
            hourIndex={hourIndex}
            selectedRegionId={selectedRegionId}
            viewMode={viewMode}
            cameraPreset={cameraPreset}
            whatIfAiLoadGw={whatIfAiLoadGw}
            whatIfRegionId={whatIfRegionId}
            focusZone={focus.zone}
            focusNonce={focus.nonce}
            onFocusZone={handleFocusZone}
          />
        </Canvas>
        {focus.zone && (
          <button
            type="button"
            onClick={clearFocus}
            className="absolute left-1/2 top-[84px] z-[15] -translate-x-1/2 rounded-full border border-[#E2E8F0] bg-white/95 px-3 py-1.5 text-[11px] font-semibold text-[#0C1D33] shadow-[0_4px_14px_rgba(12,29,51,0.14)] hover:border-[#F5B942]"
          >
            Viewing {ZONE_NAMES[focus.zone] || 'zone'} &middot; Back to campus (Esc)
          </button>
        )}
      </div>
    </SceneErrorBoundary>
  );
}
