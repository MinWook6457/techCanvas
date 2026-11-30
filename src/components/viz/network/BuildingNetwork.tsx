import { useRef } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import './BuildingNetwork.css';

/**
 * 건물 단면도 위에서, 3층 노트북이 보낸 패킷이 공유기 → 층 스위치 → 배선 통로 →
 * 지하 통신실 → 통신사 → 인터넷으로 나갔다가 돌아오는 길을 구간별로 보여 준다.
 */

type SegmentId = 'wifi' | 'room' | 'riser' | 'core' | 'fiber' | 'entry' | 'isp';

/** 길은 모두 "나가는 방향"으로 적는다. 돌아오는 단계에서는 흐르는 방향만 뒤집는다. */
const SEGMENTS: Record<SegmentId, string> = {
  wifi: 'M486 100 H384',
  room: 'M316 100 H236',
  riser: 'M210 116 V352',
  core: 'M238 368 H292',
  fiber: 'M368 368 H418',
  entry: 'M502 368 H680 V320',
  isp: 'M680 262 V152',
};
const ORDER = Object.keys(SEGMENTS) as SegmentId[];

type NodeId = 'laptop' | 'router' | 'sw3' | 'core' | 'gateway' | 'modem' | 'isp' | 'internet';

interface Step {
  zone: string;
  title: string;
  body: string;
  active: SegmentId[];
  focus: NodeId[];
  /** 이 구간에서 패킷에 적혀 있는 보내는 사람 주소 */
  source: string;
  medium: string;
  reverse?: boolean;
}

const STEPS: Step[] = [
  {
    zone: '301호',
    title: '노트북에서 공유기까지는 전파로 간다',
    body: '노트북은 공유기가 나눠 준 주소 192.168.0.12를 씁니다. 이 주소는 301호 안에서만 통합니다. 옆 사무실에도 똑같은 192.168.0.12가 있을 수 있습니다. 전파는 벽과 거리에 약해서, 이 길에서 가장 느리고 불안정한 구간이 대개 여기입니다.',
    active: ['wifi'],
    focus: ['laptop', 'router'],
    source: '192.168.0.12',
    medium: 'Wi-Fi 전파',
  },
  {
    zone: '301호',
    title: '공유기가 보내는 사람 주소를 바꿔 적는다',
    body: '방 안에서만 통하는 주소로는 밖에서 답장이 돌아올 수 없습니다. 그래서 공유기는 패킷의 보내는 사람 칸을 자기 바깥쪽 주소로 고쳐 적고, "이 답장은 노트북 것"이라고 표에 적어 둡니다. 이 일을 주소 변환(NAT)이라고 합니다.',
    active: [],
    focus: ['router'],
    source: '10.0.3.1 (공유기의 바깥 주소)',
    medium: '공유기 내부',
  },
  {
    zone: '3층',
    title: '벽 속 랜선을 따라 층 스위치로',
    body: '공유기 뒤에 꽂힌 랜선은 벽의 랜 포트로 들어가 천장 위를 지나 그 층의 스위치에 닿습니다. 3층의 모든 랜 포트가 이 스위치 한 대에 모입니다. 구리 랜선은 100m를 넘기면 신호가 약해지기 때문에 층마다 스위치를 둡니다.',
    active: ['room'],
    focus: ['router', 'sw3'],
    source: '10.0.3.1',
    medium: '구리 랜선 (UTP)',
  },
  {
    zone: '배선 통로',
    title: '수직 통로를 타고 지하로 내려간다',
    body: '건물에는 층을 위아래로 꿰뚫는 배선 통로가 있습니다. 층 스위치들은 이 통로의 케이블로 지하 통신실의 스위치에 이어집니다. 한 층 전체의 통신이 이 한 가닥에 실리므로 보통 더 빠른 광케이블을 씁니다.',
    active: ['riser'],
    focus: ['sw3', 'core'],
    source: '10.0.3.1',
    medium: '층간 광케이블',
  },
  {
    zone: '지하 통신실',
    title: '건물의 라우터가 주소를 한 번 더 바꾼다',
    body: '건물 전체의 통신이 한곳에 모였습니다. 건물의 라우터는 보내는 사람 주소를 통신사에서 받은 공인 주소로 바꿉니다. 인터넷 어디에서나 통하는 주소는 이것 하나뿐이고, 건물 안의 수백 대가 이 주소 하나를 함께 씁니다.',
    active: ['core'],
    focus: ['core', 'gateway'],
    source: '203.0.113.7 (건물의 공인 주소)',
    medium: '구리 랜선',
  },
  {
    zone: '지하 통신실',
    title: '전기 신호가 빛으로 바뀐다',
    body: '광모뎀은 전기 신호를 빛의 깜빡임으로 바꿉니다. 구리선의 전기 신호는 백 미터 남짓이 한계지만, 유리 섬유 속의 빛은 수십 킬로미터를 갑니다. 건물 안과 건물 밖을 나누는 경계가 여기입니다.',
    active: ['fiber'],
    focus: ['gateway', 'modem'],
    source: '203.0.113.7',
    medium: '전기 → 빛',
  },
  {
    zone: '건물 밖',
    title: '땅속 광케이블로 통신사에, 그리고 인터넷으로',
    body: '건물로 들어오는 선은 땅속 관로를 지나 통신사의 장비에 닿습니다. 통신사는 받는 사람 주소를 보고 다음 장비로 넘기고, 그 장비가 또 다음으로 넘깁니다. 이렇게 열 번 안팎을 건너면 목적지 서버에 닿습니다.',
    active: ['entry', 'isp'],
    focus: ['modem', 'isp', 'internet'],
    source: '203.0.113.7',
    medium: '인입 광케이블',
  },
  {
    zone: '돌아오는 길',
    title: '답장은 같은 길을 거꾸로 온다',
    body: '서버의 답장에는 받는 사람이 203.0.113.7이라고 적혀 있습니다. 건물의 라우터가 표를 보고 301호 공유기 것임을 알아내고, 공유기가 다시 표를 보고 노트북에게 넘깁니다. 나갈 때 적어 둔 표 두 장이 돌아오는 길의 이정표입니다.',
    active: ORDER,
    focus: ['laptop', 'internet'],
    source: '서버 → 203.0.113.7 → 10.0.3.1 → 192.168.0.12',
    medium: '전 구간',
    reverse: true,
  },
];

