import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import {
  BEAN_IDS,
  BEAN_LABEL,
  SCENARIOS,
  SCENARIO_IDS,
  linkKey,
  simulate,
  type BeanId,
  type BeanState,
  type BeanView,
  type Link,
  type LinkState,
  type Scenario,
} from './beanContainer';
import './BeanLifecycle.css';

/* ---- 그림 안의 자리 ---- */
const W = 760;
const H = 436;
const NODE_W = 164;
const NODE_H = 68;

/** 빈 상자의 가운데 좌표. 아래로 갈수록 더 깊은 의존성이다. */
const POS: Record<BeanId, { x: number; y: number }> = {
  controller: { x: 380, y: 62 },
  service: { x: 380, y: 168 },
  repository: { x: 274, y: 282 },
  payment: { x: 486, y: 282 },
  dataSource: { x: 274, y: 388 },
};

/** 왼쪽 설계도 목록과 오른쪽 싱글턴 저장소의 칸 */
const SLOT_W = 158;
const SLOT_H = 32;
const SLOT_GAP = 10;
const SLOT_Y = 56;
const LIST_X = 10;
const STORE_X = W - 10 - SLOT_W;
const slotY = (i: number) => SLOT_Y + i * (SLOT_H + SLOT_GAP);

interface Wire {
  line: string;
  head: string;
  label: [number, number];
}

const HEAD = 9;
const HALF = 4.5;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** 곧은 화살표. 선은 화살촉 밑동에서 끝나고 촉의 끝이 상자 테두리에 닿는다. */
function straight(x1: number, y1: number, x2: number, y2: number): Wire {
  const len = Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  const bx = x2 - ux * HEAD;
  const by = y2 - uy * HEAD;
  return {
    line: `M${x1} ${y1} L${r1(bx)} ${r1(by)}`,
    head: `M${x2} ${y2} L${r1(bx - uy * HALF)} ${r1(by + ux * HALF)} L${r1(bx + uy * HALF)} ${r1(by - ux * HALF)} Z`,
    label: [(x1 + x2) / 2, (y1 + y2) / 2],
  };
}

const WIRES: Record<string, Wire> = {
  [linkKey('controller', 'service')]: straight(380, 96, 380, 134),
  [linkKey('service', 'repository')]: straight(350, 202, 304, 248),
  [linkKey('service', 'payment')]: straight(410, 202, 456, 248),
  [linkKey('repository', 'dataSource')]: straight(274, 316, 274, 354),
  // 순환을 만드는 되돌아오는 화살표: PaymentClient 위에서 나와 OrderService 옆구리로 들어간다
  [linkKey('payment', 'service')]: {
    line: 'M540 248 C540 204 516 172 471 172',
    head: 'M462 172 L471 167.5 L471 176.5 Z',
    label: [529, 197],
  },
};

const STATE_LABEL: Record<BeanState, string> = {
  class: '클래스 파일',
  definition: '설계도뿐',
  waiting: '의존성을 기다리는 중',
  creating: '객체 생성',
  injecting: '의존성 주입',
  initializing: '초기화 콜백',
  proxying: '프록시로 감싸기',
  ready: '✓ 완성',
  failed: '✕ 생성 취소',
};

type Tone = 'class' | 'definition' | 'waiting' | 'now' | 'ready' | 'failed';

function toneOf(view: BeanView, active: boolean): Tone {
  if (view.state === 'ready' || view.state === 'failed' || view.state === 'class') return view.state;
  if (active) return 'now';
  return view.state === 'waiting' ? 'waiting' : 'definition';
}

function linkText(link: Link, state: LinkState): string {
  if (state === 'early') return '만들다 만 객체';
  if (state === 'lazy') return '@Lazy 대리 객체';
  if (state === 'failed') return '✕ 줄 수 없음';
  if (link.lazy) return '@Lazy';
  return link.via === 'field' ? '필드' : '생성자';
}

