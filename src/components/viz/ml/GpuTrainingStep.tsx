import FlowDiagram, { type FlowLink, type FlowNode, type FlowStep } from '../shared/FlowDiagram';

/** 학습 한 걸음 동안 데이터가 디스크 → CPU → GPU 메모리 → GPU 코어를 오가는 길. */

const NODES: FlowNode[] = [
  { id: 'disk', x: 92, y: 92, w: 124, label: '디스크', sub: '사진 100만 장' },
  { id: 'cpu', x: 312, y: 92, w: 156, label: 'CPU', sub: '코어 16개' },
  { id: 'vram', x: 596, y: 92, w: 196, label: 'GPU 메모리', sub: '모델 가중치' },
  { id: 'cores', x: 596, y: 272, w: 196, label: 'GPU 연산 코어', sub: '수천 개' },
];

const LINKS: FlowLink[] = [
  { from: 'disk', to: 'cpu' },
  { from: 'cpu', to: 'vram' },
  { from: 'vram', to: 'cores' },
];

const PHASES = [
  { id: 'feed', label: '재료 준비 (CPU)' },
  { id: 'compute', label: '계산 (GPU)' },
  { id: 'report', label: '결과 보고' },
];

const STEPS: FlowStep[] = [
  {
    phase: 'feed',
    title: 'CPU가 사진 한 묶음을 읽어 손질한다',
    body: '파일을 읽고, 압축을 풀고, 크기를 맞추고, 숫자 배열로 바꿉니다. 사진마다 사정이 다르고 조건 분기가 많은 일입니다. 이런 일은 똑똑한 코어 몇 개를 가진 CPU가 잘합니다.',
    moves: [{ from: 'disk', to: 'cpu', label: '사진 64장' }],
  },
  {
    phase: 'feed',
    title: '묶음을 GPU 메모리로 복사한다',
    body: 'GPU는 자기 메모리에 있는 것만 계산할 수 있습니다. 그래서 손질한 묶음을 통째로 건네줍니다. 모델의 가중치는 학습을 시작할 때 이미 올라가 있습니다. GPU 메모리는 이제 가중치와 이번 묶음을 함께 들고 있습니다.',
    moves: [{ from: 'cpu', to: 'vram', label: '숫자 배열 한 묶음' }],
    notes: { vram: '가중치 + 묶음' },
  },
  {
    phase: 'compute',
    title: '수천 개의 코어가 같은 계산을 동시에 한다',
    body: '신경망의 한 층은 커다란 행렬 곱셈입니다. 곱셈 하나하나는 단순하고 서로의 결과를 기다릴 필요가 없습니다. 그래서 수천 개의 코어에 나눠 주면 그만큼 빨리 끝납니다. GPU가 하는 일의 전부가 이것입니다.',
    moves: [{ from: 'vram', to: 'cores', label: '행렬 곱셈 수억 번' }],
  },
  {
    phase: 'compute',
    title: '층마다의 중간 결과가 메모리에 쌓인다',
    body: '첫 층의 결과가 둘째 층의 입력이 되고, 이것을 마지막 층까지 반복합니다. 학습할 때는 층마다의 중간 결과를 버리지 못하고 전부 들고 있어야 합니다. 곧 거꾸로 돌아가며 다시 써야 하기 때문입니다.',
    moves: [{ from: 'cores', to: 'vram', label: '층별 중간 결과' }],
    notes: { vram: '가중치 + 묶음 + 중간 결과' },
  },
  {
    phase: 'compute',
    title: '거꾸로 돌아가며 가중치를 고친다',
    body: '예측이 정답과 얼마나 다른지 계산한 뒤, 마지막 층에서 첫 층으로 되돌아가며 각 가중치를 어느 쪽으로 얼마나 고칠지 구합니다. 이것도 행렬 곱셈이라 역시 GPU의 일입니다. 고친 가중치는 메모리의 제자리에 덮어씁니다.',
    moves: [{ from: 'cores', to: 'vram', label: '고친 가중치' }],
    notes: { vram: '새 가중치' },
  },
  {
    phase: 'report',
    title: 'CPU에게 돌아가는 것은 숫자 하나다',
    body: '이번 걸음의 오차 값 하나만 CPU로 돌아옵니다. 가중치는 GPU 메모리에 그대로 남습니다. CPU는 이 값을 기록하고 다음 묶음을 넘겨줍니다. 이 한 바퀴를 수십만 번 되풀이하는 것이 학습입니다.',
    moves: [{ from: 'vram', to: 'cpu', label: '오차 0.42' }],
    notes: { cpu: '다음 묶음 준비', vram: '모델 가중치' },
  },
  {
    phase: 'report',
    title: 'CPU가 늦으면 GPU는 논다',
    body: 'GPU가 계산을 끝냈는데 다음 묶음이 아직 준비되지 않았다면 비싼 GPU가 기다립니다. GPU 사용률이 들쭉날쭉하다면 GPU가 아니라 재료를 대 주는 쪽이 병목입니다. 그래서 CPU 코어 여러 개가 미리 다음 묶음들을 손질해 둡니다.',
    focus: ['disk', 'cpu'],
  },
];

interface Props {
  autoPlay?: boolean;
}

export default function GpuTrainingStep({ autoPlay = true }: Props) {
  return (
    <FlowDiagram
      nodes={NODES}
      links={LINKS}
      phases={PHASES}
      steps={STEPS}
      size={[760, 344]}
      autoPlay={autoPlay}
      ariaLabel="CPU가 디스크에서 읽어 손질한 데이터 묶음을 GPU 메모리로 보내고, GPU 코어가 계산해 가중치를 고친 뒤 오차 값 하나를 CPU로 돌려보내는 학습 한 걸음의 흐름"
    />
  );
}
