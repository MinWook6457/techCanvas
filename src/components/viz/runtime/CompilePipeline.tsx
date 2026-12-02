import { useMemo, useRef, useState, type CSSProperties } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import {
  STAGE_NAME,
  STAGES,
  compile,
  run,
  type CompileResult,
  type Diagnostic,
  type Node,
  type Stage,
} from './miniJavac';
import './CompilePipeline.css';

/**
 * 식 한 줄을 고쳐 쓰면 토큰, 구문 트리, 바이트코드가 그 자리에서 다시 만들어진다.
 * 컴파일이 끝까지 가면 만들어진 바이트코드를 피연산자 스택 위에서 한 명령씩 실행한다.
 * 계산은 전부 miniJavac.ts 에 있다.
 */

const ARGS = { a: 7, b: 3 };

const PRESETS: { label: string; src: string }[] = [
  { label: '기본', src: '(a + 2) * b - 3' },
  { label: '상수 접기', src: 'a + 2 * 3' },
  { label: '안 접히는 상수', src: 'a + 2 + 3' },
  { label: '실행 중 예외', src: 'a / (b - 3)' },
  { label: '잘못된 글자', src: 'a # 2' },
  { label: '괄호 빠짐', src: '(a + 2 * b' },
  { label: '없는 이름', src: 'c + 1' },
  { label: '소수', src: 'a + 2.5' },
];

const TOKEN_KIND_NAME = { name: '이름', int: '숫자', double: '숫자', op: '연산자', paren: '괄호' } as const;

/* ---- 트리 배치 ---- */

const NODE_H = 30;
const ROW = 62;
const GAP = 12;
const PAD = 18;

const textWidth = (s: string) => [...s].reduce((w, ch) => w + (ch.charCodeAt(0) < 128 ? 8.4 : 14), 0);

function labelOf(n: Node): string {
  switch (n.kind) {
    case 'name':
      return n.name;
    case 'int':
    case 'double':
      return n.text;
    default:
      return n.op;
  }
}

interface Placed {
  node: Node;
  x: number;
  y: number;
  w: number;
  parent: Placed | null;
}

/** 중위 순서대로 왼쪽부터 놓는다. 그래서 노드를 왼쪽부터 읽으면 쓴 식의 순서가 된다. */
function layout(ast: Node) {
  const items: Placed[] = [];
  let cursor = PAD;
  let depthMax = 0;
  const place = (n: Node, depth: number, parent: Placed | null): void => {
    depthMax = Math.max(depthMax, depth);
    const self: Placed = { node: n, x: 0, y: PAD + depth * ROW + NODE_H / 2, w: Math.max(32, textWidth(labelOf(n)) + 20), parent };
    const put = () => {
      self.x = cursor + self.w / 2;
      cursor += self.w + GAP;
      items.push(self);
    };
    if (n.kind === 'binary') {
      place(n.left, depth + 1, self);
      put();
      place(n.right, depth + 1, self);
    } else if (n.kind === 'unary') {
      put();
      place(n.operand, depth + 1, self);
    } else {
      put();
    }
  };
  place(ast, 0, null);
  return { items, width: cursor - GAP + PAD, height: PAD * 2 + depthMax * ROW + NODE_H + 16 };
}

/** 접힌 부분 식을 사람이 읽을 모양으로 되돌린다 */
const PREC = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2 } as const;
function print(n: Node, outer = 0, right = false): string {
  if (n.kind === 'binary') {
    const p = PREC[n.op];
    const s = `${print(n.left, p)} ${n.op} ${print(n.right, p, true)}`;
    return p < outer || (right && p === outer) ? `(${s})` : s;
  }
  if (n.kind === 'unary') return `${n.op}${print(n.operand, 3)}`;
  return labelOf(n);
}

function foldedRoots(ast: Node | null, r: CompileResult): Node[] {
  const out: Node[] = [];
  const walk = (n: Node) => {
    const i = r.info[n.id];
    if (i?.constant !== undefined && !i.foldedAway && n.kind !== 'int') {
      out.push(n);
      return;
    }
    if (n.kind === 'unary') walk(n.operand);
    if (n.kind === 'binary') {
      walk(n.left);
      walk(n.right);
    }
  };
  if (ast) walk(ast);
  return out;
}

/* ---- 오류 설명 ---- */