function Bean({ id, view, active }: { id: BeanId; view: BeanView; active: boolean }) {
  const p = POS[id];
  const steps = [
    { label: '생성', done: view.made, now: view.state === 'creating' },
    { label: '주입', done: view.wired, now: view.state === 'injecting' || (view.state === 'creating' && view.wired) },
    { label: '초기화', done: view.inited, now: view.state === 'initializing' },
  ];
  return (
    <g className="bl-bean" data-tone={toneOf(view, active)} transform={`translate(${p.x - NODE_W / 2} ${p.y - NODE_H / 2})`}>
      {view.wrapped && (
        <g className="bl-proxy" data-now={view.state === 'proxying' || undefined}>
          <rect x={-6} y={-6} width={NODE_W + 12} height={NODE_H + 12} rx="17" />
          <text x={NODE_W - 8} y={-6} textAnchor="end" dominantBaseline="central">
            프록시
          </text>
        </g>
      )}
      <rect className="bl-bean__box" width={NODE_W} height={NODE_H} rx="12" />
      <text className="bl-bean__name" x="12" y="22">
        {BEAN_LABEL[id]}
      </text>
      <text className="bl-bean__state" x="12" y="40">
        {STATE_LABEL[view.state]}
      </text>
      {steps.map((s, i) => (
        <g
          key={s.label}
          className="bl-dot"
          data-state={s.now ? 'now' : s.done ? 'done' : 'todo'}
          transform={`translate(${12 + i * 48} 55)`}
        >
          <circle cx="4" cy="0" r="4" />
          <text x="12" y="0" dominantBaseline="central">
            {s.label}
          </text>
        </g>
      ))}
    </g>
  );
}

interface Props {
  /** 처음 보여 줄 시나리오 */
  scenario?: Scenario;
  autoPlay?: boolean;
}

/**
 * 컨테이너가 빈 다섯 개를 만들어 가는 과정을 한 프레임씩 보여 준다.
 * 프레임은 beanContainer.ts 의 simulate() 가 의존 그래프를 풀어서 미리 계산하고 여기서는 그리기만 한다.
 */
