import { useRef, type CSSProperties } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import './RequestJourney.css';

type NodeId = 'client' | 'dns' | 'server';
type PhaseId = 'url' | 'dns' | 'tcp' | 'tls' | 'http' | 'render';

const PHASES: { id: PhaseId; label: string }[] = [
  { id: 'url', label: '주소 해석' },
  { id: 'dns', label: 'DNS' },
  { id: 'tcp', label: 'TCP' },
  { id: 'tls', label: 'TLS' },
  { id: 'http', label: 'HTTP' },
  { id: 'render', label: '렌더링' },
];

interface Step {
  phase: PhaseId;
  title: string;
  body: string;
  from?: NodeId;
  to?: NodeId;
  /** 오가는 메시지에 적힌 내용 */
  packet?: string;
}

const STEPS: Step[] = [
  {
    phase: 'url',
    title: '주소를 뜯어본다',
    body: '브라우저는 입력된 주소를 세 조각으로 나눕니다. 어떤 규칙으로 대화할지(https), 누구에게 갈지(example.com), 무엇을 달라고 할지(/). 아직 네트워크로 나간 것은 아무것도 없습니다.',
  },
  {
    phase: 'dns',
    title: '이름만으로는 찾아갈 수 없다',
    body: '네트워크는 example.com 같은 이름이 아니라 숫자로 된 IP 주소로 움직입니다. 그래서 브라우저는 먼저 DNS 서버에 "example.com의 주소가 뭐야?" 하고 묻습니다.',
    from: 'client',
    to: 'dns',
    packet: 'example.com ?',
  },
  {
    phase: 'dns',
    title: 'IP 주소를 받는다',
    body: 'DNS 서버가 93.184.216.34 라는 주소를 돌려줍니다. 전화번호부에서 이름으로 번호를 찾은 셈입니다. 브라우저는 이 답을 한동안 기억해 두어 같은 질문을 반복하지 않습니다.',
    from: 'dns',
    to: 'client',
    packet: '93.184.216.34',
  },
  {
    phase: 'tcp',
    title: 'SYN — "연결해도 될까요?"',
    body: '주소를 알았으니 서버에 연결을 겁니다. TCP는 데이터를 보내기 전에 서로 준비됐는지 세 번에 걸쳐 확인합니다. 그 첫 번째가 브라우저가 보내는 SYN입니다.',
    from: 'client',
    to: 'server',
    packet: 'SYN',
  },
  {
    phase: 'tcp',
    title: 'SYN-ACK — "네, 저도 준비됐어요"',
    body: '서버는 요청을 잘 받았다는 확인(ACK)과 자신도 연결하겠다는 신호(SYN)를 한 번에 묶어 돌려보냅니다.',
    from: 'server',
    to: 'client',
    packet: 'SYN-ACK',
  },
  {
    phase: 'tcp',
    title: 'ACK — 연결이 열린다',
    body: '브라우저가 마지막 확인을 보내면 연결이 수립됩니다. 이제 양쪽 모두 내 말이 상대에게 닿고, 상대의 말도 나에게 닿는다는 것을 압니다.',
    from: 'client',
    to: 'server',
    packet: 'ACK',
  },
  {
    phase: 'tls',
    title: 'ClientHello — 암호화 협상',
    body: 'https의 s가 일하는 구간입니다. 브라우저는 자신이 쓸 수 있는 암호화 방식 목록과 키를 만드는 데 쓸 값을 서버에 보냅니다.',
    from: 'client',
    to: 'server',
    packet: 'ClientHello',
  },
  {
    phase: 'tls',
    title: '인증서로 신원을 확인한다',
    body: '서버는 암호화 방식을 고르고 인증서를 보냅니다. 브라우저는 이 인증서가 진짜 example.com의 것인지 검증하고, 양쪽은 같은 비밀 키를 만들어 냅니다. 이후 오가는 내용은 중간에서 엿볼 수 없습니다.',
    from: 'server',
    to: 'client',
    packet: 'ServerHello + 인증서',
  },
  {
    phase: 'http',
    title: '드디어 진짜 요청',
    body: '암호화된 통로로 HTTP 요청을 보냅니다. "GET / — 첫 페이지를 주세요." 지금까지의 모든 단계는 이 한 줄을 안전하게 보내기 위한 준비였습니다.',
    from: 'client',
    to: 'server',
    packet: 'GET /',
  },
  {
    phase: 'http',
    title: '응답이 돌아온다',
    body: '서버가 상태 코드 200 OK와 함께 HTML 문서를 돌려줍니다. 200은 요청한 것을 찾았고 문제없이 보낸다는 뜻입니다.',
    from: 'server',
    to: 'client',
    packet: '200 OK + HTML',
  },
  {
    phase: 'render',
    title: '화면에 그린다',
    body: '브라우저가 HTML을 읽어 화면을 그립니다. 문서 안에 CSS, 이미지, 스크립트가 있으면 그것들도 같은 방식으로 다시 요청합니다. 이 모든 일이 보통 1초 안에 끝납니다.',
  },
];

