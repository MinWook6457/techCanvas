import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import {
  CALL_PATHS,
  INNER_RESULTS,
  OUTCOMES,
  PROPAGATIONS,
  PROPAGATION_GROUPS,
  PROPAGATION_LANES,
  PROPAGATION_MAX_STEPS,
  PROXY_GROUPS,
  PROXY_LANES,
  PROXY_MAX_STEPS,
  connIdsOf,
  propagationSteps,
  proxySteps,
  timeline,
  type CallPath,
  type ConnState,
  type InnerResult,
  type Lane,
  type LaneGroup,
  type Outcome,
  type Propagation,
  type Step,
  type Timeline,
} from './txScenarios';
import './TransactionalProxy.css';

/**
 * 호출이 프록시를 거쳐 진짜 객체와 DB로 가는 순서를 위에서 아래로 그리는 순서도.
 * 세로줄이 등장인물, 가로 화살표가 호출 하나다. 트랜잭션이 열려 있는 구간은 색 띠로 칠한다.
 * 내용과 계산은 txScenarios.ts 에 있고 여기서는 그리기만 한다.
 */

const W = 760;
/** 묶음 상자와 머리 상자의 자리 */
const GROUP_Y = 20;
const GROUP_H = 52;
const BOX_Y = 26;
const BOX_H = 40;
const LIFE_TOP = GROUP_Y + GROUP_H;
/** 첫 화살표의 높이 */
const TOP = LIFE_TOP + 26;
/** 그림 왼쪽 바깥(호출한 쪽)으로 나가는 화살표가 닿는 곳 */
const EDGE_X = 12;
/** 커넥션 줄 위에 그리는 띠의 반폭 */
const HALF_BAND = 8;
/** 트랜잭션 구간의 테두리가 첫 화살표 위, 마지막 화살표 아래로 벗어나는 거리. 화살표 글자가 테두리 안에 들어오게 잡았다 */
const FRAME_UP = 17;
const FRAME_DOWN = 9.5;

const arrowHead = (x: number, y: number, dir: number) =>
  `M${x - dir * 9} ${y - 4.5} L${x} ${y} L${x - dir * 9} ${y + 4.5}`;

function statusOf(conn: ConnState, used: boolean): { text: string; tone?: 'good' | 'bad'; mark?: string } {
  if (!used) return { text: '쓰지 않음' };
  switch (conn.status) {
    case 'idle':
      return { text: '없음' };
    case 'open':
      if (conn.suspended) return { text: '열림 (멈춰 있음)' };
      return { text: conn.rollbackOnly ? '열림 (rollback-only)' : '열림' };
    case 'committed':
      return { text: '커밋됨', tone: 'good', mark: '✓' };
    case 'rolledBack':
      return { text: '롤백됨', tone: 'bad', mark: '✕' };
  }
}

interface SequenceProps {
  lanes: Lane[];
  groups: LaneGroup[];
  steps: Step[];
  step: number;
  tl: Timeline;
  rowHeight: number;
  maxSteps: number;
  ariaLabel: string;
  /** 단계가 많은 그림은 넓은 화면에서 너무 커지지 않게 폭을 묶는다 */
  tall?: boolean;
}

