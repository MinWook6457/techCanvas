import FlowDiagram, { type FlowLink, type FlowNode, type FlowStep } from '../shared/FlowDiagram';

/** 도메인 이름이 IP 주소로 바뀌는 과정. 리졸버가 위에서부터 차례로 물어 내려간다. */

const NODES: FlowNode[] = [
  { id: 'browser', x: 92, y: 180, w: 124, label: '브라우저', sub: '주소를 모름' },
  { id: 'resolver', x: 316, y: 180, w: 152, label: '리졸버', sub: '통신사·공용 DNS' },
  { id: 'root', x: 612, y: 62, w: 168, label: '루트 서버', sub: '맨 끝 단어만 안다' },
  { id: 'tld', x: 612, y: 180, w: 168, label: '.com 서버', sub: '.com 도메인 명부' },
  { id: 'auth', x: 612, y: 298, w: 168, label: '권한 서버', sub: 'example.com 담당' },
];

const LINKS: FlowLink[] = [
  { from: 'browser', to: 'resolver' },
  { from: 'resolver', to: 'root' },
  { from: 'resolver', to: 'tld' },
  { from: 'resolver', to: 'auth' },
];

const PHASES = [
  { id: 'ask', label: '물어보기' },
  { id: 'walk', label: '위에서부터 찾아 내려가기' },
  { id: 'answer', label: '답과 기억' },
];

const STEPS: FlowStep[] = [
  {
    phase: 'ask',
    title: '먼저 자기 기억을 뒤진다',
    body: '브라우저와 운영체제는 최근에 찾은 주소를 잠깐 기억해 둡니다. 거기에 있으면 아무 데도 묻지 않고 끝납니다. 이번에는 처음 가는 곳이라 기억에 없습니다.',
    focus: ['browser'],
  },
  {
    phase: 'ask',
    title: '리졸버에게 통째로 맡긴다',
    body: '기기에는 "모르는 이름은 여기에 물어라"라는 주소가 하나 설정돼 있습니다. 대개 통신사나 공용 DNS의 리졸버입니다. 브라우저는 질문 하나를 던지고 기다립니다. 발품은 리졸버가 팝니다.',
    moves: [{ from: 'browser', to: 'resolver', label: 'shop.example.com ?' }],
  },
  {
    phase: 'walk',
    title: '루트 서버는 방향만 알려 준다',
    body: '루트 서버는 답을 모릅니다. 대신 이름의 맨 끝 단어를 보고 ".com으로 끝나는 이름은 저 서버들이 맡는다"고 알려 줍니다. 루트 서버의 주소는 리졸버에 처음부터 들어 있습니다.',
    moves: [{ from: 'resolver', to: 'root', label: 'shop.example.com ?' }],
    notes: { root: '".com 서버에 물어봐"' },
  },
  {
    phase: 'walk',
    title: '.com 서버도 한 칸 더 내려보낸다',
    body: '.com 서버는 .com으로 끝나는 도메인의 명부를 가지고 있습니다. 여기에도 최종 답은 없고 "example.com은 이 네임서버가 담당한다"는 정보만 있습니다. 도메인을 살 때 등록한 네임서버가 여기에 적힙니다.',
    moves: [{ from: 'resolver', to: 'tld', label: '같은 질문' }],
    notes: { tld: '"담당 서버는 저기"' },
  },
  {
    phase: 'walk',
    title: '담당 서버가 진짜 답을 준다',
    body: '권한 서버는 그 도메인의 주인이 직접 관리하는 기록을 들고 있습니다. 여기서 처음으로 IP 주소가 나옵니다. 답에는 "이 답을 몇 초 동안 믿어도 되는지"를 뜻하는 TTL이 함께 붙어 옵니다.',
    moves: [{ from: 'resolver', to: 'auth', label: '같은 질문' }],
    notes: { auth: '203.0.113.10 · TTL 300' },
  },
  {
    phase: 'answer',
    title: '브라우저가 주소를 받는다',
    body: '리졸버가 모아 온 답을 돌려줍니다. 네 군데를 돌았지만 보통 수십 밀리초 안에 끝납니다. 이제 브라우저는 그 IP 주소로 연결을 시작할 수 있습니다.',
    moves: [{ from: 'resolver', to: 'browser', label: '203.0.113.10' }],
    notes: { browser: '203.0.113.10' },
  },
  {
    phase: 'answer',
    title: '리졸버는 답을 기억해 둔다',
    body: 'TTL이 300이면 리졸버는 5분 동안 같은 질문에 기억으로 답합니다. 그동안에는 권한 서버의 기록을 바꿔도 이 리졸버를 쓰는 사람들은 옛 주소를 받습니다. ".com 서버가 어디인지"도 따로 기억하므로 다음 탐색은 훨씬 짧습니다.',
    focus: ['resolver'],
    notes: { resolver: '5분 동안 기억' },
  },
];

interface Props {
  autoPlay?: boolean;
}

export default function DnsLookup({ autoPlay = true }: Props) {
  return (
    <FlowDiagram
      nodes={NODES}
      links={LINKS}
      phases={PHASES}
      steps={STEPS}
      size={[760, 360]}
      autoPlay={autoPlay}
      ariaLabel="브라우저의 질문을 받은 리졸버가 루트 서버, .com 서버, 권한 서버에 차례로 물어 IP 주소를 알아내고 브라우저에 돌려주는 흐름"
    />
  );
}
