import { useRef } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import './VpcMap.css';

/**
 * VPC 를 담장 두른 부지로 그리고, 그 안의 서브넷 세 개를 층처럼 나눠
 * 요청이 들어오는 길, 나가는 길, 막히는 길을 단계별로 보여 준다.
 */

type Seg = 'entry' | 'toLb' | 'toApp' | 'toDb' | 'toNat' | 'natOut' | 'blocked';

/** 길은 모두 한 방향으로 적어 두고, 단계에서 필요하면 거꾸로 흐르게 한다 */
const SEGMENTS: Record<Seg, string> = {
  entry: 'M116 110 H150',
  toLb: 'M194 110 H276',
  toApp: 'M330 127 V213',
  toDb: 'M330 247 V328',
  toNat: 'M382 222 L556 124',
  natOut: 'M600 93 V70 H172 V93',
  blocked: 'M70 150 V345 H150',
};

type NodeId = 'internet' | 'igw' | 'lb' | 'nat' | 'app' | 'db';

interface Step {
  zone: string;
  title: string;
  body: string;
  active: { id: Seg; reverse?: boolean }[];
  focus: NodeId[];
  from: string;
  to: string;
  rule: string;
  blocked?: boolean;
}

const STEPS: Step[] = [
  {
    zone: '들어오는 길',
    title: '정문은 인터넷 게이트웨이 하나다',
    body: 'VPC는 클라우드 안에 담장을 둘러 만든 나만의 네트워크입니다. 안쪽의 주소는 전부 10.0.으로 시작하는 사설 주소라서 바깥에서는 보이지 않습니다. 인터넷과 이어지는 문은 인터넷 게이트웨이 하나뿐입니다.',
    active: [{ id: 'entry' }],
    focus: ['internet', 'igw'],
    from: '사용자 198.51.100.24',
    to: '로드 밸런서의 공인 주소',
    rule: '인터넷 게이트웨이',
  },
  {
    zone: '들어오는 길',
    title: '퍼블릭 서브넷의 로드 밸런서가 받는다',
    body: '서브넷은 VPC를 구역으로 나눈 것입니다. 퍼블릭 서브넷은 "바깥으로 가는 길은 인터넷 게이트웨이"라고 적힌 안내판을 가진 구역입니다. 그래서 여기에 둔 장비만 인터넷과 직접 말할 수 있습니다. 로드 밸런서가 여기에 있습니다.',
    active: [{ id: 'toLb' }],
    focus: ['igw', 'lb'],
    from: '사용자 198.51.100.24',
    to: '로드 밸런서 10.0.1.10',
    rule: '보안 그룹: 누구나 443번으로',
  },
  {
    zone: '들어오는 길',
    title: '앱 서버는 한 칸 안쪽에 있다',
    body: '앱 서버는 프라이빗 서브넷에 있습니다. 이 구역의 안내판에는 인터넷 게이트웨이로 가는 길이 없습니다. 게다가 앱 서버의 보안 그룹은 "로드 밸런서에서 오는 요청만 받는다"고 정해 두었습니다. 주소 범위가 아니라 누가 보냈는지로 문을 엽니다.',
    active: [{ id: 'toApp' }],
    focus: ['lb', 'app'],
    from: '로드 밸런서 10.0.1.10',
    to: '앱 서버 10.0.2.15',
    rule: '보안 그룹: 로드 밸런서만 8080번으로',
  },
  {
    zone: '들어오는 길',
    title: '데이터베이스는 가장 안쪽이다',
    body: '데이터베이스의 보안 그룹은 앱 서버에서 오는 연결만 받습니다. 로드 밸런서도, 같은 VPC의 다른 서버도 여기에 닿지 못합니다. 문을 세 번 지나야 닿는 자리에 가장 지켜야 할 것을 둡니다.',
    active: [{ id: 'toDb' }],
    focus: ['app', 'db'],
    from: '앱 서버 10.0.2.15',
    to: '데이터베이스 10.0.3.20',
    rule: '보안 그룹: 앱 서버만 5432번으로',
  },
  {
    zone: '들어오는 길',
    title: '답은 온 길을 그대로 되짚어 나간다',
    body: '보안 그룹은 들어온 연결을 기억합니다. 그래서 들여보낸 요청에 대한 답은 나가는 규칙을 따로 적지 않아도 통과합니다. 사용자는 로드 밸런서의 주소만 알 뿐, 그 뒤에 무엇이 있는지 보지 못합니다.',
    active: [
      { id: 'toDb', reverse: true },
      { id: 'toApp', reverse: true },
      { id: 'toLb', reverse: true },
      { id: 'entry', reverse: true },
    ],
    focus: ['internet', 'lb', 'app', 'db'],
    from: '데이터베이스 → 앱 서버 → 로드 밸런서',
    to: '사용자 198.51.100.24',
    rule: '들어온 연결의 답은 자동 통과',
  },
  {
    zone: '나가는 길',
    title: '앱 서버가 바깥 API를 부를 때는 NAT를 거친다',
    body: '프라이빗 서브넷의 서버도 결제 API를 부르거나 업데이트를 받으려면 밖으로 나가야 합니다. 이 구역의 안내판은 바깥으로 가는 길을 NAT 게이트웨이로 가리킵니다. NAT가 보내는 사람 주소를 자기 공인 주소로 바꿔 대신 내보냅니다.',
    active: [{ id: 'toNat' }, { id: 'natOut' }, { id: 'entry', reverse: true }],
    focus: ['app', 'nat', 'igw', 'internet'],
    from: '앱 서버 10.0.2.15 → NAT의 공인 주소',
    to: '바깥의 결제 API',
    rule: 'NAT 게이트웨이 (나가는 것만)',
  },
  {
    zone: '막히는 길',
    title: '밖에서 데이터베이스로 곧장 오는 길은 없다',
    body: 'NAT는 안에서 먼저 시작한 통신만 이어 줍니다. 바깥에서 먼저 말을 거는 길은 아예 없습니다. 데이터베이스에는 공인 주소가 없고, 그 구역에는 인터넷으로 통하는 안내판이 없고, 보안 그룹도 앱 서버가 아니면 받지 않습니다. 세 겹 가운데 하나만 실수로 열려서는 뚫리지 않습니다.',
    active: [{ id: 'blocked' }],
    focus: ['internet', 'db'],
    from: '바깥의 누군가',
    to: '데이터베이스 10.0.3.20',
    rule: '길 없음 · 문 닫힘',
    blocked: true,
  },
];