function Sequence({ lanes, groups, steps, step, tl, rowHeight, maxSteps, ariaLabel, tall }: SequenceProps) {
  const laneOf = (id: string) => lanes.find((l) => l.id === id)!;
  const ordered = [...lanes].sort((a, b) => a.x - b.x);
  const conns = lanes.filter((l) => l.kind === 'conn');
  const toneOf = (conn: string) => (conns.findIndex((c) => c.id === conn) === 0 ? 'a' : 'b');
  const rowY = (i: number) => TOP + i * rowHeight;
  const height = TOP + (maxSteps - 1) * rowHeight + 24;

  const current = steps[step]!;
  const snap = tl.snapshots[step]!;
  const used = new Set(steps.flatMap((s) => [s.from, s.to]));
  const active = new Set([current.from, current.to]);

  /** 화살표의 양 끝과 글자 자리 */
  const geometry = (s: Step) => {
    const from = s.from ? laneOf(s.from) : null;
    const to = s.to ? laneOf(s.to) : null;
    const x1 = from ? from.x : EDGE_X;
    const dir = (to ? to.x : EDGE_X) >= x1 ? 1 : -1;
    const x2 = to ? to.x - dir * (to.kind === 'conn' ? HALF_BAND + 3 : 2) : EDGE_X;
    if (!from || !to) return { x1, x2, dir, labelX: EDGE_X + 6, anchor: 'start' as const };
    // 여러 줄을 건너가는 화살표는 글자를 첫 칸에 둔다. 가운데에 두면 다른 줄 위에 얹힌다.
    const next = ordered[ordered.indexOf(from) + dir] ?? to;
    const stop = next.id === to.id ? x2 : next.x;
    return { x1, x2, dir, labelX: (x1 + stop) / 2, anchor: 'middle' as const };
  };

  const seen = steps.slice(0, step + 1);
  const spans = tl.spans.filter((s) => s.start <= step);
  const live = current.from !== current.to ? geometry(current) : null;

  const durable = snap.durable.length ? snap.durable.join(', ') : '없음';
  const state = conns
    .map((c) => `${c.label}의 트랜잭션 ${statusOf(snap.conns[c.id]!, used.has(c.id)).text}`)
    .join(', ');

  return (
    <svg
      className={tall ? 'tx-svg tx-svg--tall' : 'tx-svg'}
      viewBox={`0 0 ${W} ${height}`}
      role="img"
      aria-label={`${ariaLabel} 지금은 ${steps.length}단계 가운데 ${step + 1}단계: ${current.title}. ${state}. DB에 확정된 변경: ${durable}.`}
    >
      {groups.map((g) => {
        const a = laneOf(g.from);
        const b = laneOf(g.to);
        const x = a.x - a.w / 2 - 6;
        const right = b.x + b.w / 2 + 6;
        return (
          <g key={g.label} className="tx-group">
            <rect x={x} y={GROUP_Y} width={right - x} height={GROUP_H} rx="13" />
            <text x={(x + right) / 2} y={GROUP_Y - 6} textAnchor="middle">
              {g.label}
            </text>
          </g>
        );
      })}

      {/* 트랜잭션이 열려 있는 구간: 연 프록시부터 오른쪽 끝까지 칠한다 */}
      {spans.map((span) => {
        const until = span.end === null ? step : Math.min(span.end, step);
        const x = laneOf(span.by).x - 18;
        const y = rowY(span.start) - FRAME_UP;
        const h = rowY(until) + FRAME_DOWN - y;
        return (
          <g key={`${span.kind}-${span.conn}-${span.start}`} className="tx-frame" data-kind={span.kind} data-tone={toneOf(span.conn)}>
            <rect
              x={x}
              y={y}
              width={W - 10 - span.depth * 8 - x}
              height={h}
              rx="11"
              style={{ height: `${h}px` } as CSSProperties}
            />
          </g>
        );
      })}

      <rect
        className="tx-row"
        x="4"
        y={-rowHeight / 2}
        width={W - 8}
        height={rowHeight}
        rx="9"
        style={{ transform: `translateY(${rowY(step)}px)` } as CSSProperties}
      />

      {lanes.map((lane) => (
        <g
          key={lane.id}
          className="tx-lane"
          data-kind={lane.kind}
          data-active={active.has(lane.id) || undefined}
          data-idle={!used.has(lane.id) || undefined}
        >
          <line x1={lane.x} y1={LIFE_TOP} x2={lane.x} y2={height - 8} />
          <rect x={lane.x - lane.w / 2} y={BOX_Y} width={lane.w} height={BOX_H} rx="10" />
          <text className="tx-lane__label" x={lane.x} y={BOX_Y + 17} textAnchor="middle">
            {lane.label}
          </text>
          <text className="tx-lane__sub" x={lane.x} y={BOX_Y + 32} textAnchor="middle">
            {lane.sub}
          </text>
        </g>
      ))}

      {/* 커넥션 줄 위의 띠: 진짜 트랜잭션 하나가 살아 있는 동안 */}
      {spans
        .filter((span) => span.kind === 'physical')
        .map((span) => {
          const lane = laneOf(span.conn);
          const ended = span.end !== null && step >= span.end;
          const until = ended ? span.end! : step;
          const y = rowY(span.start) - 8;
          const h = rowY(until) + 7 - y;
          const pause = span.suspended && step >= span.suspended[0] ? span.suspended : null;
          const marked = span.markedAt !== null && step >= span.markedAt ? span.markedAt : null;
          return (
            <g
              key={`${span.conn}-${span.start}`}
              className="tx-band"
              data-tone={toneOf(span.conn)}
              data-outcome={ended ? span.outcome! : undefined}
            >
              <rect
                className="tx-band__body"
                x={lane.x - HALF_BAND}
                y={y}
                width={HALF_BAND * 2}
                height={h}
                rx="5"
                style={{ height: `${h}px` } as CSSProperties}
              />
              {pause && (
                <>
                  <rect
                    className="tx-band__pause"
                    x={lane.x - HALF_BAND + 1.5}
                    y={rowY(pause[0]) - 6}
                    width={HALF_BAND * 2 - 3}
                    height={rowY(Math.min(pause[1], step)) - rowY(pause[0]) + 12}
                    rx="3.5"
                  />
                  <text className="tx-band__note" x={lane.x + HALF_BAND + 5} y={rowY(pause[0] + 1) + 4}>
                    멈춤
                  </text>
                </>
              )}
              {marked !== null && (
                <>
                  <rect
                    className="tx-band__doomed"
                    x={lane.x - HALF_BAND - 3}
                    y={rowY(marked) - 8}
                    width={HALF_BAND * 2 + 6}
                    height={rowY(until) - rowY(marked) + 15}
                    rx="6"
                  />
                  <text className="tx-band__note" data-tone="bad" x={lane.x + HALF_BAND + 7} y={rowY(marked) + 4}>
                    rollback-only
                  </text>
                </>
              )}
              {ended && (
                <text className="tx-outcome" x={lane.x + HALF_BAND + 6} y={rowY(span.end!) + 4.5}>
                  <tspan className="tx-glyph" data-tone={span.outcome === 'committed' ? 'good' : 'bad'}>
                    {span.outcome === 'committed' ? '✓' : '✕'}
                  </tspan>
                  {span.outcome === 'committed' ? ' 커밋' : ' 롤백'}
                </text>
              )}
            </g>
          );
        })}

      {seen.map((s, i) => {
        const y = rowY(i);
        const now = i === step || undefined;
        if (s.from !== null && s.from === s.to) {
          // 자기 자신을 부르는 호출: 줄 오른쪽으로 나갔다가 되돌아온다
          const x = laneOf(s.from).x;
          return (
            <g key={i} className="tx-arrow" data-kind={s.kind} data-now={now}>
              <path className="tx-arrow__line" d={`M${x} ${y - 9} H${x + 38} V${y + 5} H${x + 9}`} />
              <path className="tx-arrow__head" d={`${arrowHead(x + 3, y + 5, -1)} Z`} />
              <text x={x + 48} y={y + 2}>
                {s.label}
              </text>
            </g>
          );
        }
        const { x1, x2, dir, labelX, anchor } = geometry(s);
        const open = s.kind === 'return' || s.kind === 'throw';
        return (
          <g key={i} className="tx-arrow" data-kind={s.kind} data-now={now}>
            <line className="tx-arrow__line" x1={x1} y1={y} x2={open ? x2 : x2 - dir * 6} y2={y} />
            <path
              className="tx-arrow__head"
              data-open={open || undefined}
              d={open ? arrowHead(x2, y, dir) : `${arrowHead(x2, y, dir)} Z`}
            />
            <text x={labelX} y={y - (tall ? 5.5 : 6)} textAnchor={anchor}>
              {s.label}
            </text>
          </g>
        );
      })}

      {/* 프록시를 거치지 않고 지나친 자리 */}
      {seen.map((s, i) => {
        if (!s.skips) return null;
        const x = laneOf(s.skips).x;
        const y = rowY(i);
        return (
          <g key={`skip-${i}`} className="tx-skip">
            <circle cx={x} cy={y} r="8.5" />
            <path d={`M${x - 3.5} ${y - 3.5} L${x + 3.5} ${y + 3.5} M${x + 3.5} ${y - 3.5} L${x - 3.5} ${y + 3.5}`} />
            <text x={x - 15} y={y + 4} textAnchor="end">
              거치지 않음
            </text>
          </g>
        );
      })}

      {/* SQL 이 실행된 자리. 미확정은 빈 점, 확정은 채운 점, 롤백으로 사라진 것은 가위표 */}
      {tl.writes
        .filter((w) => w.step <= step)
        .map((w) => {
          const x = laneOf(w.conn).x;
          const y = rowY(w.step);
          const state = step >= w.settledAt ? (w.kept ? 'kept' : 'gone') : 'pending';
          return (
            <g key={`write-${w.step}`} className="tx-write" data-state={state}>
              <circle cx={x} cy={y} r="4.5" />
              {state === 'gone' && (
                <path d={`M${x - 2} ${y - 2} L${x + 2} ${y + 2} M${x + 2} ${y - 2} L${x - 2} ${y + 2}`} />
              )}
              {w.auto && (
                <text x={x + 12} y={y + 4}>
                  즉시 확정
                </text>
              )}
            </g>
          );
        })}

      {live && (
        <circle
          key={`pulse-${step}-${current.label}`}
          className="tx-pulse"
          data-kind={current.kind}
          r="5"
          style={{ '--fx': `${live.x1}px`, '--tx': `${live.x2}px`, '--y': `${rowY(step)}px` } as CSSProperties}
        />
      )}
    </svg>
  );
}

