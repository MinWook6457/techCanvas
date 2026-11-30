import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import FitCamera from '../shared/FitCamera';
import SceneLabel from '../shared/SceneLabel';
import { useThemeColors } from '../shared/useThemeColors';
import { DOMAIN, type Landscape, type PathPoint } from './landscapes';

const SEGMENTS = 72;
/** 가장 높은 지점의 화면상 높이 */
const HEIGHT = 2.3;
const LIFT = 0.035;
const BALL_RADIUS = 0.13;

/** 낮은 곳(진한 파랑) → 높은 곳(옅은 파랑). 한 가지 색상의 밝기만 바꾼다. */
const RAMP = ['#104281', '#1c5cab', '#2a78d6', '#5598e7', '#86b6ef', '#b7d3f6'].map((hex) => new THREE.Color(hex));

function rampColor(t: number, out: THREE.Color) {
  // 바닥 근처에서 색이 더 빨리 변하도록 해 낮은 지형의 굴곡이 잘 보이게 한다
  const u = Math.pow(Math.min(1, Math.max(0, t)), 0.55) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(u));
  return out.lerpColors(RAMP[i]!, RAMP[i + 1]!, u - i);
}

function useTerrain(landscape: Landscape) {
  const terrain = useMemo(() => {
    const { f } = landscape;
    const n = SEGMENTS + 1;
    const coord = (i: number) => -DOMAIN + (2 * DOMAIN * i) / SEGMENTS;

    let min = Infinity;
    let max = -Infinity;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const v = f(coord(i), coord(j));
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    const heightOf = (x: number, y: number) => ((f(x, y) - min) / (max - min)) * HEIGHT;

    // 표면: (x, 높이, y)
    const positions = new Float32Array(n * n * 3);
    const colors = new Float32Array(n * n * 3);
    const color = new THREE.Color();
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = (j * n + i) * 3;
        const h = heightOf(coord(i), coord(j));
        positions[k] = coord(i);
        positions[k + 1] = h;
        positions[k + 2] = coord(j);
        rampColor(h / HEIGHT, color);
        colors[k] = color.r;
        colors[k + 1] = color.g;
        colors[k + 2] = color.b;
      }
    }
    const indices: number[] = [];
    for (let j = 0; j < SEGMENTS; j++) {
      for (let i = 0; i < SEGMENTS; i++) {
        const a = j * n + i;
        const b = a + 1;
        const c = a + n;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const surface = new THREE.BufferGeometry();
    surface.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    surface.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    surface.setIndex(indices);
    surface.computeVertexNormals();

    // 표면 위에 얹는 격자선 (와이어프레임의 대각선 없이 가로·세로만)
    const every = 6;
    const lines: number[] = [];
    for (let s = 0; s <= SEGMENTS; s += every) {
      for (let t = 0; t < SEGMENTS; t++) {
        const p = [coord(s), coord(t), coord(t + 1)] as const;
        lines.push(p[0], heightOf(p[0], p[1]) + 0.012, p[1], p[0], heightOf(p[0], p[2]) + 0.012, p[2]);
        lines.push(p[1], heightOf(p[1], p[0]) + 0.012, p[0], p[2], heightOf(p[2], p[0]) + 0.012, p[0]);
      }
    }
    const grid = new THREE.BufferGeometry();
    grid.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));

    return { surface, grid, heightOf };
  }, [landscape]);

  useEffect(
    () => () => {
      terrain.surface.dispose();
      terrain.grid.dispose();
    },
    [terrain],
  );

  return terrain;
}

