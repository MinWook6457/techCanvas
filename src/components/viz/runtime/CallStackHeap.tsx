import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import {
  CALLEE,
  CAPACITIES,
  FIXED_CELLS,
  METHODS,
  NODE_SOURCE,
  N_MAX,
  N_MIN,
  SOURCE,
  frameCells,
  mainLine,
  show,
  simulate,
  type FnKey,
  type FrameSnap,
  type ObjSnap,
  type Snapshot,
  type Val,
} from './frameSim';
import './CallStackHeap.css';

/**
 * 함수와 n, 스택 크기를 고르면 스레드 하나의 JVM 스택에 프레임이 쌓이고 빠지는 모습과
 * 힙의 객체, 그 객체를 가리키는 화살표가 바뀐다. 스택이 모자라면 StackOverflowError.
 * 실행과 계산은 전부 frameSim.ts 에 있다.
 */

const FNS: { key: FnKey; label: string }[] = [
  { key: 'fact', label: '재귀 팩토리얼' },
  { key: 'loop', label: '반복문' },
  { key: 'build', label: '재귀로 리스트' },
];

/* ---- 장면 배치 (SVG 좌표) ---- */

const VW = 740;
const CELL = 2.8;
const MAX_CAP = CAPACITIES[CAPACITIES.length - 1];
const TOP = 40;
const HEADROOM = 46;
const BASE = TOP + HEADROOM + MAX_CAP * CELL;
const VH = Math.ceil(BASE + 30);

const SX = 16;
const SW = 400;
const SR = SX + SW;
const LABEL_X = SX + 10;
const OPERAND_X = SX + 114;
const LOCALS_X = SX + 200;

const OBJ_W = 136;
const OBJ_H = 26;
const COL_A = 456;
const COL_B = 600;
/** Node 상자의 칸 경계: [N3 | value 3 | next ●] */
const SEP1 = 32;
const SEP2 = 92;

const CHIP_H = 18;
/** JetBrains Mono 는 글자 폭이 0.6em */
const mono = (s: string, px: number) => s.length * px * 0.6;

const yOf = (cellsFromBottom: number) => BASE - cellsFromBottom * CELL;

function objPos(o: ObjSnap) {
  const x = o.kind === 'array' || o.depth % 2 === 1 ? COL_A : COL_B;
  return { x, y: yOf(o.row) };
}

interface Chip {
  x: number;
  w: number;
  name?: string;
  text: string;
  isRef: boolean;
  value: Val | null;
}

function layoutOperand(f: FrameSnap, heap: ObjSnap[]): Chip[] {
  let x = OPERAND_X;
  return f.stack.map((v) => {
    const text = show(v, heap);
    const w = mono(text, 11.5) + 10;
    const c = { x, w, text, isRef: v.t === 'ref', value: v };
    x += w + 4;
    return c;
  });
}

function layoutLocals(f: FrameSnap, heap: ObjSnap[]): Chip[] {
  let x = LOCALS_X;
  return f.locals.map((v, i) => {
    const name = f.localNames[i]!;
    const isRef = v?.t === 'ref';
    const text = isRef ? '' : show(v, heap);
    const w = mono(name, 11) + 5 + (isRef ? 10 : mono(text, 11.5)) + 10;
    const c = { x, w, name, text, isRef, value: v };
    x += w + 5;
    return c;
  });
}

/** 지역 변수의 점에서 프레임 오른쪽 끝까지 가로로 나간 뒤 객체의 왼쪽 가운데로 휘어 들어간다 */
const refPath = (dx: number, dy: number, x: number, y: number) => {
  const k = Math.max(14, (x - SR) * 0.5);
  return `M${dx} ${dy} H${SR} C${SR + k} ${dy} ${x - k} ${y} ${x} ${y}`;
};

function describe(s: Snapshot): string {
  if (s.frames.length === 0) return '스택이 비었다. 스레드가 끝났다.';
  const frames = s.frames.map((f) => f.label).join(', ');
  const garbage = s.heap.filter((o) => o.garbage).map((o) => o.label);
  const live = s.heap.filter((o) => !o.garbage).map((o) => o.label);
  return `스택 아래부터 ${frames}. 맨 위 프레임이 지금 실행 중이다. 힙: ${live.join(', ') || '없음'}${garbage.length ? `. 아무도 가리키지 않는 객체: ${garbage.join(', ')}` : ''}.`;
}

/* ---- 그림 ---- */

interface Props {
  initialFn?: FnKey;
  initialN?: number;
  /** 64, 104, 144 가운데 하나 */
  initialCapacity?: number;
  autoPlay?: boolean;
}

