import { useState, type CSSProperties } from 'react';
import {
  CLOSURE_LABEL,
  LANG_NAME,
  LANGS,
  OVERFLOW_CASES,
  OVERFLOW_IDS,
  STRING_LABEL,
  TOPICS,
  closures,
  divide,
  overflow,
  strings,
  type Bits,
  type ClosureId,
  type ClosureView,
  type DivideView,
  type Lang,
  type OverflowId,
  type Run,
  type StringId,
  type StringView,
  type TopicId,
} from './langRules';
import './LangCompare.css';

/**
 * 같은 모양의 코드를 언어만 바꿔 가며 돌려 본다.
 * 주제와 언어를 고르면 코드, 출력, 그 결과가 나온 까닭을 보여 주는 그림이 함께 바뀐다.
 * 계산은 langRules.ts 에 있다.
 */

const B_VALUES = [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5];

/** 12px 고정폭 글꼴 기준의 대략적인 글자 폭 */
const textWidthApprox = (s: string) => [...s].reduce((w, ch) => w + (ch.charCodeAt(0) < 128 ? 7.3 : 12), 0);

interface State {
  a: number;
  bIndex: number;
  ovf: OverflowId;
  str: StringId;
  clo: ClosureId;
}

function viewOf(topic: TopicId, lang: Lang, s: State): Run {
  switch (topic) {
    case 'divide':
      return divide(lang, s.a, B_VALUES[s.bIndex]!);
    case 'overflow':
      return overflow(lang, s.ovf);
    case 'string':
      return strings(lang, s.str);
    case 'closure':
      return closures(lang, s.clo);
  }
}

/* ---- 음수 나눗셈: 수직선 ---- */

function DivideScene({ v, a, b, lang }: { v: DivideView; a: number; b: number; lang: Lang }) {
  // 0 이 늘 보이도록 0 을 포함해 범위를 잡는다
  const lo = Math.min(0, Math.floor(Math.min(v.exact, v.q))) - 1;
  const hi = Math.max(0, Math.ceil(Math.max(v.exact, v.q))) + 1;
  const W = 340;
  const X0 = 22;
  const X1 = W - 22;
  const AXIS = 62;
  const x = (n: number) => X0 + ((n - lo) / (hi - lo)) * (X1 - X0);
  // 글자가 그림 밖으로 나가지 않게 가운데 자리를 안쪽으로 당긴다
  const clampX = (px: number, half: number) => Math.min(W - half, Math.max(half, px));
  const ticks: number[] = [];
  for (let n = lo; n <= hi; n++) ticks.push(n);
  const moved = v.q !== v.exact;
  const rText = Object.is(v.r, -0) ? '-0' : String(v.r);
  const exactText = `수학의 몫 ${Math.round(v.exact * 1000) / 1000}`;
  const qText = `% 가 쓰는 몫 ${v.q}`;
  return (
    <div className="lc-divide">
      <svg viewBox={`0 0 ${W} 132`} role="img" aria-label={`수직선: 수학의 몫 ${v.exact}, % 가 쓰는 몫 ${v.q}`}>
        <defs>
          <marker id="lc-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M1 1 L9 5 L1 9 Z" className="lc-arrowhead" />
          </marker>
        </defs>
        <text className="lc-rule" x={W - 4} y="12" textAnchor="end">
          몫을 정하는 규칙: {v.rule === 'trunc' ? '0 쪽으로 자름' : '아래로 내림'}
        </text>
        <line className="lc-axis" x1={X0 - 12} y1={AXIS} x2={X1 + 12} y2={AXIS} />
        {ticks.map((n) => (
          <g key={n} transform={`translate(${x(n)} ${AXIS})`} data-zero={n === 0 || undefined} className="lc-tick">
            <line y1="-5" y2="5" />
            <text y="20" textAnchor="middle">
              {n}
            </text>
          </g>
        ))}
        {/* 수학의 몫: 축 위의 세모와 위쪽 글자 */}
        <g className="lc-exact">
          <line className="lc-guide" x1={x(v.exact)} y1="38" x2={x(v.exact)} y2={AXIS - 8} />
          <path d={`M${x(v.exact)} ${AXIS - 2} l-6 -10 h12 z`} />
          <text x={clampX(x(v.exact), textWidthApprox(exactText) / 2)} y="32" textAnchor="middle">
            {exactText}
          </text>
        </g>
        {moved && (
          <path className="lc-move" d={`M${x(v.exact)} ${AXIS - 18} L${x(v.q)} ${AXIS - 18}`} markerEnd="url(#lc-arrow)" />
        )}
        {/* % 가 쓰는 몫: 축 위의 점과 아래쪽 글자 */}
        <g className="lc-q">
          <circle cx={x(v.q)} cy={AXIS} r="6" />
          <line className="lc-guide" x1={x(v.q)} y1={AXIS + 26} x2={x(v.q)} y2={AXIS + 36} />
          <text x={clampX(x(v.q), textWidthApprox(qText) / 2)} y={AXIS + 52} textAnchor="middle">
            {qText}
          </text>
        </g>
      </svg>
      <dl className="lc-facts">
        <div>
          <dt>a / b</dt>
          <dd>{v.output[0]}</dd>
          <span>{lang === 'java' ? '정수 몫' : '실수 몫'}</span>
        </div>
        <div>
          <dt>a % b</dt>
          <dd>{v.output[1]}</dd>
          <span>
            {a} = {b} × ({v.q}) + ({rText})
          </span>
        </div>
      </dl>
    </div>
  );
}