function Ball({ target, snap, color }: { target: THREE.Vector3; snap: boolean; color: string }) {
  const ref = useRef<THREE.Mesh>(null);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    if (snap) ref.current?.position.copy(target);
    invalidate();
  }, [target, snap, invalidate]);

  useFrame((state, delta) => {
    const mesh = ref.current;
    if (!mesh) return;
    const k = 1 - Math.exp(-Math.min(delta, 1 / 30) * 16);
    mesh.position.lerp(target, k);
    if (mesh.position.distanceToSquared(target) > 1e-6) state.invalidate();
  });

  return (
    <mesh ref={ref} position={target}>
      <sphereGeometry args={[BALL_RADIUS, 32, 24]} />
      <meshStandardMaterial color={color} roughness={0.35} />
    </mesh>
  );
}

interface SceneProps {
  landscape: Landscape;
  points: PathPoint[];
  step: number;
  onPick: (x: number, y: number) => void;
}

function Scene({ landscape, points, step, onPick }: SceneProps) {
  const colors = useThemeColors();
  const gl = useThree((s) => s.gl);
  const { surface, grid, heightOf } = useTerrain(landscape);

  const onSurface = (x: number, y: number, lift = LIFT) => new THREE.Vector3(x, heightOf(x, y) + lift, y);

  // 지나온 길: 걸음 사이를 잘게 나눠 표면 굴곡을 따라가게 한다
  const trail = useMemo(() => {
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < step; i++) {
      const a = points[i]!;
      const b = points[i + 1]!;
      for (let s = 0; s < 8; s++) {
        const t = s / 8;
        out.push(onSurface(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t));
      }
    }
    const last = points[step]!;
    out.push(onSurface(last.x, last.y));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, step, heightOf]);

  const current = points[step]!;
  const ballTarget = useMemo(
    () => onSurface(current.x, current.y, BALL_RADIUS * 0.95),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [current, heightOf],
  );

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > 5) return; // 드래그(회전)였다면 무시
    const clamp = (v: number) => Math.max(-DOMAIN + 0.1, Math.min(DOMAIN - 0.1, v));
    onPick(clamp(e.point.x), clamp(e.point.z));
  };

  return (
    <>
      <ambientLight intensity={2.1} />
      <directionalLight position={[3, 8, 4]} intensity={1.9} />

      <mesh
        geometry={surface}
        onClick={handleClick}
        onPointerOver={() => (gl.domElement.style.cursor = 'crosshair')}
        onPointerOut={() => (gl.domElement.style.cursor = '')}
      >
        <meshStandardMaterial vertexColors roughness={0.9} metalness={0} side={THREE.DoubleSide} />
      </mesh>
      <lineSegments geometry={grid}>
        <lineBasicMaterial color={colors.dark ? '#0d0d0d' : '#ffffff'} transparent opacity={0.28} />
      </lineSegments>

      {landscape.minima.map((m) => {
        const base = onSurface(m.x, m.y);
        const top = base.clone().setY(base.y + 0.7);
        return (
          <group key={m.label}>
            <Line points={[base, top]} color={colors.ink} lineWidth={1.25} />
            <SceneLabel position={top}>{m.label}</SceneLabel>
          </group>
        );
      })}

      {trail.length > 1 && <Line points={trail} color={colors.s2} lineWidth={3} />}
      {points.slice(0, step + 1).map((p, i) => (
        <mesh key={i} position={onSurface(p.x, p.y)}>
          <sphereGeometry args={[0.04, 12, 8]} />
          <meshBasicMaterial color={colors.ink} />
        </mesh>
      ))}
      <Ball target={ballTarget} snap={step === 0} color={colors.s2} />

      <OrbitControls
        makeDefault
        enablePan={false}
        enableZoom={false}
        minPolarAngle={0.3}
        maxPolarAngle={1.4}
        target={[0, 0.55, 0]}
      />
      <FitCamera base={[-4.2, 4.9, 5.8]} />
    </>
  );
}

export default function GradientDescentScene(props: SceneProps) {
  return (
    <Canvas flat frameloop="demand" dpr={[1, 2]} camera={{ position: [-4.2, 4.9, 5.8], fov: 38 }}>
      <Scene {...props} />
    </Canvas>
  );
}