export default function BeanLifecycle({ scenario: initial = 'normal', autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [scenario, setScenario] = useState<Scenario>(initial);
  const [first, setFirst] = useState<BeanId>('controller');
  const [allow, setAllow] = useState(false);

  const run = useMemo(() => simulate(scenario, { first, allowCircular: allow }), [scenario, first, allow]);
  const stepper = useStepper(run.frames.length, { interval: 2200 });
  useAutoStart(rootRef, stepper.restart, autoPlay);

  const frame = run.frames[stepper.step]!;
  const scanned = frame.beans.controller.state !== 'class';

  /** 조건을 바꾸면 처음부터 다시 보여 준다. 움직임을 줄인 사용자에게는 재생하지 않고 첫 화면만 */
  const replay = () => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) stepper.goTo(0);
    else stepper.restart();
  };
  const choose = (next: Scenario) => {
    setScenario(next);
    replay();
  };
  const moveToFront = (id: BeanId) => {
    setFirst(id);
    replay();
  };
  const onSlotKey = (event: KeyboardEvent<SVGGElement>, id: BeanId) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      moveToFront(id);
    }
  };

  const listState = (id: BeanId, i: number) => {
    if (!scanned) return 'off';
    const state = frame.beans[id].state;
    if (state === 'ready') return 'done';
    if (state === 'failed') return 'failed';
    return frame.cursor === i ? 'now' : 'idle';
  };

  const tone = frame.outcome === 'failed' || frame.chip === '순환 참조' ? 'bad' : frame.outcome === 'done' ? 'good' : undefined;
  const readyNames = frame.ready.map((id) => BEAN_LABEL[id]).join(', ');

  return (
    <div className="viz bl" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="시나리오">
          {SCENARIO_IDS.map((id) => (
            <button key={id} type="button" aria-pressed={scenario === id} onClick={() => choose(id)}>
              {SCENARIOS[id].label}
            </button>
          ))}
        </div>
        <label className="bl-flag">
          <input
            type="checkbox"
            checked={allow}
            onChange={(event) => {
              setAllow(event.target.checked);
              replay();
            }}
          />
          <span>
            순환 참조 허용 <code>allow-circular-references</code>
          </span>
        </label>
        <ul className="viz-legend" aria-label="색의 뜻">
          <li>
            <i style={{ '--swatch': 'var(--s2)' } as CSSProperties} />
            지금 일하는 곳
          </li>
          <li>
            <i style={{ '--swatch': 'var(--s1)' } as CSSProperties} />
            요청하고 기다리는 중
          </li>
          <li>
            <i style={{ '--swatch': 'var(--s3)' } as CSSProperties} />
            완성
          </li>
        </ul>
        <p className="bl-setup">{SCENARIOS[scenario].summary}</p>
      </div>

      <div className="viz-stage viz-stage--scroll">
        <svg
          className="bl-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="group"
          aria-label={`왼쪽은 컨테이너가 요청하는 순서인 설계도 목록, 가운데는 빈 다섯 개의 의존 관계, 오른쪽은 완성된 빈이 들어가는 싱글턴 저장소. 화살표는 위의 빈이 아래의 빈을 필요로 한다는 뜻. 지금 단계: ${frame.title}. 완성된 빈: ${readyNames || '없음'}.`}
        >
          {/* 왼쪽: 설계도 목록 */}
          <text className="bl-head" x={LIST_X} y="24">
            설계도 목록
          </text>
          <text className="bl-sub" x={LIST_X} y="42">
            컨테이너가 요청하는 순서
          </text>
          {run.order.map((id, i) => {
            const state = listState(id, i);
            return (
              <g
                key={id}
                className="bl-slot bl-slot--pick"
                data-state={state}
                role="button"
                tabIndex={0}
                aria-label={`${BEAN_LABEL[id]}를 목록 맨 앞으로 옮겨 가장 먼저 요청하기`}
                transform={`translate(${LIST_X} ${slotY(i)})`}
                onClick={() => moveToFront(id)}
                onKeyDown={(event) => onSlotKey(event, id)}
              >
                <rect width={SLOT_W} height={SLOT_H} rx="8" />
                <text className="bl-slot__no" x="9" y={SLOT_H / 2} dominantBaseline="central">
                  {i + 1}
                </text>
                <text x="24" y={SLOT_H / 2} dominantBaseline="central">
                  {BEAN_LABEL[id]}
                </text>
                {(state === 'done' || state === 'failed') && (
                  <text className="bl-slot__mark" x={SLOT_W - 8} y={SLOT_H / 2} textAnchor="end" dominantBaseline="central">
                    {state === 'done' ? '✓' : '✕'}
                  </text>
                )}
              </g>
            );
          })}
          <text className="bl-sub" x={LIST_X} y={slotY(5) + 10}>
            칸을 누르면 그 빈을
          </text>
          <text className="bl-sub" x={LIST_X} y={slotY(5) + 26}>
            맨 먼저 요청합니다
          </text>

          {/* 가운데: 의존 관계 */}
          <g className="bl-links" data-off={!scanned || undefined}>
            {run.links.map((link) => {
              const key = linkKey(link.from, link.to);
              const wire = WIRES[key];
              if (!wire) return null;
              const state = frame.links[key] ?? 'idle';
              return (
                <g key={key} className="bl-link" data-state={state}>
                  <path className="bl-link__line" d={wire.line} />
                  <path className="bl-link__head" d={wire.head} />
                  <text className="bl-link__label" x={wire.label[0]} y={wire.label[1]} dominantBaseline="central">
                    {linkText(link, state)}
                  </text>
                </g>
              );
            })}
          </g>
          {BEAN_IDS.map((id) => (
            <Bean key={id} id={id} view={frame.beans[id]} active={frame.active === id} />
          ))}

          {/* 오른쪽: 싱글턴 저장소 */}
          <text className="bl-head" x={STORE_X} y="24">
            싱글턴 저장소
          </text>
          <text className="bl-sub" x={STORE_X} y="42">
            완성된 순서
          </text>
          {BEAN_IDS.map((_, i) => {
            const id = frame.ready[i];
            const fresh = id !== undefined && i === frame.ready.length - 1 && frame.active === id;
            return (
              <g
                key={i}
                className="bl-slot"
                data-state={id === undefined ? 'empty' : fresh ? 'fresh' : 'stored'}
                transform={`translate(${STORE_X} ${slotY(i)})`}
              >
                <rect width={SLOT_W} height={SLOT_H} rx="8" />
                <text className="bl-slot__no" x="9" y={SLOT_H / 2} dominantBaseline="central">
                  {i + 1}
                </text>
                {id !== undefined && (
                  <text x="24" y={SLOT_H / 2} dominantBaseline="central">
                    {BEAN_LABEL[id]}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="viz-panel viz-step bl-step" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step__head">
          <span className="viz-chip bl-chip" data-tone={tone}>
            {frame.chip}
          </span>
          <p className="viz-step__title">{frame.title}</p>
        </div>
        <p className="viz-step__body">{frame.note}</p>
      </div>

      <StepControls stepper={stepper} variant="slider" />
    </div>
  );
}
