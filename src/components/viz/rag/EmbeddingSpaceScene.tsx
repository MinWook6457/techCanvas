import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import FitCamera from '../shared/FitCamera';
import SceneLabel from '../shared/SceneLabel';
import { useThemeColors } from '../shared/useThemeColors';
import { CHUNKS, TOPICS, type Match, type Query, type TopicId, type Vec3 } from './embeddings';

/** 단위 벡터를 화면에 그릴 때의 반지름 */
const R = 2;
const ORIGIN = new THREE.Vector3(0, 0, 0);
const toWorld = (v: Vec3, scale = R) => new THREE.Vector3(v[0] * scale, v[1] * scale, v[2] * scale);

/** 구의 윤곽을 알려 주는 큰 원 세 개 */
function Globe({ color }: { color: string }) {
  const circle = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R));
    }
    return pts;
  }, []);
  return (
    <group>
      <Line points={circle} color={color} lineWidth={1} transparent opacity={0.55} />
      <Line points={circle} color={color} lineWidth={1} transparent opacity={0.55} rotation={[Math.PI / 2, 0, 0]} />
      <Line points={circle} color={color} lineWidth={1} transparent opacity={0.55} rotation={[0, 0, Math.PI / 2]} />
    </group>
  );
}

/** 질문 점. 질문이 바뀌면 구면을 따라 새 자리로 미끄러진다. */
function QueryDot({ target, color, ring }: { target: THREE.Vector3; color: string; ring: string }) {
  const ref = useRef<THREE.Group>(null);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    invalidate();
  }, [target, invalidate]);

  useFrame((state, delta) => {
    const g = ref.current;
    if (!g) return;
    const k = 1 - Math.exp(-Math.min(delta, 1 / 30) * 7);
    g.position.lerp(target, k).setLength(R);
    if (g.position.distanceToSquared(target) > 1e-5) state.invalidate();
  });

  return (
    <group ref={ref} position={target}>
      <mesh>
        <sphereGeometry args={[0.13, 28, 20]} />
        <meshStandardMaterial color={color} roughness={0.35} />
      </mesh>
      <mesh>
        <sphereGeometry args={[0.165, 28, 20]} />
        <meshBasicMaterial color={ring} side={THREE.BackSide} />
      </mesh>
    </group>
  );
}

interface SceneProps {
  query: Query;
  matches: Match[];
}

function Scene({ query, matches }: SceneProps) {
  const colors = useThemeColors();
  const gl = useThree((s) => s.gl);
  const [hovered, setHovered] = useState<string | null>(null);

  const topicColor: Record<TopicId, string> = {
    leave: colors.s1,
    device: colors.s3,
    expense: colors['neutral-fill'],
  };
  const rank = new Map(matches.map((m, i) => [m.chunk.id, i + 1]));
  const queryPoint = useMemo(() => toWorld(query.v), [query]);
  const hoveredChunk = CHUNKS.find((c) => c.id === hovered);

  return (
    <>
      <ambientLight intensity={2.3} />
      <directionalLight position={[4, 6, 5]} intensity={1.6} />

      <Globe color={colors['line-strong']} />
      <mesh>
        <sphereGeometry args={[0.05, 16, 12]} />
        <meshBasicMaterial color={colors['ink-3']} />
      </mesh>

      {(Object.keys(TOPICS) as TopicId[]).map((id) => (
        <SceneLabel key={id} variant="title" position={toWorld(TOPICS[id].center, R * 1.48)}>
          {TOPICS[id].name}
        </SceneLabel>
      ))}

      {CHUNKS.map((chunk) => {
        const position = toWorld(chunk.v);
        const place = rank.get(chunk.id);
        return (
          <group key={chunk.id}>
            <mesh
              position={position}
              scale={place ? 1.25 : 1}
              onPointerOver={(e) => {
                e.stopPropagation();
                gl.domElement.style.cursor = 'pointer';
                setHovered(chunk.id);
              }}
              onPointerOut={() => {
                gl.domElement.style.cursor = '';
                setHovered(null);
              }}
            >
              <sphereGeometry args={[0.085, 24, 16]} />
              <meshStandardMaterial color={topicColor[chunk.topic]} roughness={0.5} />
            </mesh>
            {place && (
              <>
                {/* 원점에서 뻗은 두 화살이 이루는 각이 작을수록 뜻이 가깝다 */}
                <Line points={[ORIGIN, position]} color={colors.ink} lineWidth={1.5} transparent opacity={0.55} />
                <Line points={[queryPoint, position]} color={colors.s2} lineWidth={2} dashed dashSize={0.07} gapSize={0.05} />
                <SceneLabel position={position.clone().multiplyScalar(1.13)}>{place}</SceneLabel>
              </>
            )}
          </group>
        );
      })}

      <Line points={[ORIGIN, queryPoint]} color={colors.s2} lineWidth={3} />
      <QueryDot target={queryPoint} color={colors.s2} ring={colors.surface} />
      <SceneLabel position={queryPoint.clone().multiplyScalar(1.2)}>질문</SceneLabel>

      {hoveredChunk && !rank.has(hoveredChunk.id) && (
        <SceneLabel position={toWorld(hoveredChunk.v, R * 1.14)}>{hoveredChunk.text}</SceneLabel>
      )}

      <OrbitControls makeDefault enablePan={false} enableZoom={false} minPolarAngle={0.35} maxPolarAngle={2.6} />
      <FitCamera base={[3.4, 2.5, 5.6]} minAspect={1.45} />
    </>
  );
}

export default function EmbeddingSpaceScene(props: SceneProps) {
  return (
    <Canvas flat frameloop="demand" dpr={[1, 2]} camera={{ position: [3.4, 2.5, 5.6], fov: 38 }}>
      <Scene {...props} />
    </Canvas>
  );
}