/* ---- 정수가 넘칠 때: 비트 ---- */

function BitRow({ bits, start = 0, kind }: { bits: string; start?: number; kind?: (i: number) => string | undefined }) {
  return (
    <span className="lc-bits">
      {[...bits].map((ch, i) => (
        <i key={i} data-on={ch === '1' || undefined} data-kind={kind?.(start + i)} />
      ))}
    </span>
  );
}

function rows(bits: string, size = 32): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = [];
  for (let i = 0; i < bits.length; i += size) out.push({ text: bits.slice(i, i + size), start: i });
  return out;
}

function BitsScene({ bits, exact, printed }: { bits: Bits; exact: bigint; printed: string }) {
  if (bits.kind === 'twos') {
    const dropped = Math.max(0, bits.exact.length - bits.width);
    return (
      <div className="lc-bitscene">
        <p className="lc-cap">
          수학에서의 값 {String(exact)} · {bits.exact.length}비트
        </p>
        {dropped > 0 && (
          <div className="lc-bitline">
            <BitRow bits={bits.exact.slice(0, dropped)} kind={() => 'drop'} />
            <span className="lc-note lc-note--bad">✗ 버려지는 {dropped}비트</span>
          </div>
        )}
        <p className="lc-cap">
          {bits.width === 32 ? 'int' : 'long'}에 남는 {bits.width}비트 (맨 앞이 부호)
        </p>
        {rows(bits.kept).map((r) => (
          <BitRow key={r.start} bits={r.text} start={r.start} kind={(i) => (i === 0 ? 'sign' : undefined)} />
        ))}
        <p className="lc-readout">
          읽은 값 <b>{printed}</b>
        </p>
      </div>
    );
  }
  if (bits.kind === 'double') {
    const kind = (i: number) => (i === 0 ? 'sign' : i <= 11 ? 'exp' : 'frac');
    return (
      <div className="lc-bitscene">
        <ul className="viz-legend lc-legend">
          <li style={{ '--swatch': 'var(--ink-3)' } as CSSProperties}>
            <i />
            부호 1
          </li>
          <li style={{ '--swatch': 'var(--s1)' } as CSSProperties}>
            <i />
            지수 11
          </li>
          <li style={{ '--swatch': 'var(--s3)' } as CSSProperties}>
            <i />
            가수 52
          </li>
        </ul>
        {rows(bits.bits).map((r) => (
          <BitRow key={r.start} bits={r.text} start={r.start} kind={kind} />
        ))}
        <p className="lc-readout">
          담긴 값 <b>{printed}</b>
        </p>
        <p className={`lc-note ${bits.exactFits ? 'lc-note--good' : 'lc-note--bad'}`}>
          {bits.exactFits ? `✓ 정확한 값 ${String(exact)}과 같다` : `✗ 정확한 값은 ${String(exact)}, 1만큼 어긋남`}
        </p>
      </div>
    );
  }
  return (
    <div className="lc-bitscene">
      <p className="lc-cap">30비트 칸 {bits.digits.length}개, 높은 칸부터</p>
      {bits.digits.map((d, i) => (
        <div key={i} className="lc-bitline">
          <span className="lc-digit">칸 {bits.digits.length - 1 - i}</span>
          <BitRow bits={d} />
        </div>
      ))}
      <p className="lc-readout">
        값 <b>{String(exact)}</b>
      </p>
      <p className="lc-note lc-note--good">✓ 값이 커지면 칸이 늘어난다</p>
    </div>
  );
}

/* ---- 문자열 비교: 변수와 객체 ---- */

