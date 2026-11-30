import FlowDiagram, { type FlowLink, type FlowNode, type FlowStep } from '../shared/FlowDiagram';

/**
 * TLS 1.3 핸드셰이크. 인사 한 번 오가는 사이에 열쇠가 만들어지고,
 * 그 뒤에 서버가 진짜인지 확인한 다음 암호화된 HTTP 가 오간다.
 * 그림은 공용 FlowDiagram 이 그리고 여기에는 내용만 있다.
 */

const NODES: FlowNode[] = [
  { id: 'browser', x: 130, y: 96, w: 156, label: '브라우저', sub: '열쇠 없음' },
  { id: 'server', x: 620, y: 96, w: 168, label: '서버', sub: 'shop.example.com' },
  { id: 'roots', x: 130, y: 268, w: 196, label: '신뢰하는 기관 목록', sub: '브라우저·OS에 내장' },
];

const LINKS: FlowLink[] = [
  { from: 'browser', to: 'server' },
  { from: 'browser', to: 'roots' },
];

const PHASES = [
  { id: 'hello', label: '인사와 열쇠 만들기' },
  { id: 'auth', label: '서버 확인' },
  { id: 'data', label: '암호화된 통신' },
];

const STEPS: FlowStep[] = [
  {
    phase: 'hello',
    title: '브라우저가 먼저 인사한다 (ClientHello)',
    body: '쓸 수 있는 암호 방식 목록과 함께, 방금 만든 일회용 공개 값을 보냅니다. 접속하려는 도메인 이름도 여기에 들어 있습니다. 이 메시지는 아직 암호화되지 않습니다.',
    moves: [{ from: 'browser', to: 'server', label: '암호 목록 + 공개 값 A' }],
  },
  {
    phase: 'hello',
    title: '서버가 답하면 열쇠가 생긴다 (ServerHello)',
    body: '서버가 암호 방식 하나를 고르고 자기 일회용 공개 값을 돌려줍니다. 양쪽은 상대의 공개 값과 자기만 아는 비밀 값을 섞어 같은 열쇠를 계산해 냅니다. 열쇠 자체는 한 번도 선을 타지 않았습니다.',
    moves: [{ from: 'server', to: 'browser', label: '고른 방식 + 공개 값 B' }],
    notes: { browser: '같은 열쇠 계산됨', server: '같은 열쇠 계산됨' },
  },
  {
    phase: 'auth',
    title: '서버가 신분증을 내민다',
    body: '여기부터는 이미 암호문입니다. 서버는 인증서와 함께, 지금까지 주고받은 내용 전체에 자기 개인 키로 서명한 값을 보냅니다. 인증서에는 도메인 이름, 서버의 공개 키, 발급 기관의 서명이 들어 있습니다.',
    moves: [{ from: 'server', to: 'browser', label: '인증서 + 서명' }],
  },
  {
    phase: 'auth',
    title: '인증서를 누가 보증했는지 따라 올라간다',
    body: '브라우저는 인증서의 발급 기관 서명을 확인하고, 그 기관의 인증서를 또 확인하며 올라갑니다. 끝에 있는 최상위 기관이 내장 목록에 있어야 합니다. 도메인 이름이 맞는지, 유효 기간이 지나지 않았는지도 봅니다.',
    moves: [{ from: 'browser', to: 'roots', label: '발급 기관 확인' }],
    notes: { roots: '목록에 있는 기관' },
  },
  {
    phase: 'auth',
    title: '인증서의 주인이 맞는지 확인한다',
    body: '인증서는 공개된 문서라서 누구나 복사해 내밀 수 있습니다. 그래서 브라우저는 아까 받은 서명을 인증서 속 공개 키로 풀어 봅니다. 풀린다면 상대가 그 인증서의 개인 키를 실제로 가지고 있다는 뜻입니다.',
    focus: ['browser'],
    notes: { browser: '서버 확인 완료' },
  },
  {
    phase: 'auth',
    title: '브라우저가 마무리 신호를 보낸다 (Finished)',
    body: '지금까지의 대화를 요약한 값을 열쇠로 암호화해 보냅니다. 중간에 누가 메시지를 한 글자라도 바꿨다면 이 값이 서로 맞지 않아 연결이 끊깁니다.',
    moves: [{ from: 'browser', to: 'server', label: 'Finished' }],
  },
  {
    phase: 'data',
    title: '이제야 HTTP 요청이 나간다',
    body: '주소의 경로, 헤더, 쿠키, 본문이 전부 암호문으로 나갑니다. 같은 와이파이에 있는 사람이 보는 것은 "이 기기가 저 서버와 어느 정도 크기의 데이터를 주고받는다"까지입니다.',
    moves: [{ from: 'browser', to: 'server', label: 'GET /orders (암호문)' }],
  },
  {
    phase: 'data',
    title: '응답도 같은 열쇠로 돌아온다',
    body: '암호문에는 변조 확인용 꼬리표가 붙어 있어서 내용을 몰래 고치면 받는 쪽이 바로 알아챕니다. 연결이 끝나면 일회용 비밀 값은 버립니다. 나중에 서버의 개인 키가 유출돼도 오늘의 대화는 풀 수 없습니다.',
    moves: [{ from: 'server', to: 'browser', label: '200 OK (암호문)' }],
  },
];

interface Props {
  autoPlay?: boolean;
}

export default function TlsHandshake({ autoPlay = true }: Props) {
  return (
    <FlowDiagram
      nodes={NODES}
      links={LINKS}
      phases={PHASES}
      steps={STEPS}
      size={[760, 340]}
      autoPlay={autoPlay}
      ariaLabel="브라우저와 서버가 인사를 주고받아 같은 열쇠를 만들고, 브라우저가 서버의 인증서를 내장된 기관 목록으로 확인한 뒤 암호화된 요청과 응답을 주고받는 흐름"
    />
  );
}
