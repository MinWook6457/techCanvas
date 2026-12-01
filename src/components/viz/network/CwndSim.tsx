import { useMemo, useRef, useState } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import {
  BUFFER_MAX,
  DEFAULT_BUFFER,
  DEFAULT_PIPE,
  PIPE_MAX,
  PIPE_MIN,
  ROUNDS,
  simulate,
  utilization,
  type Detect,
  type Round,
} from './congestion';
import './CwndSim.css';

const DETECT_NAMES: Record<Detect, string> = { dupack: '중복 ACK 세 개', timeout: '재전송 타이머 만료' };
const PHASE_NAMES: Record<Round['phase'], string> = {
  slow: '느린 시작',
  avoid: '혼잡 회피',
  recovery: '빠른 회복',
  wait: '타이머 대기',
};

// 아래 그래프
const G = { x0: 52, x1: 672, y0: 178, y1: 352 };
const gx = (r: number) => G.x0 + ((r + 0.5) / ROUNDS) * (G.x1 - G.x0);

// 위 그림
const BUF = { x: 112, y: 30, w: 72, h: 84 };
const PIPE = { x: 204, y: 44, w: 416, h: 56 };

const times = (v: number) => `${Number(v.toFixed(2))}배`;

function explain(f: Round, next: Round | undefined, pipe: number, buffer: number, detect: Detect) {
  if (f.dropped > 0) {
    const half = Math.max(Math.floor(f.sent / 2), 2);
    return {
      title: `버퍼가 넘쳐 ${f.dropped}개를 버렸다`,
      body:
        detect === 'dupack'
          ? `보낸 ${f.sent}개 중 파이프 ${pipe}개와 버퍼 ${buffer}개에 들어가지 못한 ${f.dropped}개가 버려졌습니다. 뒤따르는 패킷이 도착할 때마다 받는 쪽은 같은 번호의 ACK를 거듭 보냅니다. 중복 ACK가 세 개 쌓이면 보내는 쪽은 타이머를 기다리지 않고 잃은 패킷을 다시 보내고 ssthresh를 보낸 양의 절반인 ${half}로 내립니다.`
          : `보낸 ${f.sent}개 중 파이프 ${pipe}개와 버퍼 ${buffer}개에 들어가지 못한 ${f.dropped}개가 버려졌습니다. 이번에는 중복 ACK로 알아채지 못해 재전송 타이머가 끝나야 손실을 압니다. ssthresh는 보낸 양의 절반인 ${half}로 내려갑니다.`,
    };
  }
  if (f.phase === 'wait') {
    return {
      title: '타이머가 끝나기를 기다린다',
      body: `ACK가 끊겨 아무것도 보내지 못하고 링크가 놉니다. 타이머가 끝나면 cwnd를 1로 되돌리고 ssthresh ${f.ssthresh}까지 느린 시작부터 다시 합니다.`,
    };
  }
  if (f.phase === 'recovery') {
    return {
      title: '절반에서 다시 시작 (빠른 회복)',
      body: `cwnd를 ssthresh ${f.ssthresh}로 줄이고 느린 시작 없이 혼잡 회피를 이어 갑니다. 그래서 그래프가 톱니 모양이 됩니다.${
        f.inPipe < pipe
          ? ` 줄인 cwnd가 파이프 ${pipe}개보다 작아 링크에 빈자리가 ${pipe - f.inPipe}개 생겼습니다.`
          : ' 버퍼가 넉넉해서 줄인 뒤에도 파이프가 가득 찹니다.'
      }`,
    };
  }
  if (f.phase === 'slow') {
    const first = f.r === 0 ? '처음 10개는 RFC 6928의 초기 윈도우입니다. ' : '';
    const goal = Number.isFinite(f.ssthresh)
      ? `ssthresh ${f.ssthresh}에 닿으면 혼잡 회피로 넘어갑니다.`
      : '아직 손실을 겪지 않아 ssthresh가 아주 큰 값입니다. 버퍼가 넘칠 때까지 두 배씩 늘립니다.';
    return {
      title: '느린 시작: 왕복마다 두 배',
      body: `${first}ACK가 하나 올 때마다 cwnd를 하나씩 늘리므로 한 왕복이 지나면 두 배가 됩니다. ${goal}`,
    };
  }
  return {
    title: '혼잡 회피: 왕복마다 하나씩',
    body:
      f.queued > 0
        ? `파이프 ${pipe}개가 가득 찼고 나머지 ${f.queued}개는 버퍼에서 기다립니다. 링크는 더 빨라지지 않고 왕복 시간만 ${times(f.dur)}로 늘었습니다.${next && next.dropped > 0 ? ' 다음 왕복에 버퍼가 넘칩니다.' : ''}`
        : `ssthresh를 넘었으니 왕복마다 1개씩만 늘립니다. 파이프에 빈자리가 ${pipe - f.inPipe}개 남아 있습니다.`,
  };
}