function StringScene({ v, lang, variant }: { v: StringView; lang: Lang; variant: StringId }) {
  const W = 360;
  if (v.model === 'value') {
    return (
      <svg viewBox={`0 0 ${W} 170`} className="lc-mem" role="img" aria-label="변수 s 와 t 안에 문자열 값 hello 가 그대로 들어 있다">
        {['s', 't'].map((name, i) => (
          <g key={name} transform={`translate(30 ${30 + i * 64})`}>
            <text className="lc-var" x="0" y="26">
              {name}
            </text>
            <rect x="24" y="4" width="150" height="36" rx="8" className="lc-box" />
            <text className="lc-val" x="99" y="27" textAnchor="middle">
              "hello"
            </text>
          </g>
        ))}
        <text className="lc-memnote" x="200" y="62">
          값이 변수 안에
        </text>
        <text className="lc-memnote" x="200" y="82">
          === 는 글자를 비교
        </text>
      </svg>
    );
  }
  const two = !v.same;
  const objY = two ? [26, 96] : [61];
  const objLabel = two
    ? ['실행 중에 만든 새 객체', lang === 'java' ? '리터럴 "hello"의 객체' : '상수 "hello"의 객체']
    : [variant === 'constant' ? '상수 하나를 함께 씀' : ''];
  return (
    <svg viewBox={`0 0 ${W} 170`} className="lc-mem" role="img" aria-label={two ? 's 와 t 가 내용이 같은 서로 다른 객체를 가리킨다' : 's 와 t 가 같은 객체를 가리킨다'}>
      <defs>
        <marker id="lc-ref" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M1 1 L9 5 L1 9 Z" className="lc-refhead" />
        </marker>
      </defs>
      <text className="lc-memnote" x="226" y="16" textAnchor="middle">
        힙
      </text>
      {['s', 't'].map((name, i) => {
        const y = 30 + i * 70;
        const target = objY[two ? i : 0]! + 18;
        return (
          <g key={name}>
            <text className="lc-var" x="20" y={y + 22}>
              {name}
            </text>
            <rect x="42" y={y} width="46" height="34" rx="8" className="lc-box" />
            <circle cx="65" cy={y + 17} r="4" className="lc-dot" />
            <path className="lc-ref" d={`M69 ${y + 17} C 120 ${y + 17}, 120 ${target}, 150 ${target}`} markerEnd="url(#lc-ref)" />
          </g>
        );
      })}
      {objY.map((y, i) => (
        <g key={i} transform={`translate(152 ${y})`}>
          <rect width="150" height="36" rx="8" className="lc-box lc-obj" />
          <text className="lc-val" x="75" y="23" textAnchor="middle">
            "hello"
          </text>
          <text className="lc-memnote" x="75" y="52" textAnchor="middle">
            {objLabel[i]}
          </text>
        </g>
      ))}
    </svg>
  );
}

/* ---- 반복문 속 함수: 함수가 붙잡은 칸 ---- */

function ClosureScene({ v }: { v: ClosureView }) {
  const W = 360;
  const fy = [24, 74, 124];
  const cy = v.cells.length === 1 ? [74] : fy;
  const err = Boolean(v.error);
  return (
    <svg viewBox={`0 0 ${W} 172`} className="lc-mem" role="img" aria-label={v.cells.length === 1 ? '세 함수가 칸 하나를 함께 가리킨다' : '세 함수가 저마다 자기 칸을 가리킨다'}>
      <defs>
        <marker id="lc-ref2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M1 1 L9 5 L1 9 Z" className="lc-refhead" />
        </marker>
      </defs>
      {fy.map((y, i) => {
        const to = cy[v.links[i]]!;
        return (
          <g key={i}>
            <rect x="16" y={y} width="96" height="30" rx="8" className="lc-box lc-fn" />
            <text className="lc-val" x="64" y={y + 20} textAnchor="middle">
              fs[{i}]
            </text>
            <path
              className="lc-ref"
              data-error={err || undefined}
              d={`M112 ${y + 15} C 160 ${y + 15}, 170 ${to + 15}, 214 ${to + 15}`}
              markerEnd="url(#lc-ref2)"
            />
          </g>
        );
      })}
      {v.cells.map((c, i) => (
        <g key={i} transform={`translate(216 ${cy[i]})`}>
          <rect width="128" height="30" rx="8" className="lc-box lc-cell" data-error={err || undefined} />
          <text className="lc-val" x="64" y="20" textAnchor="middle">
            {c.name} = {c.value}
          </text>
        </g>
      ))}
      {err && (
        <text className="lc-memnote lc-memnote--bad" x="164" y="166" textAnchor="middle">
          ✗ javac가 컴파일을 거부한다
        </text>
      )}
    </svg>
  );
}

/* ---- 그림 ---- */

interface Props {
  topic?: TopicId;
  lang?: Lang;
}