function explain(d: Diagnostic, r: CompileResult, src: string): { title: string; body: string } {
  if (d.outOfScope) return { title: '이 그림이 다루지 않는 입력', body: `${d.message} javac에서는 다르게 처리됩니다.` };
  const m = d.message;
  if (m.startsWith('illegal character')) {
    return {
      title: '글자를 토큰으로 묶지 못했다',
      body: `어휘 분석기는 글자를 왼쪽부터 읽어 이름, 숫자, 연산자 같은 토큰으로 묶습니다. '${src[d.pos]}'는 Java의 어떤 토큰도 시작할 수 없는 글자라서 여기서 멈춥니다. 구문 분석은 시작하지도 않습니다.`,
    };
  }
  if (m === 'illegal start of expression') {
    return {
      title: '식이 와야 할 자리에 다른 것이 왔다',
      body: '토큰은 다 만들어졌습니다. 구문 분석기는 문법을 따라 토큰을 트리로 엮는데, 이 자리에는 이름이나 숫자나 여는 괄호가 와야 합니다. 그렇지 않아서 트리를 만들지 못했습니다.',
    };
  }
  if (m === "')' expected") {
    return {
      title: '닫는 괄호가 오지 않았다',
      body: '여는 괄호를 만난 구문 분석기는 안쪽 식을 다 읽은 뒤 닫는 괄호를 기다립니다. 괄호 대신 식의 끝이 와서 트리를 완성하지 못했습니다. 그래서 오류 위치가 괄호를 빠뜨린 곳이 아니라 식이 끝난 자리에 찍힙니다.',
    };
  }
  if (m === "';' expected") {
    const rest = r.tokens.find((t) => t.start >= d.pos);
    return {
      title: '식이 끝났는데 토큰이 남았다',
      body: `구문 분석기는 앞에서 완전한 식 하나를 얻었습니다. 그다음에는 문장을 끝내는 ;가 와야 하는데 '${rest?.text ?? ''}'가 남아 있습니다. 12abc처럼 숫자와 글자를 붙여 써도 어휘 분석기가 12와 abc 두 토큰으로 자르므로 같은 오류가 납니다.`,
    };
  }
  if (m === 'integer number too large') {
    return { title: 'int에 담을 수 없는 숫자', body: 'int 리터럴은 2147483647까지입니다. 더 큰 수는 토큰으로는 읽히지만 값으로 만들 수 없어서 구문 분석이 멈춥니다.' };
  }
  if (m === 'cannot find symbol') {
    return {
      title: '트리는 나왔지만 이름을 모른다',
      body: '문법으로는 맞는 식이라 트리까지 만들어졌습니다. 의미 분석은 트리를 돌며 이름마다 무엇을 가리키는지 찾습니다. 이 메서드에서 보이는 이름은 매개변수 a, b와 지금 선언하는 y뿐입니다.',
    };
  }
  if (m.startsWith('variable y might not')) {
    return { title: '아직 값이 없는 변수를 읽는다', body: 'y는 이 문장에서 처음 값을 받습니다. 그 값을 계산하는 식 안에서 y를 읽으면 읽을 값이 없습니다. 의미 분석이 변수마다 값이 확실히 들어갔는지 따져서 막습니다.' };
  }
  if (m.startsWith('incompatible types')) {
    return {
      title: '타입이 맞지 않는다',
      body: '의미 분석은 트리의 아래에서 위로 타입을 정합니다. int와 double이 만나면 결과는 double이 되고, 그 값을 int 변수 y에 넣으면 소수점 아래가 사라질 수 있어서 javac가 막습니다. 트리의 노드 아래 작은 글씨가 타입입니다.',
    };
  }
  return { title: m, body: '' };
}

/* ---- 그림 ---- */

interface Props {
  /** 처음 입력란에 들어 있을 식 */
  initial?: string;
  autoPlay?: boolean;
}

type StageState = 'ok' | 'error' | 'scope' | 'idle';

