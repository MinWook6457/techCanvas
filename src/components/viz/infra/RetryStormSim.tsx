import { useRef, useState } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import { FRAMES, PARAMS, simulate, type BreakerState, type Result, type Strategy } from './retryModel';
import './RetryStormSim.css';

const P = PARAMS;
const NAMES: Record<Strategy, string> = {
  none: '재시도 없음',
  immediate: '즉시 재시도',
  backoff: '백오프+지터',
  breaker: '서킷 브레이커',
};
const STATE_NAMES: Record<BreakerState, string> = { closed: '닫힘', open: '열림', half: '반열림' };
const STRATS = Object.keys(NAMES) as Strategy[];

// 네 전략 모두 미리 계산해 둔다(시드 고정이라 서버와 브라우저에서 같다).
const RESULTS = Object.fromEntries(STRATS.map((s) => [s, simulate(s)])) as Record<Strategy, Result>;

const BUCKET = 0.5; // 막대 하나가 묶는 시간(초)
const NB = Math.round(P.duration / BUCKET);
const X0 = 48;
const PX = 22.4; // 1초당 픽셀
const TOP = 34;
const BOT = 214;
const MAX_RATE = 800;
const LANE = 236;
const x = (t: number) => X0 + t * PX;
const y = (rate: number) => BOT - (Math.min(rate, MAX_RATE) / MAX_RATE) * (BOT - TOP);

interface Bucket {
  t: number;
  orig: number;
  retry: number;
  ok: number;
}

function buckets(r: Result): Bucket[] {
  const out: Bucket[] = Array.from({ length: NB }, (_, b) => ({ t: b * BUCKET, orig: 0, retry: 0, ok: 0 }));
  for (const tk of r.ticks) {
    const b = Math.min(NB - 1, Math.floor(tk.t / BUCKET + 1e-9));
    out[b]!.orig += tk.arrivedOrig / BUCKET;
    out[b]!.retry += tk.arrivedRetry / BUCKET;
    out[b]!.ok += tk.ok / BUCKET;
  }
  return out;
}
const BUCKETS = Object.fromEntries(STRATS.map((s) => [s, buckets(RESULTS[s])])) as Record<Strategy, Bucket[]>;

function explain(s: Strategy, r: Result, t: number, state: BreakerState): { title: string; body: string } {
  const ratio = (r.arrivedTotal / r.originals).toFixed(2);
  const rec = r.recoveredAt;
  if (t < P.outageFrom) {
    return {
      title: '평소',
      body: `클라이언트들이 초당 ${P.rate}건을 보내고 서버는 초당 ${P.capacity}건까지 처리합니다. ${P.outageFrom}초부터 ${P.outageTo}초까지 서버 처리 능력이 초당 ${P.outageCapacity}건으로 떨어집니다. 클라이언트는 ${P.timeout}초 안에 응답이 없으면 실패로 봅니다.`,
    };
  }
  const during = t < P.outageTo;
  const recovered = rec !== null && t >= rec;
  const recTitle = recovered ? `${rec}초에 회복` : t >= P.duration ? `${P.duration}초까지 회복 못 함` : '장애는 끝났지만 아직 회복 전';
  const total = `${P.duration}초 동안 서버에 온 요청은 원래 요청의 ${ratio}배이고 원래 요청의 ${pct(r)}가 성공합니다.`;
  if (s === 'none') {
    return during
      ? {
          title: '재시도 없이 실패를 그대로 받아들임',
          body: `대기열이 차서 ${P.timeout}초 안에 응답을 못 받은 요청과 거절된 요청이 실패합니다. 재시도가 없으니 서버에 오는 양은 그대로 초당 ${P.rate}건입니다.`,
        }
      : {
          title: recTitle,
          body: `장애가 끝나자 서버가 쌓인 대기열을 비우고 ${recovered ? '정상으로 돌아왔습니다' : '있습니다'}. 장애 동안 들어온 요청은 실패로 남았습니다. ${total}`,
        };
  }
  if (s === 'immediate') {
    return during
      ? {
          title: '실패하자마자 다시 보냄',
          body: `거절(503)을 받으면 바로, 타임아웃이 나면 그 자리에서 다시 보냅니다. 서버에 오는 양이 초당 ${P.rate}건에서 수백 건으로 불어났습니다. 거절하는 데도 일이 들어서 서버는 거절만 하다가 실제 처리를 거의 못 합니다.`,
        }
      : {
          title: recTitle,
          body: recovered
            ? `재시도가 잦아들며 ${rec}초에 정상이 됐습니다. ${total}`
            : `처리 능력은 ${P.outageTo}초에 돌아왔지만 재시도가 계속 밀려와 서버가 여전히 거절만 합니다. 장애의 원인은 사라졌는데 재시도가 장애를 붙잡고 있습니다. ${total}`,
        };
  }
  if (s === 'backoff') {
    return during
      ? {
          title: '기다렸다가 흩어서 다시 보냄',
          body: `첫 재시도 전에는 0초부터 ${P.backoffBase}초 사이, 다음에는 ${P.backoffBase * 2}초, 그다음에는 ${P.backoffBase * 4}초 사이에서 무작위로 골라 기다립니다. 재시도가 한 시점에 몰리지 않고 퍼집니다. 사용자 요청 하나에 ${P.deadline}초까지만 기다리므로 그 안에 끝낼 수 없는 재시도는 보내지 않습니다.`,
        }
      : {
          title: recTitle,
          body: `장애가 끝난 뒤에도 늦게 출발한 재시도가 조금 남아 서버를 누릅니다.${recovered ? ` ${rec}초에 정상이 됐습니다.` : ''} ${total}`,
        };
  }
  if (state === 'open') {
    return {
      title: '브레이커 열림: 부르지 않고 바로 실패',
      body: `최근 ${P.cbWindow}초 동안의 호출 가운데 ${P.cbThreshold * 100}% 이상이 실패해서 브레이커가 열렸습니다. 열려 있는 ${P.cbWait}초 동안은 서버를 부르지 않고 바로 실패를 돌려줍니다. 서버는 그사이 대기열을 비웁니다.`,
    };
  }
  if (state === 'half') {
    return {
      title: '반열림: 시험 호출만 보냄',
      body: `시험 호출 ${P.cbHalfOpenCalls}건만 서버로 보내고 나머지는 계속 막습니다. 시험 호출의 실패율이 ${P.cbThreshold * 100}% 아래면 닫고 아니면 다시 엽니다.`,
    };
  }
  return during
    ? {
        title: '브레이커 닫힘: 평소처럼 호출',
        body: `재시도는 백오프+지터와 같습니다. 브레이커는 최근 ${P.cbWindow}초의 결과를 세다가 ${P.cbMinCalls}건 이상 중 ${P.cbThreshold * 100}% 넘게 실패하면 열립니다.`,
      }
    : {
        title: recTitle,
        body: `시험 호출이 성공해 브레이커가 닫혔습니다. 열려 있는 동안 서버에 거의 아무것도 보내지 않았고 막힌 요청은 바로 실패로 돌려줬습니다. ${total}`,
      };
}