const FLOORS = [
  { label: '3층', y: 50 },
  { label: '2층', y: 140 },
  { label: '1층', y: 230 },
];

interface BoxProps {
  id?: NodeId;
  x: number;
  y: number;
  w: number;
  label: string;
  focus: Set<NodeId>;
  quiet?: boolean;
}

function Box({ id, x, y, w, label, focus, quiet }: BoxProps) {
  return (
    <g className="bn-box" data-active={(id && focus.has(id)) || undefined} data-quiet={quiet || undefined}>
      <rect x={x - w / 2} y={y - 15} width={w} height="30" rx="7" />
      <text x={x} y={y} textAnchor="middle" dominantBaseline="central">
        {label}
      </text>
    </g>
  );
}

interface Props {
  autoPlay?: boolean;
}

export default function BuildingNetwork({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stepper = useStepper(STEPS.length, { interval: 5200 });
  useAutoStart(rootRef, stepper.restart, autoPlay);
  const current = STEPS[stepper.step]!;
  const focus = new Set(current.focus);
  const active = new Set(current.active);

  // 지금 단계까지 한 번이라도 지나간 구간은 진하게 남긴다
  const visited = new Set(STEPS.slice(0, stepper.step + 1).flatMap((s) => s.active));

  return (
    <div className="viz bn" ref={rootRef}>
      <div className="viz-stage viz-stage--scroll">
        <svg
          className="bn-svg"
          viewBox="0 0 760 430"
          role="img"
          aria-label={`4층 건물의 단면도. 3층 사무실의 노트북에서 공유기, 층 스위치, 수직 배선 통로, 지하 통신실, 통신사를 거쳐 인터넷으로 이어지는 길. 현재 단계: ${current.title}`}
        >
          {/* 땅 */}
          <rect className="bn-ground" x="0" y="320" width="760" height="110" />
          <line className="bn-groundline" x1="0" y1="320" x2="760" y2="320" />

          {/* 건물 */}
          <rect className="bn-building" x="150" y="50" width="440" height="360" rx="4" />
          <path className="bn-roof" d="M142 50 H598" />
          <rect className="bn-riser" x="180" y="50" width="60" height="360" />
          {[140, 230, 320].map((y) => (
            <line key={y} className="bn-floorline" x1="150" y1={y} x2="590" y2={y} />
          ))}
          <text className="bn-caption" x="210" y="38" textAnchor="middle">
            배선 통로
          </text>
          {FLOORS.map((f) => (
            <text key={f.label} className="bn-floor" x="138" y={f.y + 50} textAnchor="end" dominantBaseline="central">
              {f.label}
            </text>
          ))}
          <text className="bn-floor" x="138" y="362" textAnchor="end" dominantBaseline="central">
            지하
          </text>
          <text className="bn-floor bn-floor--sub" x="138" y="380" textAnchor="end" dominantBaseline="central">
            통신실
          </text>
          <text className="bn-room" x="578" y="68" textAnchor="end">
            301호
          </text>

          {/* 이 이야기에 나오지 않는 다른 층의 배선 (배경) */}
          <path className="bn-wire bn-wire--quiet" d="M316 190 H236 M316 280 H236 M384 190 H486 M384 280 H486" />

          {/* 패킷이 지나는 길 */}
          {ORDER.map((id) => (
            <path
              key={id}
              className="bn-wire"
              d={SEGMENTS[id]}
              data-kind={id === 'wifi' ? 'radio' : id === 'room' || id === 'core' ? 'copper' : 'fiber'}
              data-visited={visited.has(id) || undefined}
            />
          ))}
          {ORDER.filter((id) => active.has(id)).map((id) => (
            <path
              key={`live-${stepper.step}-${id}`}
              className="bn-live"
              d={SEGMENTS[id]}
              data-reverse={current.reverse || undefined}
            />
          ))}

          {/* 장비 */}
          <Box x={350} y={190} w={68} label="공유기" focus={focus} quiet />
          <Box x={520} y={190} w={68} label="PC" focus={focus} quiet />
          <Box x={350} y={280} w={68} label="공유기" focus={focus} quiet />
          <Box x={520} y={280} w={68} label="프린터" focus={focus} quiet />
          <Box x={210} y={190} w={52} label="스위치" focus={focus} quiet />
          <Box x={210} y={280} w={52} label="스위치" focus={focus} quiet />

          <Box id="laptop" x={520} y={100} w={68} label="노트북" focus={focus} />
          <Box id="router" x={350} y={100} w={68} label="공유기" focus={focus} />
          <Box id="sw3" x={210} y={100} w={52} label="스위치" focus={focus} />
          <Box id="core" x={210} y={368} w={52} label="스위치" focus={focus} />
          <Box id="gateway" x={330} y={368} w={76} label="라우터" focus={focus} />
          <Box id="modem" x={460} y={368} w={84} label="광모뎀" focus={focus} />

          {/* 건물 밖 */}
          <g className="bn-box bn-box--isp" data-active={focus.has('isp') || undefined}>
            <rect x="636" y="262" width="88" height="58" rx="6" />
            <text x="680" y="291" textAnchor="middle" dominantBaseline="central">
              통신사
            </text>
          </g>
          <g className="bn-box bn-box--cloud" data-active={focus.has('internet') || undefined}>
            <ellipse cx="680" cy="118" rx="62" ry="34" />
            <text x="680" y="118" textAnchor="middle" dominantBaseline="central">
              인터넷
            </text>
          </g>
          <text className="bn-caption" x="590" y="398" textAnchor="middle">
            땅속 인입선
          </text>
        </svg>
      </div>

      <div className="viz-panel bn-panel" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step">
          <div className="viz-step__head">
            <span className="viz-chip">{current.zone}</span>
            <p className="viz-step__title">{current.title}</p>
          </div>
          <p className="viz-step__body">{current.body}</p>
        </div>
        <dl className="viz-readout bn-readout">
          <div>
            <dt>패킷에 적힌 보내는 사람</dt>
            <dd>{current.source}</dd>
          </div>
          <div>
            <dt>지나는 길</dt>
            <dd>{current.medium}</dd>
          </div>
        </dl>
      </div>

      <StepControls stepper={stepper} labels={STEPS.map((s) => s.title)} />
    </div>
  );
}
