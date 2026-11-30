import FlowDiagram, { type FlowLink, type FlowNode, type FlowStep } from '../shared/FlowDiagram';

/** CDN 엣지 서버가 원본 대신 답하는 과정: 처음(MISS), 그다음(HIT), 유효 기간이 지난 뒤(재검증). */

const NODES: FlowNode[] = [
  { id: 'user1', x: 100, y: 84, w: 140, label: '첫 번째 사용자', sub: '서울' },
  { id: 'user2', x: 100, y: 260, w: 140, label: '두 번째 사용자', sub: '서울' },
  { id: 'edge', x: 364, y: 172, w: 164, label: '엣지 서버', sub: '서울 · 비어 있음' },
  { id: 'origin', x: 644, y: 172, w: 148, label: '원본 서버', sub: '미국' },
];

const LINKS: FlowLink[] = [
  { from: 'user1', to: 'edge' },
  { from: 'user2', to: 'edge' },
  { from: 'edge', to: 'origin' },
];

const PHASES = [
  { id: 'miss', label: '처음 요청' },
  { id: 'hit', label: '두 번째부터' },
  { id: 'stale', label: '유효 기간이 지나면' },
];

const STEPS: FlowStep[] = [
  {
    phase: 'miss',
    title: '요청이 가까운 엣지로 간다',
    body: '사이트의 도메인은 원본 서버가 아니라 CDN을 가리키고 있습니다. CDN은 요청한 사람과 가장 가까운 엣지 서버로 안내합니다. 서울에서 요청하면 서울의 엣지가 받습니다.',
    moves: [{ from: 'user1', to: 'edge', label: 'GET /logo.png' }],
  },
  {
    phase: 'miss',
    title: '엣지에 없으면 원본에 가서 받아 온다',
    body: '처음 받는 요청이라 엣지에는 이 파일이 없습니다. 엣지가 사용자 대신 바다 건너 원본 서버에 요청합니다. 이 한 번은 CDN이 없을 때보다 오히려 조금 더 걸립니다.',
    moves: [{ from: 'edge', to: 'origin', label: 'GET /logo.png' }],
  },
  {
    phase: 'miss',
    title: '원본이 "얼마나 보관해도 되는지" 알려 준다',
    body: '원본은 파일과 함께 Cache-Control 헤더를 보냅니다. max-age=3600은 한 시간 동안은 다시 묻지 말고 그대로 써도 된다는 뜻입니다. 엣지는 파일을 저장하고 시계를 켭니다.',
    moves: [{ from: 'origin', to: 'edge', label: '파일 + max-age=3600' }],
    notes: { edge: 'logo.png 보관 중 (1시간)' },
  },
  {
    phase: 'miss',
    title: '첫 사용자는 원본 속도 그대로 받는다',
    body: '응답 헤더에는 엣지가 원본에 다녀왔다는 표시(MISS)가 붙습니다. 첫 번째 사용자는 CDN의 덕을 보지 못했습니다. 덕을 보는 것은 다음 사람부터입니다.',
    moves: [{ from: 'edge', to: 'user1', label: '200 · MISS' }],
  },
  {
    phase: 'hit',
    title: '다음 사람은 엣지가 바로 답한다',
    body: '같은 파일을 다른 사용자가 요청합니다. 엣지는 가지고 있는 사본을 그대로 돌려줍니다(HIT). 요청은 바다를 건너지 않았고 원본 서버는 이 요청이 있었는지조차 모릅니다.',
    moves: [{ from: 'user2', to: 'edge', label: 'GET /logo.png' }],
  },
  {
    phase: 'hit',
    title: '빨라지고, 원본은 한가해진다',
    body: '사용자는 수백 밀리초 대신 수십 밀리초 만에 받습니다. 동시에 원본으로 가는 요청이 줄어듭니다. 인기 있는 파일일수록 엣지가 대신 답하는 비율이 높아집니다.',
    moves: [{ from: 'edge', to: 'user2', label: '200 · HIT' }],
  },
  {
    phase: 'stale',
    title: '한 시간이 지나면 원본에 확인한다',
    body: '유효 기간이 끝난 사본은 그대로 내보내지 않습니다. 하지만 파일을 통째로 다시 받지도 않습니다. 가지고 있는 사본의 식별표(ETag)를 보여 주며 "이거 아직 그대로인가"만 묻습니다.',
    moves: [{ from: 'edge', to: 'origin', label: 'If-None-Match: "v1"' }],
    notes: { edge: 'logo.png · 기간 만료' },
  },
  {
    phase: 'stale',
    title: '안 바뀌었으면 본문 없이 끝난다',
    body: '원본은 304 Not Modified라는 짧은 답만 보냅니다. 파일 내용은 오가지 않습니다. 엣지는 시계를 다시 한 시간으로 돌리고 같은 사본을 계속 씁니다.',
    moves: [{ from: 'origin', to: 'edge', label: '304 Not Modified' }],
    notes: { edge: 'logo.png 보관 중 (1시간)' },
  },
];

interface Props {
  autoPlay?: boolean;
}

export default function CdnCache({ autoPlay = true }: Props) {
  return (
    <FlowDiagram
      nodes={NODES}
      links={LINKS}
      phases={PHASES}
      steps={STEPS}
      size={[760, 340]}
      autoPlay={autoPlay}
      ariaLabel="첫 사용자의 요청은 엣지 서버가 원본에서 받아 와 전달하고, 두 번째 사용자의 요청은 엣지가 보관한 사본으로 바로 답하며, 기간이 지나면 원본에 변경 여부만 확인하는 흐름"
    />
  );
}