function pct(r: Result): string {
  return `${((100 * r.succeeded) / r.originals).toFixed(1)}%`;
}

interface Props {
  autoPlay?: boolean;
  initial?: Strategy;
}

export default function RetryStormSim({ autoPlay = true, initial = 'immediate' }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [strategy, setStrategy] = useState<Strategy>(initial);
  const stepper = useStepper(FRAMES, { interval: 60 });
  useAutoStart(rootRef, () => stepper.playFrom(0), autoPlay);

  const r = RESULTS[strategy];
  const bs = BUCKETS[strategy];
  const step = Math.min(stepper.step, FRAMES - 1);
  const t = Math.round(step * P.dt * 10) / 10;
  const tick = r.ticks[step]!;
  const shownTicks = r.ticks.slice(0, step + 1);
  const sent = (step + 1) * P.rate * P.dt;
  const okSoFar = shownTicks.reduce((a, k) => a + k.ok, 0);
  const arrivedSoFar = shownTicks.reduce((a, k) => a + k.arrivedOrig + k.arrivedRetry, 0);
  const recShown = r.recoveredAt !== null && t >= r.recoveredAt;
  const note = explain(strategy, r, t, tick.breaker);

  const okPath = bs
    .filter((b) => b.t + BUCKET <= t + 1e-9)
    .map((b, i) => `${i === 0 ? 'M' : 'L'}${x(b.t + BUCKET / 2).toFixed(1)} ${y(b.ok).toFixed(1)}`)
    .join(' ');
  const capPath = `M${x(0)} ${y(P.capacity)} H${x(P.outageFrom)} V${y(P.outageCapacity)} H${x(P.outageTo)} V${y(P.capacity)} H${x(P.duration)}`;

  // 브레이커 상태 띠: 바뀐 지점마다 구간을 만든다
  const segs: { from: number; to: number; s: BreakerState }[] = [];
  if (strategy === 'breaker') {
    let cur: BreakerState = 'closed';
    let from = 0;
    for (const tr of r.transitions) {
      if (tr.t > t) break;
      segs.push({ from, to: tr.t, s: cur });
      cur = tr.to;
      from = tr.t;
    }
    segs.push({ from, to: t, s: cur });
  }

  return (
    <div className="viz cb" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="재시도 전략">
          {STRATS.map((s) => (
            <button key={s} type="button" aria-pressed={strategy === s} onClick={() => setStrategy(s)}>
              {NAMES[s]}
            </button>
          ))}
        </div>
      </div>

      <div className="viz-stage viz-stage--scroll cb-stage">
        <svg
          viewBox="0 0 740 290"
          role="img"
          aria-label={`${NAMES[strategy]}. ${t.toFixed(1)}초까지 원래 요청 ${sent}건, 서버에 도착한 요청 ${arrivedSoFar}건, 성공 응답 ${okSoFar}건. ${recShown ? `${r.recoveredAt}초에 회복.` : ''}${strategy === 'breaker' ? ` 브레이커 ${STATE_NAMES[tick.breaker]}.` : ''}`}
        >
          <text x={X0} y={18} className="cb-title">
            서버에 도착한 요청 (초당)
          </text>
          <rect x={x(P.outageFrom)} y={TOP} width={x(P.outageTo) - x(P.outageFrom)} height={BOT - TOP} className="cb-outage" />
          <text x={x((P.outageFrom + P.outageTo) / 2)} y={TOP + 14} className="cb-outage-label">
            장애: 처리 능력 초당 {P.outageCapacity}건
          </text>

          {[0, 200, 400, 600, 800].map((v) => (
            <g key={v}>
              <line x1={X0} y1={y(v)} x2={x(P.duration)} y2={y(v)} className="cb-grid" />
              <text x={X0 - 6} y={y(v) + 4} className="cb-tick-y">
                {v}
              </text>
            </g>
          ))}

          {bs.map((b) =>
            b.t + BUCKET <= t + 1e-9 ? (
              <g key={b.t}>
                <rect x={x(b.t) + 1} y={y(b.orig)} width={PX * BUCKET - 2} height={BOT - y(b.orig)} className="cb-orig" />
                {b.retry > 0 && (
                  <rect
                    x={x(b.t) + 1}
                    y={y(b.orig + b.retry)}
                    width={PX * BUCKET - 2}
                    height={y(b.orig) - y(b.orig + b.retry)}
                    className="cb-retry"
                  />
                )}
              </g>
            ) : null,
          )}

          <path d={capPath} className="cb-cap" />
          <text x={x(P.duration) - 2} y={y(P.capacity) - 5} className="cb-cap-label">
            처리 능력 {P.capacity}/s
          </text>
          {okPath && <path d={okPath} className="cb-ok" />}
          <line x1={X0} y1={BOT} x2={x(P.duration)} y2={BOT} className="cb-axis" />

          {recShown && (
            <g>
              <line x1={x(r.recoveredAt!)} y1={TOP} x2={x(r.recoveredAt!)} y2={BOT} className="cb-rec" />
              <text x={x(r.recoveredAt!) + 4} y={TOP + 30} className="cb-rec-label">
                ✓ {r.recoveredAt}초 회복
              </text>
            </g>
          )}

          {/* 브레이커 상태 띠 */}
          <text x={X0 - 6} y={LANE + 14} className="cb-tick-y">
            브레이커
          </text>
          {strategy === 'breaker' ? (
            segs.map((g, i) =>
              g.to > g.from ? (
                <g key={i}>
                  <rect x={x(g.from)} y={LANE} width={x(g.to) - x(g.from)} height={20} className={`cb-state cb-state--${g.s}`} />
                  {x(g.to) - x(g.from) > 30 && (
                    <text x={(x(g.from) + x(g.to)) / 2} y={LANE + 14} className={`cb-state-label cb-state-label--${g.s}`}>
                      {STATE_NAMES[g.s]}
                    </text>
                  )}
                </g>
              ) : null,
            )
          ) : (
            <text x={X0 + 4} y={LANE + 14} className="cb-state-none">
              없음
            </text>
          )}

          {Array.from({ length: P.duration / 5 + 1 }, (_, k) => (
            <text key={k} x={x(k * 5)} y={280} className="cb-tick">
              {k * 5}초
            </text>
          ))}
          <line x1={x(t)} y1={TOP - 4} x2={x(t)} y2={LANE + 22} className="cb-now" />
        </svg>
      </div>

      <div className="viz-panel cb-panel">
        <ul className="viz-legend">
          <li>
            <span className="cb-key cb-key--orig" />
            원래 요청
          </li>
          <li>
            <span className="cb-key cb-key--retry" />
            재시도
          </li>
          <li>
            <span className="cb-key cb-key--ok" />
            제때 성공한 응답
          </li>
          <li>
            <span className="cb-key cb-key--cap" />
            서버 처리 능력
          </li>
        </ul>
        <dl className="viz-readout">
          <div>
            <dt>성공 응답 / 원래 요청</dt>
            <dd>
              {okSoFar} / {sent}
            </dd>
          </div>
          <div>
            <dt>서버에 도착한 요청</dt>
            <dd>
              {arrivedSoFar}건 ({(arrivedSoFar / sent).toFixed(2)}배)
            </dd>
          </div>
          <div>
            <dt>서버 대기열</dt>
            <dd>{tick.queue}건</dd>
          </div>
          <div>
            <dt>회복</dt>
            <dd>{recShown ? `${r.recoveredAt}초` : t >= P.duration ? '못 함' : '–'}</dd>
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