export default function CallStackHeap({ initialFn = 'fact', initialN = 5, initialCapacity = 104, autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [fn, setFn] = useState<FnKey>(initialFn);
  const [n, setN] = useState(initialN);
  const [capacity, setCapacity] = useState(initialCapacity);
  const trace = useMemo(() => simulate(fn, n, capacity), [fn, n, capacity]);
  const stepper = useStepper(trace.snaps.length, { interval: 1100 });
  useAutoStart(rootRef, stepper.restart, autoPlay);

  // 고른 값이 바뀌면 가장 깊은 장면(넘쳤으면 넘친 장면)을 먼저 보여 준다.
  // 처음 그릴 때도 같아서, 자동 재생을 하지 않는 경우에는 이 장면에 머문다.
  useEffect(() => {
    stepper.goTo(trace.focus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trace]);

  const s = trace.snaps[stepper.step]!;
  const callee = CALLEE[fn];
  const capTop = yOf(capacity);
  const garbageCount = s.heap.filter((o) => o.garbage).length;
  const nodes = s.heap.filter((o) => o.kind === 'node');
  const topIndex = s.frames.length - 1;

  const chipKind = s.kind === 'overflow' || s.kind === 'unwind' || s.kind === 'dead' ? 'error' : undefined;

  return (
    <div className="viz sh" ref={rootRef}>
      <div className="viz-toolbar sh-toolbar">
        <div className="viz-seg" role="group" aria-label="실행할 함수">
          {FNS.map((f) => (
            <button key={f.key} type="button" aria-pressed={fn === f.key} onClick={() => setFn(f.key)}>
              {f.label}
            </button>
          ))}
        </div>
        <label className="viz-field sh-n">
          n
          <input
            className="viz-range"
            type="range"
            min={N_MIN}
            max={N_MAX}
            value={n}
            onChange={(e) => setN(Number(e.target.value))}
            aria-label={`n, 지금 ${n}`}
          />
          <output>{n}</output>
        </label>
        <div className="sh-cap">
          <span>스택 크기</span>
          <div className="viz-seg" role="group" aria-label="스택 크기">
            {CAPACITIES.map((c) => (
              <button key={c} type="button" aria-pressed={capacity === c} onClick={() => setCapacity(c)}>
                {c}칸
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="sh-src">
        <pre className="sh-code" aria-label="실행하는 코드">
          {fn === 'build' ? `${NODE_SOURCE.join('\n')}\n\n` : ''}
          {SOURCE[fn].join('\n')}
          {'\n\n'}
          <span className="sh-code__main">{`// main 안에서\n${mainLine(fn, n)}`}</span>
        </pre>
        <dl className="sh-sizes">
          <div>
            <dt>{callee} 프레임</dt>
            <dd>
              <b>{frameCells(callee)}칸</b> = 고정 {FIXED_CELLS} + 지역 변수 {METHODS[callee].maxLocals} + 피연산자 스택 {METHODS[callee].maxStack}
            </dd>
          </div>
          <div>
            <dt>main 프레임</dt>
            <dd>
              <b>{frameCells('main')}칸</b> = 고정 {FIXED_CELLS} + 지역 변수 {METHODS.main.maxLocals} + 피연산자 스택 {METHODS.main.maxStack}
            </dd>
          </div>
          <div>
            <dt>이 설정의 결과</dt>
            <dd>
              {trace.overflow ? (
                <strong className="sh-bad">✗ StackOverflowError</strong>
              ) : (
                <strong className="sh-good">✓ 끝까지 실행</strong>
              )}
              <span>
                {' '}
                최대 프레임 {trace.maxFrames}개, {trace.maxUsed}/{capacity}칸
              </span>
            </dd>
          </div>
        </dl>
      </div>

      <div className="viz-stage viz-stage--scroll sh-stage">
        <svg className="sh-svg" viewBox={`0 0 ${VW} ${VH}`} role="img" aria-label={describe(s)}>
          <defs>
            <marker id="sh-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 L10 5 L0 10 z" className="sh-arrowhead" />
            </marker>
            <marker id="sh-arrow-faint" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 L10 5 L0 10 z" className="sh-arrowhead sh-arrowhead--faint" />
            </marker>
          </defs>

          {/* 제목과 열 이름 */}
          <text className="sh-title" x={SX} y={16}>
            JVM 스택 · 스레드 main
          </text>
          <text className="sh-usage" x={SR} y={16} textAnchor="end" data-full={s.kind === 'overflow' || undefined}>
            {s.used}/{capacity}칸
          </text>
          <text className="sh-colhead" x={LABEL_X} y={33}>
            메서드
          </text>
          <text className="sh-colhead" x={OPERAND_X} y={33}>
            피연산자 스택
          </text>
          <text className="sh-colhead" x={LOCALS_X} y={33}>
            지역 변수
          </text>
          <text className="sh-title" x={COL_A} y={16}>
            힙 · 모든 스레드가 함께 쓴다
          </text>

          {/* 스택 한도 */}
          <rect className="sh-cap-box" x={SX} y={capTop} width={SW} height={BASE - capTop} rx="8" />
          <line className="sh-cap-line" x1={SX - 6} x2={SR + 6} y1={capTop} y2={capTop} />

          {/* 프레임 */}
          {s.frames.map((f, i) => {
            const top = yOf(f.bottom + f.cells);
            const h = f.cells * CELL;
            const yc = top + h / 2;
            const ops = layoutOperand(f, s.heap);
            const locs = layoutLocals(f, s.heap);
            const current = i === topIndex;
            return (
              <g
                key={`${i}-${f.label}`}
                className="sh-frame"
                data-current={current || undefined}
                data-unwinding={(current && s.unwinding) || undefined}
              >
                <rect x={SX + 3} y={top + 1} width={SW - 6} height={h - 2} rx="6" />
                <text className="sh-frame__label" x={LABEL_X} y={yc} dominantBaseline="central">
                  {f.label}
                </text>
                {ops.map((c, k) => (
                  <g key={`o${k}`} className="sh-chip" data-ref={c.isRef || undefined}>
                    <rect x={c.x} y={yc - CHIP_H / 2} width={c.w} height={CHIP_H} rx="4" />
                    <text x={c.x + c.w / 2} y={yc} textAnchor="middle" dominantBaseline="central">
                      {c.text}
                    </text>
                  </g>
                ))}
                {locs.map((c, k) => (
                  <g key={`l${k}`} className="sh-chip sh-chip--local" data-ref={c.isRef || undefined} data-empty={!c.value || undefined}>
                    <rect x={c.x} y={yc - CHIP_H / 2} width={c.w} height={CHIP_H} rx="4" />
                    <text x={c.x + 5} y={yc} dominantBaseline="central">
                      <tspan className="sh-chip__name">{c.name}</tspan>
                      {!c.isRef && <tspan dx="5">{c.text}</tspan>}
                    </text>
                    {c.isRef && <circle className="sh-dot" cx={c.x + c.w - 9} cy={yc} r="3.6" />}
                  </g>
                ))}
              </g>
            );
          })}

          {/* 들어가지 못한 프레임 */}
          {s.ghost && (
            <g className="sh-ghost">
              <rect x={SX + 3} y={yOf(s.ghost.bottom + s.ghost.cells) + 1} width={SW - 6} height={s.ghost.cells * CELL - 2} rx="6" />
              <text x={LABEL_X} y={yOf(s.ghost.bottom + s.ghost.cells / 2)} dominantBaseline="central">
                ✗ {s.ghost.label}: {s.ghost.cells}칸이 들어갈 자리가 없다
              </text>
            </g>
          )}

          {s.frames.length === 0 && (
            <text className="sh-empty" x={SX + SW / 2} y={BASE - 60} textAnchor="middle">
              스레드가 끝나 스택이 비었습니다
            </text>
          )}

          {/* 힙의 객체 */}
          {s.heap.map((o) => {
            const { x, y } = objPos(o);
            const top = y - OBJ_H / 2;
            return (
              <g key={o.id} className="sh-obj" data-garbage={o.garbage || undefined}>
                <rect x={x} y={top} width={OBJ_W} height={OBJ_H} rx="5" />
                {o.kind === 'array' ? (
                  <>
                    <text className="sh-obj__label" x={x + 8} y={y} dominantBaseline="central">
                      String[]
                    </text>
                    <text className="sh-obj__field" x={x + OBJ_W - 8} y={y} dominantBaseline="central" textAnchor="end">
                      length <tspan className="sh-obj__val">0</tspan>
                    </text>
                  </>
                ) : (
                  <>
                    <line className="sh-obj__sep" x1={x + SEP1} x2={x + SEP1} y1={top + 4} y2={top + OBJ_H - 4} />
                    <line className="sh-obj__sep" x1={x + SEP2} x2={x + SEP2} y1={top + 4} y2={top + OBJ_H - 4} />
                    <text className="sh-obj__label" x={x + SEP1 / 2} y={y} dominantBaseline="central" textAnchor="middle">
                      {o.label}
                    </text>
                    <text className="sh-obj__field" x={x + SEP1 + 6} y={y} dominantBaseline="central">
                      value <tspan className="sh-obj__val">{o.value}</tspan>
                    </text>
                    <text className="sh-obj__field" x={x + SEP2 + 4} y={y} dominantBaseline="central">
                      next
                    </text>
                    {o.next != null ? (
                      <circle className="sh-dot" cx={x + OBJ_W - 9} cy={y} r="3.6" />
                    ) : (
                      <text className="sh-obj__null" x={x + OBJ_W - 7} y={y} dominantBaseline="central" textAnchor="middle">
                        ∅
                      </text>
                    )}
                  </>
                )}
              </g>
            );
          })}

          {nodes.length === 0 && (
            <text className="sh-empty" x={COL_A + (COL_B + OBJ_W - COL_A) / 2} y={BASE - 220} textAnchor="middle">
              <tspan x={COL_A + (COL_B + OBJ_W - COL_A) / 2}>이 함수는 객체를 만들지 않습니다.</tspan>
              <tspan x={COL_A + (COL_B + OBJ_W - COL_A) / 2} dy="18">
                int 값은 프레임 안에 그대로 있습니다.
              </tspan>
            </text>
          )}

          {/* next 화살표 */}
          {nodes.map((o) => {
            if (o.next == null) return null;
            const t = s.heap.find((h) => h.id === o.next)!;
            const a = objPos(o);
            const b = objPos(t);
            const x1 = a.x + OBJ_W - 9;
            const y1 = a.y;
            const x2 = b.x === COL_A ? b.x + OBJ_W - 24 : b.x + 24;
            const y2 = b.y + OBJ_H / 2;
            const faint = o.garbage;
            return (
              <path
                key={`n${o.id}`}
                className="sh-ref sh-ref--next"
                data-faint={faint || undefined}
                d={`M${x1} ${y1} C${x1} ${y1 - 18} ${x2} ${y2 + 18} ${x2} ${y2}`}
                markerEnd={`url(#${faint ? 'sh-arrow-faint' : 'sh-arrow'})`}
              />
            );
          })}

          {/* 지역 변수의 참조 */}
          {s.frames.map((f, i) => {
            const top = yOf(f.bottom + f.cells);
            const yc = top + (f.cells * CELL) / 2;
            return layoutLocals(f, s.heap).map((c, k) => {
              if (!c.isRef || c.value?.t !== 'ref') return null;
              const target = s.heap.find((h) => h.id === (c.value as { id: number }).id)!;
              const dx = c.x + c.w - 9;
              const { x, y } = objPos(target);
              if (target.kind === 'array') {
                // main 의 args: 스택 아래로 돌아서 배열 밑으로
                const ax = x + 28;
                const below = BASE + 16;
                return (
                  <path
                    key={`r${i}-${k}`}
                    className="sh-ref"
                    d={`M${dx} ${yc} V${below - 6} Q${dx} ${below} ${dx + 6} ${below} H${ax - 6} Q${ax} ${below} ${ax} ${below - 6} V${y + OBJ_H / 2}`}
                    markerEnd="url(#sh-arrow)"
                  />
                );
              }
              return <path key={`r${i}-${k}`} className="sh-ref" d={refPath(dx, yc, x, y)} markerEnd="url(#sh-arrow)" />;
            });
          })}
        </svg>
      </div>

      <div className="viz-panel viz-step sh-panel" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step__head">
          <span className="viz-chip sh-chip-ins" data-kind={chipKind}>
            {s.ins}
          </span>
          <p className="viz-step__title">{s.title}</p>
        </div>
        <p className="viz-step__body">{s.body}</p>
        <dl className="viz-readout sh-readout">
          <div>
            <dt>프레임</dt>
            <dd>{s.frames.length}개</dd>
          </div>
          <div>
            <dt>스택 사용</dt>
            <dd>
              {s.used}/{capacity}칸
            </dd>
          </div>
          <div>
            <dt>힙 객체</dt>
            <dd>
              {s.heap.length}개{garbageCount ? ` (참조 없음 ${garbageCount})` : ''}
            </dd>
          </div>
        </dl>
        <ul className="viz-legend sh-legend" aria-label="그림 읽는 법">
          <li style={{ '--swatch': 'var(--accent)' } as CSSProperties}>
            <i />
            지금 실행 중인 프레임
          </li>
          <li style={{ '--swatch': 'var(--s1)' } as CSSProperties}>
            <i />
            참조(가리키는 화살표)
          </li>
          <li className="sh-legend__dashed">
            <i />
            아무도 가리키지 않는 객체
          </li>
        </ul>
      </div>

      <StepControls stepper={stepper} variant={trace.snaps.length > 14 ? 'slider' : 'dots'} labels={trace.snaps.map((x) => x.title)} />
    </div>
  );
}
