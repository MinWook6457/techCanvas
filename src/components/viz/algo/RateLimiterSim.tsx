import { useMemo, useRef, useState } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import {
  DEFAULT_BURST,
  DT,
  DURATION,
  FRAMES,
  LIMIT,
  MAX_BURST,
  RATE,
  WINDOW,
  decide,
  makeTrace,
  maxPassedInWindow,
  remainingAt,
  stackRows,
  type Algo,
} from './rateLimit';
import './RateLimiterSim.css';

const TRACE = makeTrace();
const X0 = 44;
const PX = 56; // 1초당 픽셀
const AXIS = 140;
const CHART_TOP = 226;
const CHART_BOTTOM = 290;
const x = (t: number) => X0 + t * PX;
const chartY = (v: number) => CHART_BOTTOM - (Math.max(0, v) / MAX_BURST) * (CHART_BOTTOM - CHART_TOP);

const NAMES: Record<Algo, string> = { fixed: '고정 윈도우', sliding: '슬라이딩 윈도우', bucket: '토큰 버킷' };

function explain(algo: Algo, t: number, burst: number): { title: string; body: string } {
  if (algo === 'fixed') {
    return t >= 3.3
      ? {
          title: '경계에서 두 배가 통과',
          body: '2.7초부터 3.3초 사이를 보세요. 3초 경계 바로 앞에서 5건, 바로 뒤에서 또 5건이 통과했습니다. 칸마다 보면 5건씩 지켰지만 0.5초 남짓한 사이에 10건이 지나갔습니다.',
        }
      : {
          title: '1초마다 칸을 새로 연다',
          body: '0~1초, 1~2초처럼 시계에 맞춘 칸마다 통과 수를 셉니다. 5건이 차면 그 칸이 끝날 때까지 거절하고, 다음 칸이 열리면 바로 5건을 다시 받습니다.',
        };
  }
  if (algo === 'sliding') {
    return {
      title: '지금부터 1초 전까지를 센다',
      body: '칸을 시계에 맞추지 않고 요청이 올 때마다 직전 1초 동안 통과한 수를 셉니다. 음영이 그 1초입니다. 어디서 잘라 보아도 1초에 5건을 넘지 않으므로 경계의 두 배 문제가 없습니다.',
    };
  }
  return {
    title: `토큰 ${burst}개까지 한꺼번에, 그 뒤로는 초당 ${RATE}개`,
    body: `버킷은 초당 ${RATE}개씩 토큰을 채우고 ${burst}개에서 넘치면 버립니다. 요청 하나가 토큰 하나를 씁니다. 쉬는 동안 모아 둔 토큰만큼은 몰려와도 통과하고, 다 쓰면 채워지는 속도로만 받습니다. 버킷 크기를 바꿔 보세요.`,
  };
}

interface Props {
  autoPlay?: boolean;
}