/** 각 단계가 끝난 뒤 그림에 남는 상태 */
const DNS_RESOLVED = 2;
const TCP_OPEN = 5;
const TLS_OPEN = 7;
const RENDERED = STEPS.length - 1;

const NODES: Record<NodeId, { cx: number; cy: number; w: number; h: number; label: string; sub: string }> = {
  client: { cx: 120, cy: 250, w: 132, h: 96, label: '브라우저', sub: '내 컴퓨터' },
  dns: { cx: 360, cy: 74, w: 132, h: 84, label: 'DNS 서버', sub: '이름 → 주소' },
  server: { cx: 600, cy: 250, w: 132, h: 96, label: '웹 서버', sub: 'example.com' },
};

type Point = [number, number];
interface Link {
  a: Point;
  b: Point;
  /** 메시지 꼬리표를 선의 어느 쪽에 띄울지 */
  side: 1 | -1;
}

const LINKS: Record<'client-dns' | 'client-server', Link> = {
  'client-dns': { a: [164, 202], b: [312, 116], side: 1 },
  'client-server': { a: [186, 250], b: [534, 250], side: -1 },
};

function route(from: NodeId, to: NodeId) {
  const key = from === 'dns' || to === 'dns' ? 'client-dns' : 'client-server';
  const link = LINKS[key];
  const forward = from === 'client';
  const [start, end] = forward ? [link.a, link.b] : [link.b, link.a];

  // 꼬리표는 선 위가 아니라 옆으로 살짝 띄운다. 방향과 무관하게 항상 같은 쪽.
  const len = Math.hypot(link.b[0] - link.a[0], link.b[1] - link.a[1]);
  const nx = (-(link.b[1] - link.a[1]) / len) * link.side * 24;
  const ny = ((link.b[0] - link.a[0]) / len) * link.side * 24;
  const at = (t: number): Point => [
    start[0] + (end[0] - start[0]) * t + nx,
    start[1] + (end[1] - start[1]) * t + ny,
  ];

  return { key, start, end, tagFrom: at(0.16), tagTo: at(0.6) };
}

/** 고정폭 글꼴 기준의 대략적인 글자 폭. 한글은 전각으로 계산한다. */
const textWidth = (s: string) => [...s].reduce((w, ch) => w + (ch.charCodeAt(0) < 128 ? 7.5 : 12.5), 0);

function NodeCard({ id, active, rendered }: { id: NodeId; active: boolean; rendered?: boolean }) {
  const n = NODES[id];
  return (
    <g transform={`translate(${n.cx} ${n.cy})`} className="rj-node" data-active={active || undefined}>
      <rect className="rj-node__card" x={-n.w / 2} y={-n.h / 2} width={n.w} height={n.h} rx="14" />

      {id === 'client' && (
        <g className="rj-icon" data-rendered={rendered || undefined}>
          <rect x="-29" y="-38" width="58" height="40" rx="5" className="rj-icon__frame" />
          <path d="M-29 -28 H29" className="rj-icon__frame" />
          <circle cx="-23" cy="-33" r="1.6" className="rj-icon__dot" />
          <circle cx="-17.5" cy="-33" r="1.6" className="rj-icon__dot" />
          <path d="M-22 -21 H10" className="rj-icon__page" style={{ '--i': 0 } as CSSProperties} />
          <path d="M-22 -14 H20" className="rj-icon__page" style={{ '--i': 1 } as CSSProperties} />
          <path d="M-22 -7 H2" className="rj-icon__page" style={{ '--i': 2 } as CSSProperties} />
        </g>
      )}
      {id === 'dns' && (
        <g className="rj-icon">
          {[-30, -21, -12].map((y) => (
            <g key={y}>
              <circle cx="-22" cy={y} r="2.2" className="rj-icon__dot" />
              <path d={`M-14 ${y} H24`} className="rj-icon__line" />
            </g>
          ))}
        </g>
      )}
      {id === 'server' && (
        <g className="rj-icon">
          {[-38, -25, -12].map((y) => (
            <g key={y}>
              <rect x="-27" y={y} width="54" height="10" rx="3" className="rj-icon__frame" />
              <circle cx="-20" cy={y + 5} r="1.6" className="rj-icon__dot" />
            </g>
          ))}
        </g>
      )}

      <text className="rj-node__label" y={id === 'dns' ? 14 : 22} textAnchor="middle">
        {n.label}
      </text>
      <text className="rj-node__sub" y={id === 'dns' ? 30 : 38} textAnchor="middle">
        {n.sub}
      </text>
    </g>
  );
}