interface BoardProps {
  lanes: Lane[];
  groups: LaneGroup[];
  steps: Step[];
  maxSteps: number;
  rowHeight: number;
  autoPlay: boolean;
  ariaLabel: string;
  tall?: boolean;
  /** 조작부. 선택을 바꾼 뒤 처음부터 다시 재생하려면 넘겨받은 replay 를 부른다 */
  toolbar: (replay: () => void) => ReactNode;
}

function Board({ lanes, groups, steps, maxSteps, rowHeight, autoPlay, ariaLabel, tall, toolbar }: BoardProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stepper = useStepper(steps.length, { interval: 4400 });
  useAutoStart(rootRef, stepper.restart, autoPlay);

  const tl = useMemo(() => timeline(steps, connIdsOf(lanes)), [steps, lanes]);
  const current = steps[stepper.step]!;
  const snap = tl.snapshots[stepper.step]!;
  const conns = lanes.filter((l) => l.kind === 'conn');
  const used = new Set(steps.flatMap((s) => [s.from, s.to]));
  const pending = Object.values(snap.conns).flatMap((c) => c.pending);

  return (
    <div className="viz tx" ref={rootRef}>
      <div className="viz-toolbar">{toolbar(stepper.restart)}</div>

      <div className="viz-stage viz-stage--scroll">
        <Sequence
          lanes={lanes}
          groups={groups}
          steps={steps}
          step={stepper.step}
          tl={tl}
          rowHeight={rowHeight}
          maxSteps={maxSteps}
          ariaLabel={ariaLabel}
          tall={tall}
        />
      </div>

      <div className="viz-panel viz-step tx-panel" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step__head">
          <span className="viz-chip">{current.chip}</span>
          <p className="viz-step__title">{current.title}</p>
        </div>
        <p className="viz-step__body">{current.body}</p>
        <dl className="viz-readout tx-ledger">
          {conns.map((lane) => {
            const status = statusOf(snap.conns[lane.id]!, used.has(lane.id));
            return (
              <div key={lane.id}>
                <dt>{conns.length > 1 ? `${lane.label}의 트랜잭션` : '트랜잭션'}</dt>
                <dd>
                  {status.mark && (
                    <span className="tx-glyph" data-tone={status.tone}>
                      {status.mark}{' '}
                    </span>
                  )}
                  {status.text}
                </dd>
              </div>
            );
          })}
          <div>
            <dt>실행됐지만 미확정</dt>
            <dd>{pending.length ? pending.join(', ') : '없음'}</dd>
          </div>
          <div>
            <dt>DB에 확정된 변경</dt>
            <dd>{snap.durable.length ? snap.durable.join(', ') : '없음'}</dd>
          </div>
        </dl>
      </div>

      <StepControls stepper={stepper} labels={steps.map((s) => s.title)} />
    </div>
  );
}