export default function RateLimiterSim({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [algo, setAlgo] = useState<Algo>('fixed');
  const [burst, setBurst] = useState(DEFAULT_BURST);
  const stepper = useStepper(FRAMES, { interval: DT * 1000 });
  useAutoStart(rootRef, () => stepper.playFrom(0), autoPlay);

  const t = Math.min(DURATION, stepper.step * DT);
  const ok = useMemo(() => decide(algo, TRACE, burst), [algo, burst]);
  const rows = useMemo(() => {
    const passIdx = TRACE.map((_, i) => i).filter((i) => ok[i]);
    const rejIdx = TRACE.map((_, i) => i).filter((i) => !ok[i]);
    const r = new Array<number>(TRACE.length).fill(0);
    stackRows(passIdx.map((i) => x(TRACE[i]!)), 9).forEach((row, k) => (r[passIdx[k]!] = row));
    stackRows(rejIdx.map((i) => x(TRACE[i]!)), 9).forEach((row, k) => (r[rejIdx[k]!] = row));
    return r;
  }, [ok]);
  const series = useMemo(
    () => Array.from({ length: FRAMES }, (_, f) => remainingAt(algo, TRACE, ok, Math.min(DURATION, f * DT), burst)),
    [algo, ok, burst],
  );

  let passed = 0;
  let rejected = 0;
  TRACE.forEach((at, i) => {
    if (at > t) return;
    if (ok[i]) passed++;
    else rejected++;
  });
  const peak = maxPassedInWindow(TRACE, ok, WINDOW, t);
  const left = series[stepper.step] ?? 0;
  const cap = algo === 'bucket' ? burst : LIMIT;
  const note = explain(algo, t, burst);

  const linePath = series
    .slice(0, stepper.step + 1)
    .map((v, f) => `${f === 0 ? 'M' : 'L'}${x(f * DT).toFixed(1)} ${chartY(v).toFixed(1)}`)
    .join(' ');

  // 고정 윈도우: 칸마다 지금까지 통과한 수
  const perWindow = Array.from({ length: DURATION }, (_, w) =>
    TRACE.filter((at, i) => ok[i] && at <= t && Math.floor(at / WINDOW) === w).length,
  );
  const recent = TRACE.filter((at, i) => ok[i] && at <= t && at > t - WINDOW).length;

  return (
    <div className="viz rt" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="레이트 리미터 알고리즘">
          {(Object.keys(NAMES) as Algo[]).map((a) => (
            <button key={a} type="button" aria-pressed={algo === a} onClick={() => setAlgo(a)}>
              {NAMES[a]}
            </button>
          ))}
        </div>
        <label className="viz-field" data-off={algo !== 'bucket' || undefined}>
          버킷 크기
          <input
            className="viz-range"
            type="range"
            min={1}
            max={MAX_BURST}
            step={1}
            value={burst}
            disabled={algo !== 'bucket'}
            onChange={(e) => setBurst(Number(e.target.value))}
          />
          <output>{algo === 'bucket' ? `${burst}개` : '–'}</output>
        </label>
        <span className="rt-limit">허용량: 1초에 {LIMIT}건</span>
      </div>

      <div className="viz-stage viz-stage--scroll rt-stage">
        <svg
          viewBox="0 0 740 314"
          role="img"
          aria-label={`${NAMES[algo]}${algo === 'bucket' ? `, 버킷 크기 ${burst}` : ''}. ${t.toFixed(1)}초까지 요청 ${passed + rejected}건 중 통과 ${passed}건, 거절 ${rejected}건. 아무 1초 동안 가장 많이 통과한 수 ${peak}건.`}
        >
          {/* 칸과 눈금 */}
          {Array.from({ length: DURATION }, (_, w) => (
            <rect
              key={w}
              x={x(w)}
              y={30}
              width={PX}
              height={AXIS - 30}
              className="rt-win"
              data-odd={w % 2 === 1 || undefined}
              data-show={algo === 'fixed' || undefined}
            />
          ))}
          {Array.from({ length: DURATION + 1 }, (_, s) => (
            <g key={s}>
              <line x1={x(s)} y1={AXIS} x2={x(s)} y2={AXIS + 5} className="rt-axis" />
              <text x={x(s)} y={200} className="rt-tick">
                {s}초
              </text>
            </g>
          ))}
          {algo === 'fixed' &&
            perWindow.map((n, w) =>
              w * WINDOW <= t ? (
                <text key={w} x={x(w + 0.5)} y={22} className="rt-count" data-full={n >= LIMIT || undefined}>
                  {n}/{LIMIT}
                </text>
              ) : null,
            )}
          {algo === 'sliding' && (
            <g>
              <rect x={x(Math.max(0, t - WINDOW))} y={30} width={x(t) - x(Math.max(0, t - WINDOW))} height={AXIS - 30} className="rt-slide" />
              <text x={x(Math.max(0, t - WINDOW / 2))} y={22} className="rt-count" data-full={recent >= LIMIT || undefined}>
                최근 1초 {recent}/{LIMIT}
              </text>
            </g>
          )}
          <line x1={X0} y1={AXIS} x2={x(DURATION)} y2={AXIS} className="rt-axis" />
          <text x={X0 - 6} y={118} className="rt-lane">
            통과
          </text>
          <text x={X0 - 6} y={166} className="rt-lane">
            거절
          </text>

          {/* 요청 */}
          {TRACE.map((at, i) => {
            if (at > t) return null;
            const cx = x(at);
            const row = rows[i] ?? 0;
            if (ok[i]) return <circle key={i} cx={cx} cy={AXIS - 10 - row * 10} r={4} className="rt-pass" />;
            const cy = AXIS + 16 + row * 10;
            return <path key={i} d={`M${cx - 3.5} ${cy - 3.5}l7 7m0 -7l-7 7`} className="rt-reject" />;
          })}

          {/* 남은 몫 그래프 */}
          <text x={X0} y={CHART_TOP - 2} className="rt-chart-title">
            더 받을 수 있는 요청 수
          </text>
          <line x1={X0} y1={chartY(cap)} x2={x(DURATION)} y2={chartY(cap)} className="rt-cap" />
          <text x={x(DURATION) + 4} y={chartY(cap) + 4} className="rt-cap-label">
            {cap}
          </text>
          <line x1={X0} y1={CHART_BOTTOM} x2={x(DURATION)} y2={CHART_BOTTOM} className="rt-axis" />
          <text x={x(DURATION) + 4} y={CHART_BOTTOM + 4} className="rt-cap-label">
            0
          </text>
          <path d={linePath} className="rt-line" />

          {/* 지금 시각 */}
          <line x1={x(t)} y1={28} x2={x(t)} y2={CHART_BOTTOM} className="rt-now" />

          {/* 오른쪽: 지금 남은 몫 */}
          <g transform="translate(640 0)">
            <text x={40} y={22} className="rt-glyph-title">
              {algo === 'bucket' ? '버킷의 토큰' : algo === 'fixed' ? '이번 칸 남은 자리' : '최근 1초 남은 자리'}
            </text>
            {algo === 'bucket' && left < burst && (
              <g className="rt-drip">
                <circle cx={40} cy={40} r={4} />
                <text x={52} y={44} className="rt-drip-label">
                  초당 {RATE}개
                </text>
              </g>
            )}
            <path d="M8 54 V186 Q8 196 18 196 H62 Q72 196 72 186 V54" className="rt-bucket" />
            {Array.from({ length: cap }, (_, k) => {
              const col = k % 2;
              const row = Math.floor(k / 2);
              const fill = Math.max(0, Math.min(1, left - k));
              return (
                <circle
                  key={k}
                  cx={28 + col * 24}
                  cy={180 - row * 26}
                  r={10}
                  className="rt-token"
                  style={{ fillOpacity: 0.15 + fill * 0.85 }}
                />
              );
            })}
            <text x={40} y={224} className="rt-glyph-num">
              {algo === 'bucket' ? left.toFixed(1) : left}
            </text>
          </g>
        </svg>
      </div>

      <div className="viz-panel rt-panel">
        <ul className="viz-legend">
          <li>
            <svg width="12" height="12" aria-hidden="true">
              <circle cx="6" cy="6" r="4" className="rt-pass" />
            </svg>
            통과한 요청
          </li>
          <li>
            <svg width="12" height="12" aria-hidden="true">
              <path d="M2.5 2.5l7 7m0 -7l-7 7" className="rt-reject" />
            </svg>
            거절한 요청 (429)
          </li>
        </ul>
        <dl className="viz-readout">
          <div>
            <dt>통과</dt>
            <dd>{passed}건</dd>
          </div>
          <div>
            <dt>거절</dt>
            <dd>{rejected}건</dd>
          </div>
          <div>
            <dt>아무 1초 동안 통과한 최대</dt>
            <dd>
              {peak}건{peak > LIMIT ? ` (허용량의 ${(peak / LIMIT).toFixed(1)}배)` : ''}
            </dd>
          </div>
          <div>
            <dt>시각</dt>
            <dd>{t.toFixed(1)}초</dd>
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
