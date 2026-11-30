import FlowDiagram, { type FlowLink, type FlowNode, type FlowStep } from '../shared/FlowDiagram';

/**
 * 캐시 어사이드(cache-aside): 읽기(miss·hit), 쓰기, 그리고 인기 키가 만료될 때의 쇄도(stampede)와
 * 그것을 한 번의 조회로 줄이는 잠금(single-flight)까지.
 * "요청 100개"는 초당 200개가 들어오고 쿼리 하나가 0.5초 걸린다고 가정한 값이다 (200 × 0.5 = 100).
 */

const NODES: FlowNode[] = [
  { id: 'client', x: 84, y: 180, w: 120, label: '사용자 요청' },
  { id: 'app', x: 290, y: 180, w: 140, label: '애플리케이션' },
  { id: 'cache', x: 640, y: 84, w: 160, label: '캐시 (Redis)', sub: '비어 있음' },
  { id: 'db', x: 640, y: 276, w: 160, label: '데이터베이스', sub: '원본 데이터' },
];

const LINKS: FlowLink[] = [
  { from: 'client', to: 'app' },
  { from: 'app', to: 'cache' },
  { from: 'app', to: 'db' },
];

const PHASES = [
  { id: 'miss', label: '읽기: 없을 때' },
  { id: 'hit', label: '읽기: 있을 때' },
  { id: 'write', label: '쓰기' },
  { id: 'stampede', label: '만료와 쇄도' },
  { id: 'lock', label: '하나만 보내기' },
];