/** 화살표 모양의 뜻 */
function ArrowLegend() {
  return (
    <>
      {(
        [
          ['call', '호출'],
          ['return', '반환'],
          ['throw', '예외'],
        ] as const
      ).map(([kind, label]) => (
        <li key={kind} data-kind={kind}>
          <svg viewBox="0 0 26 10" aria-hidden="true">
            <line x1="1" y1="5" x2="24" y2="5" />
          </svg>
          {label}
        </li>
      ))}
    </>
  );
}

function ProxyBoard({ autoPlay }: { autoPlay: boolean }) {
  const [path, setPath] = useState<CallPath>('outside');
  const [outcome, setOutcome] = useState<Outcome>('ok');
  const steps = useMemo(() => proxySteps(path, outcome), [path, outcome]);

  return (
    <Board
      lanes={PROXY_LANES}
      groups={PROXY_GROUPS}
      steps={steps}
      maxSteps={PROXY_MAX_STEPS}
      rowHeight={30}
      autoPlay={autoPlay}
      ariaLabel="컨트롤러, 프록시, 진짜 객체, DB 커넥션 사이를 오가는 호출을 위에서 아래로 시간 순서대로 그린 순서도."
      toolbar={(replay) => (
        <>
          <div className="viz-field">
            <span>호출</span>
            <div className="viz-seg" role="group" aria-label="호출이 들어오는 길">
              {CALL_PATHS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={path === p.id}
                  onClick={() => {
                    setPath(p.id);
                    replay();
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div className="viz-field">
            <span>place()의 결과</span>
            <div className="viz-seg" role="group" aria-label="place() 메서드가 끝나는 방식">
              {OUTCOMES.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={outcome === o.id}
                  onClick={() => {
                    setOutcome(o.id);
                    replay();
                  }}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <ul className="viz-legend tx-legend" aria-label="그림 기호의 뜻">
            <li>
              <i style={{ '--swatch': 'var(--s2)' } as CSSProperties} />
              트랜잭션이 열려 있는 구간
            </li>
            <ArrowLegend />
          </ul>
        </>
      )}
    />
  );
}

function PropagationBoard({ autoPlay }: { autoPlay: boolean }) {
  const [propagation, setPropagation] = useState<Propagation>('required');
  const [inner, setInner] = useState<InnerResult>('caught');
  const steps = useMemo(() => propagationSteps(propagation, inner), [propagation, inner]);

  return (
    <Board
      lanes={PROPAGATION_LANES}
      groups={PROPAGATION_GROUPS}
      steps={steps}
      maxSteps={PROPAGATION_MAX_STEPS}
      rowHeight={26}
      autoPlay={autoPlay}
      tall
      ariaLabel="OrderService의 place()가 PaymentService의 pay()를 부를 때 두 빈의 프록시와 커넥션 두 개 사이를 오가는 호출을 위에서 아래로 그린 순서도."
      toolbar={(replay) => (
        <>
          <div className="viz-field">
            <span>pay()의 전파 속성</span>
            <div className="viz-seg" role="group" aria-label="pay()에 붙은 전파 속성">
              {PROPAGATIONS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={propagation === p.id}
                  onClick={() => {
                    setPropagation(p.id);
                    replay();
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div className="viz-field">
            <span>결과</span>
            <div className="viz-seg" role="group" aria-label="pay()의 결과">
              {INNER_RESULTS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={inner === r.id}
                  onClick={() => {
                    setInner(r.id);
                    replay();
                  }}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
          <ul className="viz-legend tx-legend" aria-label="그림 기호의 뜻">
            <li>
              <i style={{ '--swatch': 'var(--s2)' } as CSSProperties} />
              커넥션 1의 트랜잭션
            </li>
            <li>
              <i style={{ '--swatch': 'var(--s3)' } as CSSProperties} />
              커넥션 2의 트랜잭션
            </li>
            <li>
              <i data-outline style={{ '--swatch': 'var(--s2)' } as CSSProperties} />
              참여한 메서드의 범위
            </li>
          </ul>
        </>
      )}
    />
  );
}

interface Props {
  /** proxy: 호출이 프록시를 거치는가. propagation: 트랜잭션 안에서 다른 빈을 부를 때 */
  board?: 'proxy' | 'propagation';
  autoPlay?: boolean;
}

export default function TransactionalProxy({ board = 'proxy', autoPlay = true }: Props) {
  return board === 'propagation' ? <PropagationBoard autoPlay={autoPlay} /> : <ProxyBoard autoPlay={autoPlay} />;
}