interface Props {
  autoPlay?: boolean;
}

export default function CwndSim({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [detect, setDetect] = useState<Detect>('dupack');
  const [pipe, setPipe] = useState(DEFAULT_PIPE);
  const [buffer, setBuffer] = useState(DEFAULT_BUFFER);
  const stepper = useStepper(ROUNDS, { interval: 260 });
  useAutoStart(rootRef, () => stepper.playFrom(0), autoPlay);

  const rounds = useMemo(() => simulate(pipe, buffer, detect), [pipe, buffer, detect]);
  const step = Math.min(stepper.step, ROUNDS - 1);
  const f = rounds[step]!;
  const note = explain(f, rounds[step + 1], pipe, buffer, detect);
  const util = utilization(rounds, pipe, step);

  const yMax = useMemo(() => {
    const top = Math.max(pipe + buffer, ...rounds.map((x) => x.sent));
    return Math.ceil((top * 1.08) / 20) * 20;
  }, [rounds, pipe, buffer]);
  const gy = (v: number) => G.y1 - (v / yMax) * (G.y1 - G.y0);

  const shown = rounds.slice(0, step + 1);
  const cwndPath = shown.map((x, i) => `${i === 0 ? 'M' : 'L'}${gx(x.r).toFixed(1)} ${gy(x.sent).toFixed(1)}`).join(' ');
  // ssthresh: 값이 정해진 왕복마다 가로 선분
  const ssPath = shown
    .filter((x) => Number.isFinite(x.ssthresh))
    .map((x) => {
      const half = (G.x1 - G.x0) / ROUNDS / 2;
      return `M${(gx(x.r) - half).toFixed(1)} ${gy(x.ssthresh).toFixed(1)}H${(gx(x.r) + half).toFixed(1)}`;
    })
    .join(' ');

  // 파이프 칸: 두 줄
  const cols = pipe / 2;
  const cellW = PIPE.w / cols;
  // 버퍼 칸: 열 8개까지, 한 열에 10칸
  const bufCols = Math.ceil(buffer / 10);
  const cell = 7.5;

  return (
    <div className="viz cc" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="손실을 알아채는 방법">
          {(Object.keys(DETECT_NAMES) as Detect[]).map((d) => (
            <button key={d} type="button" aria-pressed={detect === d} onClick={() => setDetect(d)}>
              {DETECT_NAMES[d]}
            </button>
          ))}
        </div>
        <label className="viz-field">
          파이프 (대역폭×지연)
          <input
            className="viz-range"
            type="range"
            min={PIPE_MIN}
            max={PIPE_MAX}
            step={10}
            value={pipe}
            onChange={(e) => setPipe(Number(e.target.value))}
          />
          <output>{pipe}개</output>
        </label>
        <label className="viz-field">
          라우터 버퍼
          <input
            className="viz-range"
            type="range"
            min={0}
            max={BUFFER_MAX}
            step={10}
            value={buffer}
            onChange={(e) => setBuffer(Number(e.target.value))}
          />
          <output>{buffer}개</output>
        </label>
      </div>

      <div className="viz-stage viz-stage--scroll cc-stage">
        <svg
          viewBox="0 0 740 384"
          role="img"
          aria-label={`${step + 1}번째 왕복, ${PHASE_NAMES[f.phase]}. cwnd ${f.sent}, ssthresh ${Number.isFinite(f.ssthresh) ? f.ssthresh : '아직 없음'}. 파이프 ${pipe}칸 중 ${f.inPipe}칸 사용, 버퍼 ${buffer}칸 중 ${f.queued}칸 사용, 이번 왕복에 버린 패킷 ${f.dropped}개. 지금까지 링크 사용률 ${(util * 100).toFixed(1)}%.`}
        >
          {/* 보내는 쪽 */}
          <rect x={12} y={40} width={84} height={64} rx={8} className="cc-host" />
          <text x={54} y={64} className="cc-host-label">
            보내는 쪽
          </text>
          <text x={54} y={88} className="cc-host-num">
            cwnd {f.sent}
          </text>
          <line x1={96} y1={72} x2={BUF.x} y2={72} className="cc-wire" />

          {/* 라우터 버퍼 */}
          <text x={BUF.x + BUF.w / 2} y={BUF.y - 10} className="cc-part-label">
            라우터 버퍼 {f.queued}/{buffer}
          </text>
          <rect x={BUF.x} y={BUF.y} width={BUF.w} height={BUF.h} rx={6} className="cc-box" />
          {buffer === 0 ? (
            <text x={BUF.x + BUF.w / 2} y={BUF.y + BUF.h / 2 + 4} className="cc-empty">
              버퍼 없음
            </text>
          ) : (
            Array.from({ length: buffer }, (_, k) => {
              const col = Math.floor(k / 10);
              const row = k % 10;
              const gridW = bufCols * (cell + 1);
              return (
                <rect
                  key={k}
                  x={BUF.x + (BUF.w - gridW) / 2 + col * (cell + 1)}
                  y={BUF.y + BUF.h - 4 - (row + 1) * (cell + 0.5)}
                  width={cell}
                  height={cell}
                  className="cc-slot"
                  data-on={k < f.queued || undefined}
                  data-kind="queue"
                />
              );
            })
          )}
          {f.dropped > 0 && (
            <g className="cc-drop">
              <path d={`M${BUF.x + 22} ${BUF.y + BUF.h + 12}l8 8m0 -8l-8 8`} />
              <text x={BUF.x + 36} y={BUF.y + BUF.h + 20} className="cc-drop-label">
                {f.dropped}개 버림
              </text>
            </g>
          )}
          <line x1={BUF.x + BUF.w} y1={72} x2={PIPE.x} y2={72} className="cc-wire" />

          {/* 파이프 */}
          <text x={PIPE.x} y={PIPE.y - 10} className="cc-part-label cc-part-label--start">
            병목 링크: 한 왕복에 {pipe}개까지 ({f.inPipe}개 실림)
          </text>
          <rect x={PIPE.x - 4} y={PIPE.y - 4} width={PIPE.w + 8} height={PIPE.h + 8} rx={14} className="cc-pipe" />
          {Array.from({ length: pipe }, (_, k) => {
            const col = Math.floor(k / 2);
            const row = k % 2;
            return (
              <rect
                key={k}
                x={PIPE.x + col * cellW + 1}
                y={PIPE.y + 4 + row * 25}
                width={Math.max(2, cellW - 2)}
                height={21}
                rx={2}
                className="cc-slot"
                data-on={k < f.inPipe || undefined}
                data-kind="pipe"
              />
            );
          })}
          <line x1={PIPE.x + PIPE.w + 4} y1={72} x2={636} y2={72} className="cc-wire" />

          {/* 받는 쪽 */}
          <rect x={636} y={40} width={92} height={64} rx={8} className="cc-host" />
          <text x={682} y={64} className="cc-host-label">
            받는 쪽
          </text>
          <text x={682} y={88} className="cc-host-num">
            받음 {f.delivered}
          </text>

          {/* 그래프 */}
          <text x={G.x0} y={G.y0 - 12} className="cc-part-label cc-part-label--start">
            왕복마다 보낸 양 (cwnd, 세그먼트)
          </text>
          {[0, yMax / 2, yMax].map((v) => (
            <g key={v}>
              <line x1={G.x0} y1={gy(v)} x2={G.x1} y2={gy(v)} className="cc-grid" />
              <text x={G.x0 - 6} y={gy(v) + 4} className="cc-tick cc-tick--y">
                {v}
              </text>
            </g>
          ))}
          {[1, 10, 20, 30, 40, 50, 60, 70, 80].map((r) => (
            <text key={r} x={gx(r - 1)} y={G.y1 + 16} className="cc-tick">
              {r}
            </text>
          ))}
          <text x={G.x1} y={G.y1 + 30} className="cc-tick cc-tick--end">
            왕복 →
          </text>
          <line x1={G.x0} y1={gy(pipe)} x2={G.x1} y2={gy(pipe)} className="cc-ref" />
          <text x={G.x1 + 4} y={gy(pipe) + (buffer > 0 && gy(pipe) - gy(pipe + buffer) < 13 ? 14 : 4)} className="cc-ref-label">
            파이프 {pipe}
          </text>
          {buffer > 0 && (
            <>
              <line x1={G.x0} y1={gy(pipe + buffer)} x2={G.x1} y2={gy(pipe + buffer)} className="cc-ref cc-ref--full" />
              <text x={G.x1 + 4} y={gy(pipe + buffer) + 4} className="cc-ref-label">
                +버퍼 {pipe + buffer}
              </text>
            </>
          )}
          {shown
            .filter((x) => x.phase === 'wait')
            .map((x) => (
              <rect
                key={x.r}
                x={gx(x.r) - (G.x1 - G.x0) / ROUNDS / 2}
                y={G.y0}
                width={(G.x1 - G.x0) / ROUNDS}
                height={G.y1 - G.y0}
                className="cc-wait"
              />
            ))}
          <path d={ssPath} className="cc-ss" />
          <path d={cwndPath} className="cc-line" />
          {shown
            .filter((x) => x.dropped > 0)
            .map((x) => {
              const cx = gx(x.r);
              const cy = gy(x.sent);
              return <path key={x.r} d={`M${cx - 4} ${cy - 4}l8 8m0 -8l-8 8`} className="cc-loss" />;
            })}
          <line x1={gx(step)} y1={G.y0} x2={gx(step)} y2={G.y1} className="cc-now" />
          <circle cx={gx(step)} cy={gy(f.sent)} r={4} className="cc-dot" />
        </svg>
      </div>

      <div className="viz-panel cc-panel">
        <ul className="viz-legend">
          <li>
            <svg width="18" height="12" aria-hidden="true">
              <line x1="1" y1="6" x2="17" y2="6" className="cc-line" />
            </svg>
            cwnd
          </li>
          <li>
            <svg width="18" height="12" aria-hidden="true">
              <line x1="1" y1="6" x2="17" y2="6" className="cc-ss" />
            </svg>
            ssthresh
          </li>
          <li>
            <svg width="12" height="12" aria-hidden="true">
              <path d="M2 2l8 8m0 -8l-8 8" className="cc-loss" />
            </svg>
            손실이 난 왕복
          </li>
          <li>
            <svg width="12" height="12" aria-hidden="true">
              <rect x="1" y="1" width="10" height="10" rx="2" className="cc-slot" data-on="" data-kind="queue" />
            </svg>
            버퍼에서 기다리는 패킷
          </li>
        </ul>
        <dl className="viz-readout">
          <div>
            <dt>왕복</dt>
            <dd>
              {step + 1} / {ROUNDS} ({PHASE_NAMES[f.phase]})
            </dd>
          </div>
          <div>
            <dt>cwnd · ssthresh</dt>
            <dd>
              {f.sent} · {Number.isFinite(f.ssthresh) ? f.ssthresh : '아직 없음'}
            </dd>
          </div>
          <div>
            <dt>지금까지 링크 사용률</dt>
            <dd>{(util * 100).toFixed(1)}%</dd>
          </div>
          <div>
            <dt>지금까지 버린 패킷</dt>
            <dd>{f.totalDropped}개</dd>
          </div>
          <div>
            <dt>이번 왕복 시간</dt>
            <dd>{f.phase === 'wait' ? '타이머 대기' : `빈 망의 ${times(f.dur)}`}</dd>
          </div>
        </dl>
        <div>
          <p className="viz-step__title">{note.title}</p>
          <p className="viz-step__body">{note.body}</p>
        </div>
      </div>

      <StepControls stepper={stepper} variant="slider" />
    </div>
  );
}