const STEPS: FlowStep[] = [
  {
    phase: 'miss',
    title: '캐시에 먼저 묻는다',
    body: '42번 상품을 보여 달라는 요청이 들어옵니다. 애플리케이션은 데이터베이스로 가기 전에 캐시에 product:42라는 키가 있는지부터 봅니다. 캐시는 애플리케이션 옆에 따로 놓여 있고, 데이터베이스와 직접 이야기하지 않습니다.',
    moves: [
      { from: 'client', to: 'app', label: '조회' },
      { from: 'app', to: 'cache', label: 'GET' },
    ],
  },
  {
    phase: 'miss',
    title: '없다 (miss)',
    body: '처음 조회하는 상품이라 캐시에는 아무것도 없습니다. 캐시가 "없음"이라고 답하는 이 경우를 캐시 미스라고 부릅니다.',
    moves: [{ from: 'cache', to: 'app', label: '없음' }],
  },
  {
    phase: 'miss',
    title: '데이터베이스에서 읽어 온다',
    body: '애플리케이션이 직접 데이터베이스에 쿼리를 보냅니다. 캐시가 대신 가 주지 않습니다. 가져오는 일도, 채워 넣는 일도 애플리케이션의 몫이라는 점이 이 방식의 이름(aside, 옆에 두기)에 담겨 있습니다.',
    moves: [{ from: 'app', to: 'db', label: 'SELECT' }],
  },
  {
    phase: 'miss',
    title: '원본이 돌아온다',
    body: '데이터베이스가 행을 돌려줍니다. 이 요청은 캐시 확인과 쿼리를 둘 다 했으므로 캐시가 없을 때보다 조금 더 걸렸습니다.',
    moves: [{ from: 'db', to: 'app', label: '행 1개' }],
  },
  {
    phase: 'miss',
    title: '유효 기간을 붙여 캐시에 넣고 응답한다',
    body: '읽어 온 값을 캐시에 넣으면서 유효 기간(TTL)을 60초로 정합니다. 60초가 지나면 캐시가 이 키를 스스로 지웁니다. 덕을 보는 것은 다음 요청부터입니다.',
    moves: [
      { from: 'app', to: 'cache', label: 'SET TTL=60' },
      { from: 'app', to: 'client', label: '응답' },
    ],
    notes: { cache: 'product:42 · 60초 남음' },
  },
  {
    phase: 'hit',
    title: '다음 요청도 캐시에 먼저 묻는다',
    body: '같은 상품을 다른 사용자가 조회합니다. 순서는 똑같습니다. 캐시부터 봅니다.',
    moves: [
      { from: 'client', to: 'app', label: '조회' },
      { from: 'app', to: 'cache', label: 'GET' },
    ],
  },
  {
    phase: 'hit',
    title: '있다 (hit). 데이터베이스는 모른다',
    body: '캐시가 값을 바로 돌려줍니다. 데이터베이스로 가는 길은 쓰이지 않았습니다. 유효 기간이 남아 있는 동안 이 상품의 조회는 몇 번이 오든 데이터베이스에 닿지 않습니다.',
    moves: [
      { from: 'cache', to: 'app', label: '값' },
      { from: 'app', to: 'client', label: '응답' },
    ],
  },
  {
    phase: 'write',
    title: '쓰기는 데이터베이스에 먼저 한다',
    body: '가격을 고치는 요청입니다. 원본은 데이터베이스이므로 데이터베이스부터 고칩니다. 이 순간 캐시에는 옛 가격이 그대로 남아 있습니다.',
    moves: [
      { from: 'client', to: 'app', label: '수정' },
      { from: 'app', to: 'db', label: 'UPDATE' },
    ],
    notes: { cache: 'product:42 · 옛 가격', db: '새 가격' },
  },
  {
    phase: 'write',
    title: '캐시는 고치지 않고 지운다',
    body: '새 값을 캐시에 써넣는 대신 키를 지웁니다. 다음 읽기가 미스를 내고 데이터베이스에서 새 값을 가져와 채웁니다. 지우기가 실패하거나 지우기 전에 읽은 요청이 있으면 옛 값이 나갈 수 있습니다. 그 오차의 최대 길이를 정해 주는 안전망이 TTL입니다.',
    moves: [{ from: 'app', to: 'cache', label: 'DEL' }],
    notes: { cache: '비어 있음', db: '원본 데이터' },
  },
  {
    phase: 'stampede',
    title: '인기 상품의 유효 기간이 끝난다',
    body: '이번에는 조회가 몰리는 상품입니다. 1초에 200번 조회된다고 가정합니다. 캐시에 있는 동안에는 데이터베이스가 한가했습니다. 그런데 60초가 지나 키가 사라졌습니다.',
    focus: ['cache'],
    notes: { client: '초당 200개 가정', cache: 'product:42 · 만료됨' },
  },
  {
    phase: 'stampede',
    title: '쿼리가 끝나기 전에 요청이 계속 온다',
    body: '첫 요청이 미스를 내고 데이터베이스로 갑니다. 이 쿼리가 0.5초 걸린다면 캐시가 다시 채워지기까지 0.5초가 빕니다. 그 사이에 들어오는 요청은 200 × 0.5 = 100개입니다.',
    moves: [
      { from: 'client', to: 'app', label: '100개' },
      { from: 'app', to: 'cache', label: 'GET ×100' },
    ],
  },
  {
    phase: 'stampede',
    title: '100개가 전부 미스를 낸다',
    body: '캐시는 아직 비어 있으므로 100개 모두 "없음"을 받습니다. 요청들은 서로의 존재를 모릅니다. 저마다 자기가 데이터베이스에서 읽어 와야 한다고 판단합니다.',
    moves: [{ from: 'cache', to: 'app', label: '없음 ×100' }],
  },
  {
    phase: 'stampede',
    title: '같은 쿼리 100개가 한꺼번에 쏟아진다',
    body: '방금까지 이 상품의 쿼리를 60초에 한 번 받던 데이터베이스가 똑같은 쿼리 100개를 동시에 받습니다. 쿼리가 무거울수록 더 느려지고, 느려질수록 빈 시간이 길어져 더 많은 요청이 몰립니다. 이것이 캐시 쇄도(cache stampede)입니다.',
    moves: [{ from: 'app', to: 'db', label: '쿼리 ×100' }],
    notes: { db: '같은 쿼리 100개' },
  },
  {
    phase: 'stampede',
    title: '100번 읽어서 같은 값을 100번 쓴다',
    body: '결과는 모두 같습니다. 한 번이면 됐을 일을 100번 했습니다. 커넥션 풀이 100개보다 작다면 그동안 다른 기능의 쿼리까지 커넥션을 얻지 못하고 기다립니다.',
    moves: [
      { from: 'db', to: 'app', label: '행 ×100' },
      { from: 'app', to: 'cache', label: 'SET ×100' },
    ],
    notes: { cache: 'product:42 · 60초 남음', db: '원본 데이터' },
  },
  {
    phase: 'lock',
    title: '같은 상황을 다시 맞는다',
    body: '이번에는 애플리케이션에 규칙을 하나 넣었습니다. 같은 키를 채우러 가는 것은 한 번에 하나만 허락합니다. 유효 기간이 끝나고 요청 100개가 들어오는 것까지는 같습니다.',
    moves: [
      { from: 'client', to: 'app', label: '100개' },
      { from: 'app', to: 'cache', label: 'GET ×100' },
    ],
    notes: { cache: 'product:42 · 만료됨' },
  },
  {
    phase: 'lock',
    title: '미스는 똑같이 100번 난다',
    body: '캐시가 비어 있다는 사실은 달라지지 않습니다. 달라지는 것은 그다음입니다. 미스를 낸 요청은 이 키의 잠금을 잡으려 하고, 잡은 하나만 앞으로 갑니다. 나머지 99개는 그 자리에서 기다립니다.',
    moves: [{ from: 'cache', to: 'app', label: '없음 ×100' }],
    notes: { app: '1개 통과 · 99개 대기' },
  },
  {
    phase: 'lock',
    title: '데이터베이스에는 하나만 간다',
    body: '데이터베이스가 받는 쿼리는 1개입니다. 쇄도 때의 100분의 1입니다.',
    moves: [{ from: 'app', to: 'db', label: '쿼리 ×1' }],
    notes: { db: '쿼리 1개' },
  },
  {
    phase: 'lock',
    title: '하나가 채워 넣는다',
    body: '잠금을 잡은 요청이 값을 읽어 와 캐시에 넣고 잠금을 풉니다.',
    moves: [
      { from: 'db', to: 'app', label: '행 1개' },
      { from: 'app', to: 'cache', label: 'SET ×1' },
    ],
    notes: { cache: 'product:42 · 60초 남음', db: '원본 데이터' },
  },
  {
    phase: 'lock',
    title: '기다리던 99개는 그 결과를 쓴다',
    body: '기다리던 요청들은 데이터베이스에 가지 않고 방금 채워진 값을 받아 응답합니다. 100개 모두 답을 받았고 쿼리는 1개였습니다. 대신 99개는 0.5초를 기다렸습니다. 쇄도를 막는 값은 대기 시간입니다.',
    moves: [{ from: 'app', to: 'client', label: '응답 ×100' }],
    notes: { app: '99개는 같은 결과 사용' },
  },
];

interface Props {
  autoPlay?: boolean;
}

export default function CacheAside({ autoPlay = true }: Props) {
  return (
    <FlowDiagram
      nodes={NODES}
      links={LINKS}
      phases={PHASES}
      steps={STEPS}
      size={[760, 360]}
      autoPlay={autoPlay}
      ariaLabel="애플리케이션이 캐시를 먼저 확인하고 없으면 데이터베이스에서 읽어 캐시에 채우는 흐름, 쓰기 때 캐시를 지우는 흐름, 인기 키가 만료되어 같은 쿼리 100개가 몰리는 쇄도와 잠금으로 쿼리를 1개로 줄이는 흐름"
    />
  );
}