export default function CompilePipeline({ initial = '(a + 2) * b - 3', autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState(initial);
  const result = useMemo(() => compile(src), [src]);
  const frames = useMemo(() => (result.code ? run(result.code, ARGS.a, ARGS.b) : null), [result]);
  const stepper = useStepper(frames?.length ?? 1, { interval: 1500 });
  useAutoStart(rootRef, stepper.restart, autoPlay);

  const tree = useMemo(() => (result.ast ? layout(result.ast) : null), [result]);
  const folds = foldedRoots(result.ast, result);
  const frame = frames?.[stepper.step];
  const activeIns = frame && frame.pc >= 0 ? result.code![frame.pc] : undefined;
  const firstError = result.errors[0];

  const stageState = (s: Stage): StageState => {
    const stop = result.stoppedAt;
    if (stop === null) return 'ok';
    const si = STAGES.indexOf(s);
    const ti = STAGES.indexOf(stop);
    if (si < ti) return 'ok';
    if (si > ti) return 'idle';
    return firstError?.outOfScope ? 'scope' : 'error';
  };
  const stageNote: Record<Stage, string> = {
    lex: `토큰 ${result.tokens.length}개`,
    parse: tree ? `노드 ${tree.items.length}개` : '',
    check: folds.length ? `상수 접기 ${folds.length}곳` : '이름과 타입',
    gen: result.code ? `명령 ${result.code.length}개` : '',
  };
  const stateWord: Record<StageState, string> = { ok: '통과', error: '오류', scope: '그림 밖', idle: '멈춤' };

  const edit = (value: string) => {
    setSrc(value);
    stepper.goTo(0);
  };
  const choose = (value: string) => {
    setSrc(value);
    stepper.restart();
  };

  // 설명 패널
  let chip: string;
  let chipKind: 'error' | 'scope' | undefined;
  let title: string;
  let body: string;
  if (firstError) {
    const e = explain(firstError, result, src);
    chip = firstError.outOfScope ? '그림 밖' : STAGE_NAME[firstError.stage];
    chipKind = firstError.outOfScope ? 'scope' : 'error';
    title = e.title;
    body = e.body;
  } else if (frame && frame.pc < 0) {
    chip = '실행 전';
    title = `바이트코드 ${result.code!.length}개가 만들어졌다`;
    const foldText = folds.length
      ? `${folds.map((n) => `${print(n)}는 컴파일할 때 ${result.info[n.id]!.constant}`).join(', ')}(으)로 바뀌어 명령 하나가 됐습니다. `
      : '';
    body = foldText + frame.note;
  } else {
    chip = frame!.thrown ? '예외' : `${activeIns!.offset}: ${activeIns!.op}`;
    chipKind = frame!.thrown ? 'error' : undefined;
    title = frame!.thrown ?? `${activeIns!.op}${activeIns!.arg ? ' ' + activeIns!.arg : ''}`;
    body = frame!.note;
  }

  return (
    <div className="viz jc" ref={rootRef}>
      <div className="viz-toolbar jc-toolbar">
        <div className="jc-source">
          <span>static int calc(int a, int b) {'{'}</span>
          <label className="jc-line">
            <span className="jc-indent">int y = </span>
            <input
              className="jc-input"
              type="text"
              value={src}
              maxLength={60}
              spellCheck={false}
              autoComplete="off"
              aria-label="y에 넣을 식"
              onChange={(e) => edit(e.target.value)}
            />
            <span>;</span>
          </label>
          <span className="jc-indent">return y;</span>
          <span>{'}'}</span>
        </div>
        <div className="jc-presets" role="group" aria-label="예시 식">
          {PRESETS.map((p) => (
            <button key={p.label} type="button" aria-pressed={src === p.src} onClick={() => choose(p.src)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <ol className="jc-stages" aria-label="컴파일 단계">
        {STAGES.map((s) => {
          const st = stageState(s);
          return (
            <li key={s} data-state={st}>
              <b>{STAGE_NAME[s]}</b>
              <span>
                {stateWord[st]}
                {st === 'ok' && stageNote[s] ? ` · ${stageNote[s]}` : ''}
              </span>
            </li>
          );
        })}
      </ol>

      <div className="jc-tokens" aria-label="토큰">
        {result.tokens.map((t) => (
          <span key={t.start} className="jc-tok" data-kind={t.kind} title={TOKEN_KIND_NAME[t.kind]}>
            {t.text}
          </span>
        ))}
        {result.stoppedAt === 'lex' && firstError && (
          <span className="jc-tok" data-kind="bad">
            {src[firstError.pos]}
          </span>
        )}
        {result.tokens.length === 0 && result.stoppedAt !== 'lex' && <span className="jc-empty">토큰 없음</span>}
        <ul className="viz-legend jc-legend" aria-label="토큰 색의 뜻">
          <li style={{ '--swatch': 'var(--s1)' } as CSSProperties}>
            <i />
            이름
          </li>
          <li style={{ '--swatch': 'var(--s3)' } as CSSProperties}>
            <i />
            숫자
          </li>
          <li style={{ '--swatch': 'var(--s2)' } as CSSProperties}>
            <i />
            연산자
          </li>
        </ul>
      </div>

      <div className="viz-stage jc-stage">
        <div className="jc-tree">
          {tree ? (
            <svg
              viewBox={`0 0 ${tree.width} ${tree.height}`}
              style={{ width: `${tree.width}px`, height: `${tree.height}px` }}
              role="img"
              aria-label={`구문 트리: ${print(result.ast!)}. 맨 위가 마지막에 계산되는 연산이다.${activeIns?.node != null ? ' 지금 실행 중인 명령을 만든 노드가 강조되어 있다.' : ''}`}
            >
              {tree.items.map((p) =>
                p.parent ? (
                  <line
                    key={`e${p.node.id}`}
                    className="jc-edge"
                    data-folded={result.info[p.node.id]?.foldedAway || undefined}
                    x1={p.parent.x}
                    y1={p.parent.y + NODE_H / 2}
                    x2={p.x}
                    y2={p.y - NODE_H / 2}
                  />
                ) : null,
              )}
              {tree.items.map((p) => {
                const info = result.info[p.node.id];
                const folded = info?.constant !== undefined && !info.foldedAway && p.node.kind !== 'int';
                const err = info?.error;
                return (
                  <g
                    key={p.node.id}
                    className="jc-node"
                    transform={`translate(${p.x} ${p.y})`}
                    data-kind={p.node.kind === 'binary' || p.node.kind === 'unary' ? 'op' : p.node.kind === 'name' ? 'name' : 'num'}
                    data-folded={info?.foldedAway || undefined}
                    data-error={err || undefined}
                    data-active={activeIns?.node === p.node.id || undefined}
                  >
                    <rect x={-p.w / 2} y={-NODE_H / 2} width={p.w} height={NODE_H} rx="9" />
                    <text className="jc-node__label" textAnchor="middle" dominantBaseline="central">
                      {labelOf(p.node)}
                    </text>
                    {info && (
                      <text className="jc-node__type" y={NODE_H / 2 + 12} textAnchor="middle">
                        {info.type ?? '?'}
                      </text>
                    )}
                    {folded && (
                      <g className="jc-fold" transform={`translate(${p.w / 2 + 4} ${-NODE_H / 2 - 4})`}>
                        <rect x="0" y="-11" width={textWidth(`= ${info!.constant}`) + 12} height="20" rx="10" />
                        <text x="6" y="0" dominantBaseline="central">
                          = {info!.constant}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          ) : (
            <p className="jc-placeholder">
              {result.stoppedAt === 'lex' ? '토큰을 다 만들지 못해 트리를 만들 수 없습니다.' : '문법에 맞지 않아 트리를 만들지 못했습니다.'}
            </p>
          )}
        </div>

        <div className="jc-out">
          {firstError ? (
            <div className="jc-diag" data-scope={firstError.outOfScope || undefined}>
              {result.errors.map((e, i) => (
                <div key={i} className="jc-diag__item">
                  {/* 문구는 줄을 바꿔도 되지만 코드와 ^ 는 글자 칸을 맞춰야 한다 */}
                  {!e.outOfScope && <p className="jc-diag__msg">error: {e.message}</p>}
                  <pre>
                    {`int y = ${src};\n`}
                    {' '.repeat(8 + e.pos)}^{e.detail ? '\n' + e.detail.map((d) => '  ' + d).join('\n') : ''}
                  </pre>
                </div>
              ))}
            </div>
          ) : (
            <>
              {result.warnings.map((w, i) => (
                <p key={i} className="jc-warn">
                  {w.message}
                  <span> (-Xlint를 켰을 때)</span>
                </p>
              ))}
              <ol className="jc-code" aria-label="바이트코드">
                {result.code!.map((ins, i) => (
                  <li key={i} data-active={frame?.pc === i || undefined} data-done={(frame && i < frame.pc) || undefined}>
                    <span className="jc-off">{ins.offset}:</span>
                    <span className="jc-op">{ins.op}</span>
                    {ins.arg && <span className="jc-arg">{ins.arg}</span>}
                  </li>
                ))}
              </ol>
              <div className="jc-machine">
                <div>
                  <p className="jc-cap">피연산자 스택</p>
                  <ol className="jc-stack" aria-label={`피연산자 스택: ${frame?.stack.length ? [...frame.stack].reverse().join(', ') : '비어 있음'}`}>
                    {frame && frame.stack.length > 0 ? (
                      [...frame.stack].reverse().map((v, i) => (
                        <li key={frame.stack.length - i} data-top={i === 0 || undefined}>
                          {v}
                        </li>
                      ))
                    ) : (
                      <li className="jc-stack__empty">비어 있음</li>
                    )}
                  </ol>
                </div>
                <div>
                  <p className="jc-cap">지역 변수</p>
                  <dl className="jc-locals">
                    {['a', 'b', 'y'].map((name, i) => (
                      <div key={name}>
                        <dt>
                          {i} {name}
                        </dt>
                        <dd>{frame?.locals[i] ?? '–'}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </div>
              {frame?.thrown && <p className="jc-thrown">{frame.thrown}</p>}
              {frame?.returned !== undefined && (
                <p className="jc-return">
                  돌려준 값 <b>{frame.returned}</b>
                </p>
              )}
            </>
          )}
        </div>
      </div>

      <div className="viz-panel viz-step" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step__head">
          <span className="viz-chip jc-chip" data-kind={chipKind}>
            {chip}
          </span>
          <p className="viz-step__title">{title}</p>
        </div>
        <p className="viz-step__body">{body}</p>
      </div>

      {frames && (
        <StepControls
          stepper={stepper}
          variant={frames.length > 12 ? 'slider' : 'dots'}
          labels={frames.map((f) => (f.pc < 0 ? '실행 전' : `${result.code![f.pc]!.op}`))}
        />
      )}
    </div>
  );
}
