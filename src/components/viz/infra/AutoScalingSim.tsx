import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useAutoStart } from '../shared/useStepper';
import {
  DEFAULTS,
  DT,
  HISTORY_SPAN,
  METRIC_PERIOD,
  PER_SERVER,
  SCALE_IN_WINDOW,
  SLOW_AT,
  SPIKE_DURATION,
  SPIKE_FACTOR,
  count,
  createSim,
  isSpiking,
  neededFor,
  spike,
  step,
  type Decision,
  type Params,
  type Point,
  type Sim,
} from './autoScalingSimModel';
import './AutoScalingSim.css';

/** 화면에서 한 칸(DT 초)을 넘기는 간격(ms). 1분이 1.2초쯤에 지나간다. */
const TICK_MS = 100;
const MAX_SLOTS = 12;

const num = (n: number) => Math.round(n).toLocaleString('ko-KR');

function duration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  if (m === 0) return `${s}초`;
  return s === 0 ? `${m}분` : `${m}분 ${s}초`;
}

function verdict(sim: Sim, params: Params): { tone: 'good' | 'warn' | 'bad' | 'idle'; title: string; body: string } {
  const booting = count(sim.servers, 'booting');
  const running = count(sim.servers, 'running');
  if (sim.load > sim.cap + 1e-9)
    return {
      tone: 'bad',
      title: '용량 부족',
      body: `서버 ${running}대가 감당하는 양보다 초당 ${num(sim.load - sim.cap)}건이 더 들어옵니다. 넘친 요청은 실패합니다. ${
        booting > 0
          ? `주문한 서버 ${booting}대가 켜질 때까지는 손쓸 방법이 없습니다.`
          : '오토스케일러는 다음 지표가 모일 때까지 이 사실을 모릅니다.'
      }`,
    };
  if (sim.cpu > SLOW_AT)
    return {
      tone: 'warn',
      title: '버티는 중',
      body: `실패는 없지만 CPU가 ${SLOW_AT}%를 넘어 응답이 느려집니다. 조금만 더 몰리면 넘칩니다.`,
    };
  if (booting > 0)
    return {
      tone: 'good',
      title: '늘리는 중',
      body: `지금 있는 서버로 감당하고 있습니다. 새 서버 ${booting}대가 켜지면 CPU가 더 내려갑니다.`,
    };
  if (running > neededFor(sim.load, params.target) && running > params.min)
    return {
      tone: 'idle',
      title: '서버가 남는다',
      body: `지금 부하에는 ${neededFor(sim.load, params.target)}대면 됩니다. 남는 서버의 요금은 계속 나갑니다. 낮은 상태가 ${duration(
        SCALE_IN_WINDOW,
      )} 이어져야 줄입니다.`,
    };
  return {
    tone: 'good',
    title: '여유 있음',
    body: 'CPU가 목표 근처이거나 그보다 낮습니다. 요청은 모두 제때 처리됩니다.',
  };
}

function decisionText(d: Decision | null, params: Params): string {
  if (!d) return `아직 첫 지표가 모이지 않았습니다. 지표는 ${duration(METRIC_PERIOD)}에 한 번 모입니다.`;
  const capped = d.raw > d.desired ? ` 계산은 ${d.raw}대지만 최대 대수 ${params.max}대에 막혔습니다.` : '';
  switch (d.kind) {
    case 'out':
      return `${d.delta}대를 주문했습니다. 주문은 바로 들어가지만 켜져서 요청을 받기까지 걸리는 시간은 ${duration(params.boot)}입니다.${capped}`;
    case 'in':
      return `낮은 상태가 ${duration(SCALE_IN_WINDOW)} 이어졌습니다. ${d.delta}대를 반납합니다. 처리 중인 요청을 마친 뒤 끕니다.`;
    case 'wait':
      return `줄여도 되는 값이 나왔지만 지켜봅니다. 낮은 상태 ${d.lowStreak}분째이고, ${duration(SCALE_IN_WINDOW)}을 채워야 줄입니다.`;
    default:
      return capped ? `더 늘리지 않습니다.${capped}` : '지금 대수(주문한 서버 포함)가 계산과 같습니다. 그대로 둡니다.';
  }
}

/** 최근 15분의 들어온 양과 처리 가능량. 들어온 양이 더 높은 구간(실패)은 붉게 칠한다. */
function Chart({ history }: { history: Point[] }) {
  const W = 600;
  const H = 120;
  const last = history[history.length - 1]!;
  const t0 = Math.max(0, last.t - HISTORY_SPAN);
  const peak = Math.max(400, ...history.map((p) => Math.max(p.load, p.cap)));
  const top = Math.ceil((peak * 1.1) / 200) * 200;
  const x = (t: number) => ((t - t0) / HISTORY_SPAN) * W;
  const y = (v: number) => H - (v / top) * H;

  // 값이 계단처럼 바뀌므로 계단 모양 선으로 그린다
  const stairs = (pick: (p: Point) => number) =>
    history
      .map((p, i) => {
        const px = x(p.t).toFixed(1);
        const py = y(pick(p)).toFixed(1);
        return i === 0 ? `M${px},${py}` : `V${py}H${px}`;
      })
      .join('');

  const dx = (DT / HISTORY_SPAN) * W;
  const deficits = history.filter((p) => p.load > p.cap + 1e-9 && p.t > t0);

  return (
    <div className="as-chart">
      <span className="as-chart__top">초당 {num(top)}건</span>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        {deficits.map((p) => (
          <rect key={p.t} className="as-chart__lack" x={x(p.t) - dx} y={y(p.load)} width={dx + 0.5} height={y(p.cap) - y(p.load)} />
        ))}
        <path className="as-chart__cap" d={stairs((p) => p.cap)} />
        <path className="as-chart__load" d={stairs((p) => p.load)} />
      </svg>
      <span className="as-chart__axis">
        <span>{t0 === 0 ? '시작' : `${duration(HISTORY_SPAN)} 전`}</span>
        <span>시간 →</span>
      </span>
    </div>
  );
}

