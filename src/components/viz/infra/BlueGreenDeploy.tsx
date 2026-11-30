import FlowDiagram, { type FlowLink, type FlowNode, type FlowStep } from '../shared/FlowDiagram';

/** 블루-그린 배포: 새 버전을 옆에 통째로 띄워 두고 로드 밸런서의 방향만 바꾼다. */

const NODES: FlowNode[] = [
  { id: 'user', x: 86, y: 96, w: 112, label: '사용자', sub: '요청을 보낸다' },
  { id: 'lb', x: 310, y: 96, w: 156, label: '로드 밸런서', sub: '블루로 보내는 중' },
  { id: 'blue', x: 610, y: 96, w: 176, label: '블루 (v1)', sub: '서비스 중' },
  { id: 'green', x: 610, y: 262, w: 176, label: '그린 (v2)', sub: '아직 없음' },
  { id: 'deploy', x: 198, y: 262, w: 156, label: '배포 도구', sub: '파이프라인' },
];

const LINKS: FlowLink[] = [
  { from: 'user', to: 'lb' },
  { from: 'lb', to: 'blue' },
  { from: 'lb', to: 'green' },
  { from: 'deploy', to: 'green' },
  { from: 'deploy', to: 'lb' },
];

const PHASES = [
  { id: 'before', label: '배포 전' },
  { id: 'prepare', label: '옆에 띄우기' },
  { id: 'switch', label: '방향 바꾸기' },
];

const STEPS: FlowStep[] = [
  {
    phase: 'before',
    title: '지금은 전부 v1이 받는다',
    body: '사용자는 서버에 직접 닿지 않습니다. 앞에 선 로드 밸런서가 요청을 받아 뒤의 서버들에 나눠 줍니다. 무중단 배포의 재료는 이 한 겹입니다. 어느 서버로 보낼지를 사용자 모르게 바꿀 수 있습니다.',
    moves: [
      { from: 'user', to: 'lb', label: '요청' },
      { from: 'lb', to: 'blue', label: '요청' },
    ],
  },
  {
    phase: 'prepare',
    title: '새 버전을 옆에 통째로 띄운다',
    body: 'v1은 건드리지 않고, 같은 크기의 서버 묶음을 하나 더 만들어 v2를 올립니다. 이 순간 서버가 두 배로 필요합니다. 아직 사용자의 요청은 한 건도 v2로 가지 않습니다.',
    moves: [{ from: 'deploy', to: 'green', label: 'v2 설치' }],
    notes: { green: '시작하는 중' },
  },
  {
    phase: 'prepare',
    title: '사용자 없이 먼저 확인한다',
    body: '로드 밸런서가 v2의 상태 확인 주소를 주기적으로 찔러 봅니다. 정상 응답이 연달아 돌아와야 "받을 준비가 됐다"고 봅니다. 사람이 내부 주소로 들어가 직접 눌러 볼 수도 있습니다.',
    moves: [{ from: 'lb', to: 'green', label: '상태 확인' }],
    notes: { green: '준비 완료 · 대기' },
  },
  {
    phase: 'switch',
    title: '방향을 한 번에 바꾼다',
    body: '배포 도구가 로드 밸런서의 설정 한 줄을 바꿉니다. 서버를 끄고 켜는 일이 아니라 화살표의 방향을 돌리는 일이라서 순식간에 끝납니다.',
    moves: [{ from: 'deploy', to: 'lb', label: '그린으로 전환' }],
    notes: { lb: '그린으로 보내는 중' },
  },
  {
    phase: 'switch',
    title: '새 요청은 v2로 간다',
    body: '전환 이후에 들어온 요청은 모두 v2가 받습니다. 전환 순간에 v1이 처리하고 있던 요청은 끊지 않고 끝까지 마치게 둡니다. 이것을 연결 비우기(드레이닝)라고 합니다.',
    moves: [
      { from: 'user', to: 'lb', label: '요청' },
      { from: 'lb', to: 'green', label: '요청' },
    ],
    notes: { green: '서비스 중', blue: '하던 요청만 마무리' },
  },
  {
    phase: 'switch',
    title: 'v1은 잠시 그대로 둔다',
    body: 'v2에서 오류가 늘어나면 방향을 다시 블루로 돌리면 됩니다. 다시 빌드하거나 설치할 것이 없으므로 되돌리는 데 몇 초면 충분합니다. 블루-그린이 비싼 값을 치르고 얻는 것이 이 보험입니다.',
    focus: ['lb', 'blue'],
    notes: { blue: '대기 (되돌리기용)' },
  },
  {
    phase: 'switch',
    title: '안정되면 v1을 정리한다',
    body: '한동안 지켜본 뒤 이상이 없으면 블루를 내립니다. 다음 배포 때는 역할이 바뀝니다. 지금의 그린이 "현재 버전"이 되고, 새 버전은 다시 블루 자리에 올라옵니다.',
    focus: ['blue'],
    notes: { blue: '정리됨' },
  },
];

interface Props {
  autoPlay?: boolean;
}

export default function BlueGreenDeploy({ autoPlay = true }: Props) {
  return (
    <FlowDiagram
      nodes={NODES}
      links={LINKS}
      phases={PHASES}
      steps={STEPS}
      size={[760, 336]}
      autoPlay={autoPlay}
      ariaLabel="로드 밸런서가 v1 서버 묶음으로 보내던 요청을, 옆에 새로 띄워 상태를 확인한 v2 서버 묶음으로 한 번에 돌리는 블루-그린 배포의 흐름"
    />
  );
}