export default function LangCompare({ topic: initialTopic = 'divide', lang: initialLang = 'java' }: Props) {
  const [topic, setTopic] = useState<TopicId>(initialTopic);
  const [lang, setLang] = useState<Lang>(initialLang);
  const [s, setS] = useState<State>({ a: -7, bIndex: B_VALUES.indexOf(2), ovf: 'square', str: 'runtime', clo: 'before' });
  const b = B_VALUES[s.bIndex]!;

  const view = viewOf(topic, lang, s);
  const all = LANGS.map((l) => ({ lang: l, run: viewOf(topic, l, s) }));

  return (
    <div className="viz lc">
      <div className="viz-toolbar lc-toolbar">
        <div className="viz-seg lc-seg" role="group" aria-label="주제">
          {TOPICS.map((t) => (
            <button key={t.id} type="button" aria-pressed={topic === t.id} onClick={() => setTopic(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="viz-seg" role="group" aria-label="언어">
          {LANGS.map((l) => (
            <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>
              {LANG_NAME[l]}
            </button>
          ))}
        </div>
      </div>

      <div className="lc-controls">
        {topic === 'divide' && (
          <>
            <label className="viz-field">
              a <output>{s.a}</output>
              <input
                className="viz-range"
                type="range"
                min={-10}
                max={10}
                value={s.a}
                aria-label={`a, 지금 ${s.a}`}
                onChange={(e) => setS({ ...s, a: Number(e.target.value) })}
              />
            </label>
            <label className="viz-field">
              b <output>{b}</output>
              <input
                className="viz-range"
                type="range"
                min={0}
                max={B_VALUES.length - 1}
                value={s.bIndex}
                aria-label={`b, 지금 ${b}`}
                onChange={(e) => setS({ ...s, bIndex: Number(e.target.value) })}
              />
            </label>
          </>
        )}
        {topic === 'overflow' && (
          <div className="viz-seg lc-seg" role="group" aria-label="계산">
            {OVERFLOW_IDS.map((id) => (
              <button key={id} type="button" aria-pressed={s.ovf === id} onClick={() => setS({ ...s, ovf: id })}>
                {OVERFLOW_CASES[id].label}
              </button>
            ))}
          </div>
        )}
        {topic === 'string' && (
          <div className="viz-seg lc-seg" role="group" aria-label="문자열을 만드는 방법">
            {(Object.keys(STRING_LABEL) as StringId[]).map((id) => (
              <button key={id} type="button" aria-pressed={s.str === id} onClick={() => setS({ ...s, str: id })}>
                {STRING_LABEL[id]}
              </button>
            ))}
          </div>
        )}
        {topic === 'closure' && (
          <div className="viz-seg lc-seg" role="group" aria-label="코드">
            {(Object.keys(CLOSURE_LABEL) as ClosureId[]).map((id) => (
              <button key={id} type="button" aria-pressed={s.clo === id} onClick={() => setS({ ...s, clo: id })}>
                {CLOSURE_LABEL[id]}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="viz-stage lc-stage">
        <div className="lc-left">
          <p className="lc-cap">{lang === 'java' ? '코드 (main 메서드 안쪽)' : '코드'}</p>
          <ol className="lc-code" aria-label={`${LANG_NAME[lang]} 코드`}>
            {view.code.map((line, i) => (
              <li key={i} data-focus={view.focus.includes(i) || undefined} data-error={view.error?.line === i || undefined}>
                {line}
              </li>
            ))}
          </ol>
          <p className="lc-cap">{view.error ? '컴파일 결과' : '출력'}</p>
          <pre className="lc-out" data-error={view.error ? true : undefined}>
            {view.error ? `error: ${view.error.message}` : view.output.join('\n')}
          </pre>
        </div>
        <div className="lc-right">
          {topic === 'divide' && <DivideScene v={view as DivideView} a={s.a} b={b} lang={lang} />}
          {topic === 'overflow' && (
            <BitsScene bits={(view as ReturnType<typeof overflow>).bits} exact={(view as ReturnType<typeof overflow>).exact} printed={view.output[0]!} />
          )}
          {topic === 'string' && <StringScene v={view as StringView} lang={lang} variant={s.str} />}
          {topic === 'closure' && <ClosureScene v={view as ClosureView} />}
        </div>
      </div>

      <div className="lc-compare" role="group" aria-label="세 언어의 출력 비교">
        {all.map(({ lang: l, run }) => (
          <button key={l} type="button" className="lc-card" aria-pressed={l === lang} onClick={() => setLang(l)}>
            <span className="lc-card__name">{LANG_NAME[l]}</span>
            <span className="lc-card__out" data-error={run.error ? true : undefined}>
              {run.error ? '컴파일 오류' : run.output.join(' · ')}
            </span>
          </button>
        ))}
      </div>

      <div className="viz-panel viz-step" aria-live="polite">
        <div className="viz-step__head">
          <span className="viz-chip">{LANG_NAME[lang]}</span>
          <p className="viz-step__title">{view.title}</p>
        </div>
        <p className="viz-step__body">{view.body}</p>
      </div>
    </div>
  );
}