const SUBNETS = [
  { y: 58, name: '퍼블릭 서브넷', cidr: '10.0.1.0/24', kind: 'public' },
  { y: 178, name: '프라이빗 서브넷 (앱)', cidr: '10.0.2.0/24', kind: 'private' },
  { y: 296, name: '프라이빗 서브넷 (DB)', cidr: '10.0.3.0/24', kind: 'private' },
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
    <g className="vp-box" data-active={(id && focus.has(id)) || undefined} data-quiet={quiet || undefined}>
      <rect x={x - w / 2} y={y - 17} width={w} height="34" rx="8" />
      <text x={x} y={y} textAnchor="middle" dominantBaseline="central">
        {label}
      </text>
    </g>
  );
}

interface Props {
  autoPlay?: boolean;
}

export default function VpcMap({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stepper = useStepper(STEPS.length, { interval: 5600 });
  useAutoStart(rootRef, stepper.restart, autoPlay);
  const current = STEPS[stepper.step]!;
  const focus = new Set(current.focus);

  return (
    <div className="viz vp" ref={rootRef}>
      <div className="viz-stage viz-stage--scroll">
        <svg
          className="vp-svg"
          viewBox="0 0 760 420"
          role="img"
          aria-label={`VPC 안에 퍼블릭 서브넷, 앱용 프라이빗 서브넷, 데이터베이스용 프라이빗 서브넷이 차례로 놓여 있고, 인터넷 게이트웨이와 NAT 게이트웨이가 바깥과 이어 준다. 현재 단계: ${current.title}`}
        >
          <rect className="vp-vpc" x="172" y="24" width="566" height="380" rx="14" />
          <text className="vp-caption" x="190" y="46">
            VPC · 10.0.0.0/16
          </text>

          {SUBNETS.map((s) => (
            <g key={s.name}>
              <rect className="vp-subnet" data-kind={s.kind} x="210" y={s.y} width="510" height="100" rx="10" />
              <text className="vp-subnet__name" x="708" y={s.y + 20} textAnchor="end">
                {s.name}
              </text>
              <text className="vp-subnet__cidr" x="708" y={s.y + 37} textAnchor="end">
                {s.cidr}
              </text>
            </g>
          ))}

          {(Object.keys(SEGMENTS) as Seg[])
            .filter((id) => id !== 'blocked')
            .map((id) => (
              <path key={id} className="vp-wire" d={SEGMENTS[id]} />
            ))}
          {current.active.map((a) => (
            <path
              key={`live-${stepper.step}-${a.id}`}
              className="vp-live"
              d={SEGMENTS[a.id]}
              data-reverse={a.reverse || undefined}
              data-blocked={current.blocked || undefined}
            />
          ))}
          {current.blocked && (
            <g className="vp-stop">
              <circle cx="172" cy="345" r="13" />
              <path d="M165 338 L179 352 M179 338 L165 352" />
            </g>
          )}

          <g className="vp-box vp-box--cloud" data-active={focus.has('internet') || undefined}>
            <ellipse cx="70" cy="110" rx="48" ry="32" />
            <text x="70" y="110" textAnchor="middle" dominantBaseline="central">
              인터넷
            </text>
          </g>
          <g className="vp-box vp-box--gate" data-active={focus.has('igw') || undefined}>
            <rect x="150" y="93" width="44" height="34" rx="6" />
            <text x="172" y="110" textAnchor="middle" dominantBaseline="central">
              정문
            </text>
          </g>
          <text className="vp-caption" x="172" y="144" textAnchor="middle">
            인터넷 게이트웨이
          </text>

          <Box id="lb" x={330} y={110} w={108} label="로드 밸런서" focus={focus} />
          <Box id="nat" x={600} y={110} w={88} label="NAT" focus={focus} />
          <Box id="app" x={330} y={230} w={104} label="앱 서버" focus={focus} />
          <Box x={478} y={230} w={104} label="앱 서버" focus={focus} quiet />
          <Box id="db" x={330} y={345} w={116} label="데이터베이스" focus={focus} />
        </svg>
      </div>

      <div className="viz-panel vp-panel" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step">
          <div className="viz-step__head">
            <span className="viz-chip">{current.zone}</span>
            <p className="viz-step__title">{current.title}</p>
          </div>
          <p className="viz-step__body">{current.body}</p>
        </div>
        <dl className="viz-readout vp-readout">
          <div>
            <dt>보내는 쪽</dt>
            <dd>{current.from}</dd>
          </div>
          <div>
            <dt>받는 쪽</dt>
            <dd>{current.to}</dd>
          </div>
          <div>
            <dt>지나는 문</dt>
            <dd data-blocked={current.blocked || undefined}>{current.rule}</dd>
          </div>
        </dl>
      </div>

      <StepControls stepper={stepper} labels={STEPS.map((s) => s.title)} />
    </div>
  );
}
