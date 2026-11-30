import FlowDiagram, { type FlowLink, type FlowNode, type FlowStep } from '../shared/FlowDiagram';

/** LLM API 요청 하나가 처리되는 길: 토큰화 → 대기열·묶음 → GPU → 한 토큰씩 스트리밍. */

const NODES: FlowNode[] = [
  { id: 'client', x: 92, y: 92, w: 124, label: '내 프로그램', sub: '답을 기다린다' },
  { id: 'api', x: 320, y: 92, w: 164, label: 'API 서버', sub: '인증, 한도 확인' },
  { id: 'queue', x: 600, y: 92, w: 172, label: '대기열', sub: '요청을 묶는다' },
  { id: 'gpu', x: 600, y: 276, w: 172, label: 'GPU 위의 모델', sub: '대기 중' },
];

const LINKS: FlowLink[] = [
  { from: 'client', to: 'api' },
  { from: 'api', to: 'queue' },
  { from: 'queue', to: 'gpu' },
  { from: 'gpu', to: 'api' },
];

const PHASES = [
  { id: 'in', label: '들어가는 길' },
  { id: 'first', label: '첫 토큰까지' },
  { id: 'stream', label: '이어지는 토큰' },
];

const STEPS: FlowStep[] = [
  {
    phase: 'in',
    title: '글을 보내면 토큰으로 바뀐다',
    body: 'API 서버는 먼저 키가 유효한지, 사용 한도가 남았는지 확인합니다. 그다음 글을 토큰이라는 조각으로 자릅니다. 모델이 보는 것은 글자가 아니라 이 조각들의 번호입니다. 요금도 글자 수가 아니라 토큰 수로 매깁니다.',
    moves: [{ from: 'client', to: 'api', label: '프롬프트' }],
    notes: { api: '입력 토큰 1,200개' },
  },
  {
    phase: 'in',
    title: '대기열에서 다른 요청과 묶인다',
    body: 'GPU는 요청 여러 개를 한꺼번에 계산할 때 가장 효율적입니다. 그래서 서버는 아주 잠깐 요청을 모았다가 묶음으로 보냅니다. 붐비는 시간에 응답이 늦게 시작되는 것은 이 줄이 길어져서입니다.',
    moves: [{ from: 'api', to: 'queue', label: '토큰 1,200개' }],
  },
  {
    phase: 'first',
    title: '묶음이 GPU에 올라간다',
    body: '여러 사람의 요청이 같은 GPU에서 나란히 계산됩니다. 서로의 내용이 섞이지는 않습니다. 행렬의 다른 줄에 놓여 같은 곱셈을 함께 받을 뿐입니다.',
    moves: [{ from: 'queue', to: 'gpu', label: '요청 8개 묶음' }],
  },
  {
    phase: 'first',
    title: '입력 전체를 한 번에 읽는다',
    body: '모델은 프롬프트의 토큰 1,200개를 한꺼번에 처리합니다. 토큰끼리 병렬로 계산할 수 있어서 빠르지만, 입력이 길수록 이 단계가 길어집니다. 계산한 결과는 GPU 메모리에 보관해 둡니다. 다음 토큰을 만들 때 다시 계산하지 않기 위해서입니다.',
    focus: ['gpu'],
    notes: { gpu: '입력 읽기 완료' },
  },
  {
    phase: 'first',
    title: '첫 토큰이 나온다',
    body: '입력을 다 읽고 나서야 첫 토큰 하나를 고를 수 있습니다. 요청을 보낸 뒤 여기까지 걸린 시간이 "첫 토큰까지의 시간"입니다. 대기열에서 기다린 시간과 입력을 읽은 시간이 합쳐진 값입니다.',
    moves: [{ from: 'gpu', to: 'api', label: '토큰 1개' }],
    notes: { gpu: '토큰 1개 생성' },
  },
  {
    phase: 'stream',
    title: '만들어지는 대로 바로 흘려보낸다',
    body: '서버는 답이 다 완성되기를 기다리지 않습니다. 연결을 열어 둔 채로 토큰이 나올 때마다 조금씩 보냅니다. 채팅 화면에서 글자가 타자 치듯 나타나는 것은 연출이 아니라 실제로 그 순서로 만들어지고 있어서입니다.',
    moves: [{ from: 'api', to: 'client', label: '"안녕"' }],
    notes: { client: '화면에 표시 중' },
  },
  {
    phase: 'stream',
    title: '한 번에 한 토큰씩, 끝날 때까지',
    body: '방금 만든 토큰을 입력 끝에 붙이고 다음 토큰을 고릅니다. 앞부분은 보관해 둔 계산을 재사용하므로 토큰 하나는 금방 나옵니다. 하지만 출력은 병렬로 만들 수 없습니다. 앞 토큰이 정해져야 다음 토큰을 고를 수 있기 때문입니다.',
    moves: [{ from: 'gpu', to: 'api', label: '토큰, 토큰, 토큰…' }],
    notes: { gpu: '토큰 350개 생성' },
  },
  {
    phase: 'stream',
    title: '끝 신호와 함께 사용량이 온다',
    body: '모델이 "여기서 끝"을 뜻하는 토큰을 고르거나 미리 정한 최대 길이에 닿으면 멈춥니다. 마지막에 입력과 출력 토큰 수가 함께 돌아옵니다. GPU 메모리에 보관했던 계산도 이때 비워져 다음 요청의 자리가 됩니다.',
    moves: [{ from: 'api', to: 'client', label: '끝 · 입력 1,200 / 출력 350' }],
    notes: { client: '답 완성', gpu: '대기 중' },
  },
];

interface Props {
  autoPlay?: boolean;
}

export default function InferenceServing({ autoPlay = true }: Props) {
  return (
    <FlowDiagram
      nodes={NODES}
      links={LINKS}
      phases={PHASES}
      steps={STEPS}
      size={[760, 348]}
      autoPlay={autoPlay}
      ariaLabel="프롬프트가 API 서버에서 토큰으로 바뀌어 대기열을 거쳐 GPU의 모델에 올라가고, 모델이 만든 토큰이 하나씩 API 서버를 통해 프로그램으로 흘러 돌아오는 흐름"
    />
  );
}
