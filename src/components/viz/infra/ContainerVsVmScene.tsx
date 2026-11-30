import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Edges, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import FitCamera from '../shared/FitCamera';
import SceneLabel from '../shared/SceneLabel';
import { useThemeColors } from '../shared/useThemeColors';
import { BLOCKS, COMPARE_STEP, DEPTH, TOWERS, TOWER_TOP, TOWER_X, type Block, type Kind } from './layers';

interface BlockProps {
  block: Block;
  shown: boolean;
  /** 비교 단계에서 주제가 아닌 층은 배경색 쪽으로 흐려진다 */
  dimmed: boolean;
  active: boolean;
  color: string;
  fade: string;
  edge: string;
  compact: boolean;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
}

function BlockMesh({ block, shown, dimmed, active, color, fade, edge, compact, onHover, onSelect }: BlockProps) {
  const group = useRef<THREE.Group>(null);
  const material = useRef<THREE.MeshStandardMaterial>(null);
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const anim = useRef({ grow: 0, dim: 0 });
  const base = useMemo(() => new THREE.Color(color), [color]);
  const faded = useMemo(() => new THREE.Color(fade), [fade]);

  useEffect(() => {
    invalidate();
  }, [shown, dimmed, active, base, faded, invalidate]);

  // 위에서 떨어지며 커지는 등장, 그리고 흐려지는 전환
  useFrame((state, delta) => {
    const g = group.current;
    const m = material.current;
    if (!g || !m) return;
    const dt = Math.min(delta, 1 / 30);
    const a = anim.current;
    const growTo = shown ? 1 : 0;
    const dimTo = dimmed ? 1 : 0;
    a.grow = THREE.MathUtils.damp(a.grow, growTo, 9, dt);
    a.dim = THREE.MathUtils.damp(a.dim, dimTo, 8, dt);

    g.visible = a.grow > 0.01;
    g.scale.setScalar(Math.max(a.grow, 0.001));
    g.position.y = block.y + (1 - a.grow) * 1.3;
    m.color.copy(base).lerp(faded, a.dim * 0.8);

    if (Math.abs(a.grow - growTo) > 0.002 || Math.abs(a.dim - dimTo) > 0.002) state.invalidate();
  });

  const handlers = shown
    ? {
        onPointerOver: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          gl.domElement.style.cursor = 'pointer';
          onHover(block.id);
        },
        onPointerOut: () => {
          gl.domElement.style.cursor = '';
          onHover(null);
        },
        onClick: (e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          if (e.delta <= 5) onSelect(block.id); // 드래그(회전)는 선택으로 치지 않는다
        },
      }
    : {};

  return (
    <group ref={group} position={[block.x, block.y, 0]}>
      <mesh {...handlers}>
        <boxGeometry args={[block.w, block.h, DEPTH]} />
        <meshStandardMaterial
          ref={material}
          color={color}
          roughness={0.75}
          emissive="#ffffff"
          emissiveIntensity={active ? 0.16 : 0}
        />
        <Edges color={edge} threshold={15} />
      </mesh>
      <SceneLabel
        variant="on-fill"
        position={[0, 0, DEPTH / 2 + 0.02]}
        opacity={shown ? (dimmed ? 0.3 : 1) : 0}
      >
        {compact ? block.short : block.label}
      </SceneLabel>
    </group>
  );
}

interface SceneProps {
  step: number;
  activeId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string | null) => void;
}

function Scene({ step, activeId, onHover, onSelect }: SceneProps) {
  const colors = useThemeColors();
  const compact = useThree((s) => s.size.width) < 600;
  const comparing = step === COMPARE_STEP;

  const fill: Record<Kind, string> = {
    hw: colors['neutral-fill'],
    os: colors.s2,
    virt: colors.s1,
    app: colors.s3,
  };

  return (
    <>
      <ambientLight intensity={2.2} />
      <directionalLight position={[4, 7, 9]} intensity={1.7} />

      {BLOCKS.map((block) => (
        <BlockMesh
          key={block.id}
          block={block}
          shown={step >= block.step}
          dimmed={comparing && block.kind !== 'os'}
          active={activeId === block.id}
          color={fill[block.kind]}
          fade={colors.surface}
          edge={colors.surface}
          compact={compact}
          onHover={onHover}
          onSelect={onSelect}
        />
      ))}

      {(['vm', 'ct'] as const).map((tower) => (
        <group key={tower}>
          <SceneLabel variant="title" position={[TOWER_X[tower], -0.45, DEPTH / 2]}>
            {TOWERS[tower].name}
            <small>{TOWERS[tower].motto}</small>
          </SceneLabel>
          <SceneLabel position={[TOWER_X[tower], TOWER_TOP[tower] + 0.4, 0]} opacity={comparing ? 1 : 0}>
            {TOWERS[tower].osCount}
          </SceneLabel>
        </group>
      ))}

      <OrbitControls
        makeDefault
        enablePan={false}
        enableZoom={false}
        minPolarAngle={0.85}
        maxPolarAngle={1.5}
        minAzimuthAngle={-0.8}
        maxAzimuthAngle={0.8}
        target={[0, 0.75, 0]}
      />
      <FitCamera base={[0, 3.1, 9.4]} minAspect={1.8} />
    </>
  );
}

export default function ContainerVsVmScene(props: SceneProps) {
  return (
    <Canvas
      flat
      frameloop="demand"
      dpr={[1, 2]}
      camera={{ position: [0, 3.1, 9.4], fov: 34 }}
      onPointerMissed={() => props.onSelect(null)}
    >
      <Scene {...props} />
    </Canvas>
  );
}
