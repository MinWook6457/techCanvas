import type { ReactNode } from 'react';
import { useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import type { Vector3 } from 'three';

interface Props {
  position: Vector3 | [number, number, number];
  /** viz.css 의 .viz-3d-label--* 변형 */
  variant?: 'tag' | 'title' | 'on-fill';
  /** 0 이면 서서히 사라진다 */
  opacity?: number;
  children: ReactNode;
}

/**
 * 3D 장면 위에 얹는 글자. WebGL 글꼴 대신 일반 DOM 으로 그려서 한글이 또렷하고,
 * 사이트 글꼴·테마를 그대로 따른다.
 *
 * drei 의 <Html> 은 Canvas 의 이벤트 대상이 정해지기 전에 마운트되면
 * 붙을 곳이 바뀌면서 내용이 비어 버리므로, 연결된 뒤에만 그린다.
 */
export default function SceneLabel({ position, variant = 'tag', opacity = 1, children }: Props) {
  const connected = useThree((s) => s.events.connected);
  if (!connected) return null;

  return (
    <Html
      position={position}
      center
      zIndexRange={[10, 0]}
      className={`viz-3d-label viz-3d-label--${variant}`}
      style={{ opacity }}
    >
      {children}
    </Html>
  );
}