interface Props {
  /** 화면에 들어오면 자동으로 재생을 시작할지 */
  autoPlay?: boolean;
}

export default function RequestJourney({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stepper = useStepper(STEPS.length, { interval: 3600 });
  useAutoStart(rootRef, stepper.restart, autoPlay);

  const { step } = stepper;
  const current = STEPS[step]!;
  const travel = current.from && current.to ? route(current.from, current.to) : null;

  const tcpOpen = step >= TCP_OPEN;
  const tlsOpen = step >= TLS_OPEN;
  const resolved = step >= DNS_RESOLVED;
  const active = (id: NodeId) =>
    current.from === id || current.to === id || (!travel && id === 'client');

  const tagWidth = current.packet ? textWidth(current.packet) + 36 : 0;

  return (
    <div className="viz rj" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="구간 바로가기">
          {PHASES.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={current.phase === p.id}
              onClick={() => stepper.goTo(STEPS.findIndex((s) => s.phase === p.id))}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="viz-stage viz-stage--scroll">
        <svg
          className="rj-svg"
          viewBox="0 0 720 372"
          role="img"
          aria-label={`브라우저, DNS 서버, 웹 서버 사이에 메시지가 오가는 그림. 현재 단계: ${current.title}`}
        >
          <defs>
            <marker id="rj-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M1 1 L9 5 L1 9 Z" className="rj-arrowhead" />
            </marker>
          </defs>

          {/* 깔려 있는 길 */}
          <line className="rj-link" x1={164} y1={202} x2={312} y2={116} />
          <line
            className="rj-link"
            data-state={tlsOpen ? 'tls' : tcpOpen ? 'tcp' : undefined}
            x1={186}
            y1={250}
            x2={534}
            y2={250}
          />
          {tcpOpen && (
            <g className="rj-status" data-state={tlsOpen ? 'tls' : 'tcp'} transform="translate(360 278)">
              {tlsOpen && (
                <g transform="translate(-46 -5)">
                  <rect x="-5" y="-1" width="10" height="8" rx="2" className="rj-status__lock" />
                  <path d="M-3 -1 V-3.5 a3 3 0 0 1 6 0 V-1" className="rj-status__shackle" />
                </g>
              )}
              <text textAnchor="middle" x={tlsOpen ? 6 : 0}>
                {tlsOpen ? '암호화된 연결' : '연결됨'}
              </text>
            </g>
          )}

          {/* 지금 메시지가 지나가는 길 */}
          {travel && (
            <line
              key={`path-${step}`}
              className="rj-link rj-link--live"
              x1={travel.start[0]}
              y1={travel.start[1]}
              x2={travel.end[0]}
              y2={travel.end[1]}
              markerEnd="url(#rj-arrow)"
            />
          )}

          <NodeCard id="client" active={active('client')} rendered={step >= RENDERED} />
          <NodeCard id="dns" active={active('dns')} />
          <NodeCard id="server" active={active('server')} />

          {/* 브라우저가 지금 알고 있는 것 */}
          <g className="rj-known" transform="translate(120 328)">
            <rect x="-108" y="-15" width="216" height="30" rx="8" />
            {resolved ? (
              <text key="ip" textAnchor="middle" dominantBaseline="central">
                example.com <tspan className="rj-known__dim">→</tspan>{' '}
                <tspan className="rj-known__hot">93.184.216.34</tspan>
              </text>
            ) : (
              <text key="url" textAnchor="middle" dominantBaseline="central">
                <tspan className="rj-known__hot">https</tspan>
                <tspan className="rj-known__dim">://</tspan>
                example.com
                <tspan className="rj-known__hot">/</tspan>
              </text>
            )}
          </g>

          {/* 메시지 꼬리표 */}
          {travel && current.packet && (
            <g
              key={`tag-${step}`}
              className="rj-tag"
              style={
                {
                  '--fx': `${travel.tagFrom[0]}px`,
                  '--fy': `${travel.tagFrom[1]}px`,
                  '--tx': `${travel.tagTo[0]}px`,
                  '--ty': `${travel.tagTo[1]}px`,
                } as CSSProperties
              }
            >
              <rect x={-tagWidth / 2} y="-14" width={tagWidth} height="28" rx="14" />
              <circle cx={-tagWidth / 2 + 14} cy="0" r="4" />
              <text x="8" textAnchor="middle" dominantBaseline="central">
                {current.packet}
              </text>
            </g>
          )}
        </svg>
      </div>

      <div className="viz-panel viz-step" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step__head">
          <span className="viz-chip">{PHASES.find((p) => p.id === current.phase)!.label}</span>
          <p className="viz-step__title">{current.title}</p>
        </div>
        <p className="viz-step__body">{current.body}</p>
      </div>

      <StepControls stepper={stepper} labels={STEPS.map((s) => s.title)} />
    </div>
  );
}