interface Props {
  autoPlay?: boolean;
}

export default function AutoScalingSim({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [params, setParams] = useState<Params>(DEFAULTS);
  const [sim, setSim] = useState<Sim>(() => createSim(DEFAULTS));
  const [running, setRunning] = useState(false);

  // 타이머 안에서 항상 최신 설정을 쓰도록 ref 로 들고 있는다
  const latest = useRef(params);
  latest.current = params;

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setSim((s) => step(s, latest.current)), TICK_MS);
    return () => window.clearInterval(id);
  }, [running]);

  useAutoStart(rootRef, () => setRunning(true), autoPlay);

  const set = (patch: Partial<Params>) =>
    setParams((p) => {
      const next = { ...p, ...patch };
      // 최소가 최대를 넘지 않게 서로 밀어 준다
      if (patch.min !== undefined && next.min > next.max) next.max = next.min;
      if (patch.max !== undefined && next.max < next.min) next.min = next.max;
      return next;
    });

  const up = count(sim.servers, 'running');
  const booting = count(sim.servers, 'booting');
  const draining = count(sim.servers, 'draining');
  const spiking = isSpiking(sim);
  const status = verdict(sim, params);
  const d = sim.decision;
  const total = sim.ok + sim.slow + sim.failed;
  const share = (n: number) => (total === 0 ? '' : ` (${((n / total) * 100).toFixed(0)}%)`);
  const slots = Math.max(MAX_SLOTS, sim.servers.length);

  return (
    <div className="viz as" ref={rootRef}>
      <div className="viz-toolbar as-toolbar">
        <label className="viz-field">
          들어오는 요청
          <input
            className="viz-range"
            type="range"
            min={50}
            max={600}
            step={10}
            value={params.load}
            onChange={(e) => set({ load: Number(e.target.value) })}
          />
          <output>초당 {params.load}건</output>
        </label>
        <label className="viz-field">
          목표 CPU
          <input
            className="viz-range"
            type="range"
            min={30}
            max={90}
            step={5}
            value={params.target}
            onChange={(e) => set({ target: Number(e.target.value) })}
          />
          <output>{params.target}%</output>
        </label>
        <label className="viz-field">
          서버 켜지는 시간
          <input
            className="viz-range"
            type="range"
            min={30}
            max={300}
            step={30}
            value={params.boot}
            onChange={(e) => set({ boot: Number(e.target.value) })}
          />
          <output>{duration(params.boot)}</output>
        </label>
        <label className="viz-field">
          최소 대수
          <input
            className="viz-range"
            type="range"
            min={1}
            max={8}
            step={1}
            value={params.min}
            onChange={(e) => set({ min: Number(e.target.value) })}
          />
          <output>{params.min}대</output>
        </label>
        <label className="viz-field">
          최대 대수
          <input
            className="viz-range"
            type="range"
            min={2}
            max={MAX_SLOTS}
            step={1}
            value={params.max}
            onChange={(e) => set({ max: Number(e.target.value) })}
          />
          <output>{params.max}대</output>
        </label>
      </div>

      <div
        className="viz-stage as-stage"
        role="img"
        aria-label={`서버 ${up}대가 일하는 중, ${booting}대는 켜지는 중, ${draining}대는 반납 중. 초당 ${num(sim.load)}건이 들어오고 ${num(
          sim.cap,
        )}건까지 처리할 수 있습니다. 평균 CPU ${sim.cpu.toFixed(0)}%, 목표 ${params.target}%. 지금까지 실패한 요청 ${num(sim.failed)}건.`}
      >
        <section>
          <h4>
            서버 그룹 <b>{up}</b>대 일하는 중
            {booting > 0 && (
              <>
                {' '}
                · <b>{booting}</b>대 켜지는 중
              </>
            )}
            {draining > 0 && (
              <>
                {' '}
                · <b>{draining}</b>대 반납 중
              </>
            )}
          </h4>
          <ol className="as-servers">
            {Array.from({ length: slots }, (_, i) => {
              const s = sim.servers[i];
              if (!s) return <li key={`empty-${i}`} data-state={i < params.max ? 'empty' : 'blocked'} />;
              if (s.state === 'running') {
                const tone = sim.load > sim.cap + 1e-9 ? 'full' : sim.cpu > SLOW_AT ? 'hot' : 'ok';
                return (
                  <li key={s.id} data-state="running" data-tone={tone}>
                    <span className="as-servers__fill" style={{ height: `${sim.cpu}%` } as CSSProperties} />
                    <span className="as-servers__label">{sim.cpu.toFixed(0)}%</span>
                  </li>
                );
              }
              return (
                <li key={s.id} data-state={s.state}>
                  <span className="as-servers__fill" style={{ height: `${(1 - s.left / s.total) * 100}%` } as CSSProperties} />
                  <span className="as-servers__label">{s.state === 'booting' ? '켜는 중' : '반납'}</span>
                </li>
              );
            })}
          </ol>
        </section>

        <section>
          <h4>
            들어오는 양 <b>{num(sim.load)}</b> · 처리 가능량 <b>{num(sim.cap)}</b> (초당)
            {spiking && <span className="as-spike"> 급증 중</span>}
          </h4>
          <Chart history={sim.history} />
          <ul className="viz-legend as-legend">
            <li>
              <i style={{ '--swatch': 'var(--s2)' } as CSSProperties} />
              들어오는 양
            </li>
            <li>
              <i style={{ '--swatch': 'var(--s1)' } as CSSProperties} />
              처리 가능량 (서버 한 대 = 초당 {PER_SERVER}건)
            </li>
            <li>
              <i style={{ '--swatch': 'var(--critical)' } as CSSProperties} />
              넘쳐서 실패
            </li>
          </ul>
        </section>
      </div>

      <div className="viz-panel as-panel">
        <div className="as-cpu">
          <div className="as-cpu__row">
            <span>지금 실제 CPU</span>
            <span className="as-cpu__track">
              <span className="as-cpu__bar" data-kind="real" style={{ width: `${sim.cpu}%` }} />
              <span className="as-cpu__target" style={{ left: `${params.target}%` }} />
            </span>
            <b>{sim.cpu.toFixed(0)}%</b>
          </div>
          <div className="as-cpu__row">
            <span>모니터링에 올라온 값</span>
            <span className="as-cpu__track">
              <span className="as-cpu__bar" data-kind="seen" style={{ width: `${sim.metricCpu ?? 0}%` }} />
              <span className="as-cpu__target" style={{ left: `${params.target}%` }} />
            </span>
            <b>{sim.metricCpu === null ? '–' : `${sim.metricCpu.toFixed(0)}%`}</b>
          </div>
          <p className="as-cpu__note">
            세로선이 목표 {params.target}%입니다. 아래 값은 {duration(METRIC_PERIOD)}에 한 번, 지난 {duration(METRIC_PERIOD)}의 평균으로
            바뀝니다.
          </p>
        </div>

        <div className="as-decision">
          <p className="as-decision__formula">
            <span>필요한 대수</span>{' '}
            {d ? (
              <code>
                ceil({d.running} × {d.cpu.toFixed(0)}% ÷ {d.target}%) = {d.raw}대
              </code>
            ) : (
              <code>ceil(지금 대수 × 지금 CPU ÷ 목표 CPU)</code>
            )}
          </p>
          <p className="viz-step__body">{decisionText(d, params)}</p>
        </div>

        <dl className="viz-readout">
          <div>
            <dt>제때 처리</dt>
            <dd>
              {num(sim.ok)}건{share(sim.ok)}
            </dd>
          </div>
          <div>
            <dt>느리게 처리</dt>
            <dd>
              {num(sim.slow)}건{share(sim.slow)}
            </dd>
          </div>
          <div>
            <dt>실패</dt>
            <dd data-bad={sim.failed > 0 || undefined}>
              {num(sim.failed)}건{share(sim.failed)}
            </dd>
          </div>
          <div>
            <dt>서버를 빌린 시간</dt>
            <dd>{num(sim.serverSeconds / 60)}대·분</dd>
          </div>
          <div>
            <dt>경과</dt>
            <dd>{duration(sim.time)}</dd>
          </div>
        </dl>

        <div className="as-verdict" data-tone={status.tone}>
          <p className="viz-step__title">{status.title}</p>
          <p className="viz-step__body">{status.body}</p>
        </div>
      </div>

      <div className="viz-controls">
        <div className="viz-controls__buttons as-buttons">
          <button className="viz-btn viz-btn--primary" type="button" onClick={() => setRunning((v) => !v)}>
            {running ? '일시정지' : '재생'}
          </button>
          <button
            className="viz-btn as-btn-spike"
            type="button"
            disabled={spiking}
            onClick={() => {
              setSim((s) => spike(s));
              setRunning(true);
            }}
          >
            트래픽 급증 ({duration(SPIKE_DURATION)}간 {SPIKE_FACTOR}배)
          </button>
          <button className="viz-btn" type="button" onClick={() => setSim(createSim(params))}>
            처음부터
          </button>
          <button
            className="viz-btn"
            type="button"
            onClick={() => {
              setParams(DEFAULTS);
              setSim(createSim(DEFAULTS));
            }}
          >
            기본 설정으로
          </button>
        </div>
      </div>
    </div>
  );
}
