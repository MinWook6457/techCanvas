import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';

interface Props {
  /** 넓은 화면 기준의 카메라 위치 */
  base: [number, number, number];
  /** 이 가로세로비보다 좁아지면 카메라를 뒤로 물린다 */
  minAspect?: number;
}

/** 좁은 화면(휴대폰)에서도 장면 전체가 들어오도록 카메라 거리를 조절한다. */
export default function FitCamera({ base, minAspect = 1.5 }: Props) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    const aspect = size.width / size.height;
    const pull = aspect < minAspect ? minAspect / aspect : 1;
    camera.position.set(base[0], base[1], base[2]).multiplyScalar(Math.min(pull, 2));
    camera.updateProjectionMatrix();
    invalidate();
    // base 는 매 렌더마다 새 배열이므로 의존성에서 뺀다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.width, size.height, minAspect]);

  return null;
}
