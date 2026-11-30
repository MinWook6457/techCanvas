import FlowDiagram, { type FlowLink, type FlowNode, type FlowStep } from '../shared/FlowDiagram';

/** 오토스케일링: 지표를 보고 서버 대수를 늘렸다 줄이는 되먹임 고리. */

const NODES: FlowNode[] = [
  { id: 'user', x: 86, y: 90, w: 112, label: '사용자', sub: '평소 트래픽' },
  { id: 'lb', x: 296, y: 90, w: 148, label: '로드 밸런서', sub: '골고루 나눈다' },
  { id: 'group', x: 592, y: 90, w: 184, label: '서버 그룹', sub: '서버 2대' },
  { id: 'monitor', x: 592, y: 270, w: 184, label: '모니터링', sub: '평균 CPU 40%' },
  { id: 'scaler', x: 250, y: 270, w: 172, label: '오토스케일러', sub: '목표: CPU 60%' },
];

const LINKS: FlowLink[] = [
  { from: 'user', to: 'lb' },
  { from: 'lb', to: 'group' },
  { from: 'group', to: 'monitor' },
  { from: 'monitor', to: 'scaler' },
  { from: 'scaler', to: 'group' },
];

const PHASES = [
  { id: 'normal', label: '평소' },
  { id: 'out', label: '몰릴 때 (늘리기)' },
  { id: 'in', label: '빠질 때 (줄이기)' },
];

const STEPS: FlowStep[] = [
  {
    phase: 'normal',
    title: '서버 두 대로 충분하다',
    body: '로드 밸런서가 요청을 두 대에 나눠 줍니다. 서버들은 자기 상태를 주기적으로 모니터링에 보고합니다. 평균 CPU 사용률은 40%로, 목표로 정한 60%보다 낮습니다.',
    moves: [
      { from: 'user', to: 'lb', label: '요청' },
      { from: 'lb', to: 'group', label: '요청' },
    ],
  },
  {
    phase: 'out',
    title: '요청이 갑자기 늘어난다',
    body: '이벤트가 시작되어 요청이 평소의 두 배를 넘습니다. 서버는 여전히 두 대입니다. 두 대가 감당할 수 있는 양을 넘으면서 응답이 느려지기 시작합니다.',
    moves: [{ from: 'user', to: 'lb', label: '요청 2배 이상' }],
    notes: { user: '트래픽 급증', group: '서버 2대 · 벅참' },
  },
  {
    phase: 'out',
    title: '지표가 뒤늦게 올라온다',
    body: '모니터링은 보통 1분 단위로 값을 모읍니다. 그래서 오토스케일러가 상황을 아는 것은 실제로 몰리기 시작한 뒤 1~2분이 지나서입니다. 잠깐 튄 값에 속지 않으려고 일부러 몇 분의 평균을 봅니다.',
    moves: [{ from: 'group', to: 'monitor', label: 'CPU 90%' }],
    notes: { monitor: '평균 CPU 90%' },
  },
  {
    phase: 'out',
    title: '몇 대가 필요한지 계산한다',
    body: '지금 2대로 90%이고 목표는 60%입니다. 2 × 90 ÷ 60 = 3이므로 3대가 있어야 목표에 맞습니다. 오토스케일러는 "몇 대 더"가 아니라 "총 몇 대여야 하는가"를 계산합니다.',
    moves: [{ from: 'monitor', to: 'scaler', label: '90% › 목표 60%' }],
    notes: { scaler: '필요: 3대' },
  },
  {
    phase: 'out',
    title: '서버를 주문한다',
    body: '미리 만들어 둔 서버 틀(이미지와 설정)로 새 서버를 띄웁니다. 주문은 즉시 들어가지만 서버는 즉시 생기지 않습니다. 가상 머신이 켜지고 애플리케이션이 시작되는 데 몇 분이 걸립니다.',
    moves: [{ from: 'scaler', to: 'group', label: '1대 추가' }],
    notes: { group: '2대 + 1대 부팅 중' },
  },
  {
    phase: 'out',
    title: '준비된 서버만 요청을 받는다',
    body: '새 서버가 상태 확인을 통과하면 로드 밸런서가 그제야 요청을 나눠 주기 시작합니다. 부하가 세 대에 흩어지면서 CPU가 목표 근처로 내려옵니다. 몰리기 시작해서 여기까지 대략 3~5분입니다.',
    moves: [{ from: 'lb', to: 'group', label: '세 대에 분배' }],
    notes: { group: '서버 3대', monitor: '평균 CPU 60%' },
  },
  {
    phase: 'in',
    title: '한가해져도 바로 줄이지 않는다',
    body: '이벤트가 끝나 CPU가 25%까지 떨어집니다. 하지만 줄이는 쪽은 훨씬 조심스럽습니다. 낮은 상태가 10분 넘게 이어지는지 지켜봅니다. 성급하게 줄였다가 다시 늘리는 헛일을 막기 위해서입니다.',
    moves: [{ from: 'group', to: 'monitor', label: 'CPU 25%' }],
    notes: { user: '평소 트래픽', monitor: '평균 CPU 25%' },
  },
  {
    phase: 'in',
    title: '남는 서버를 돌려준다',
    body: '3 × 25 ÷ 60 = 1.25이므로 2대면 충분합니다. 한 대를 로드 밸런서에서 먼저 빼고, 하던 요청을 마치게 한 뒤 끕니다. 끈 순간부터 그 서버의 요금은 나가지 않습니다.',
    moves: [{ from: 'scaler', to: 'group', label: '1대 반납' }],
    notes: { group: '서버 2대', scaler: '필요: 2대', monitor: '평균 CPU 38%' },
  },
];

interface Props {
  autoPlay?: boolean;
}

export default function AutoScaling({ autoPlay = true }: Props) {
  return (
    <FlowDiagram
      nodes={NODES}
      links={LINKS}
      phases={PHASES}
      steps={STEPS}
      size={[760, 344]}
      autoPlay={autoPlay}
      ariaLabel="서버 그룹의 CPU 사용률을 모니터링이 모으고, 오토스케일러가 목표와 비교해 서버 대수를 늘리거나 줄이는 되먹임 흐름"
    />
  );
}
