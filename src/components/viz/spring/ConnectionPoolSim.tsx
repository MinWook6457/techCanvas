import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useAutoStart } from '../shared/useStepper';
import {
  API_TIME,
  DEFAULTS,
  DT,
  LEAK_EVERY,
  QUEUE_SIZE,
  THREADS,
  TIMEOUT,
  averageLatency,
  busyThreads,
  connsInUse,
  createSim,
  demand,
  fitPool,
  holdTime,
  leakedConns,
  seconds,
  step,
  threadDemand,
  waitingThreads,
  type Conn,
  type Job,
  type Params,
  type Sim,
} from './connectionPool';
import './ConnectionPoolSim.css';

const MAX_RATE = 8;
const MAX_POOL = 8;
/** 비교 막대의 오른쪽 끝이 뜻하는 커넥션 수 */
const BAR_SCALE = 10;
/** 시간 초과·돌려보냄을 강조해 보여 주는 길이(틱) */
const FLASH_TICKS = 6;

type Tone = 'good' | 'warn' | 'bad';

function verdict(params: Params, sim: Sim, poolSize: number): { tone: Tone; title: string; body: string } {
  const leaked = leakedConns(sim);
  const need = demand(params);

  if (leaked > 0 && leaked >= poolSize)
    return {
      tone: 'bad',
      title: '풀이 통째로 샜음',
      body: `커넥션 ${poolSize}개가 전부 빌려 나간 채 돌아오지 않습니다. 이제 모든 요청이 ${TIMEOUT}초를 기다린 뒤 실패합니다. 설정을 되돌려도 낫지 않습니다. '처음부터'를 눌러야 풀이 돌아오는데, 실제 서버라면 재시작에 해당합니다.`,
    };
  if (leaked > 0 || params.leak)
    return {
      tone: 'bad',
      title: '커넥션이 새는 중',
      body: `${LEAK_EVERY}건 중 1건이 커넥션을 돌려주지 않고 끝납니다. 지금까지 ${leaked}개가 사라져 쓸 수 있는 커넥션은 ${Math.max(0, poolSize - leaked)}개입니다. 요청이 적어도 시간이 지나면 풀이 바닥납니다.`,
    };
  if (need > params.pool + 1e-9)
    return {
      tone: 'bad',
      title: '커넥션 풀 고갈',
      body: `동시에 필요한 커넥션이 풀 크기보다 많습니다. 스레드가 하나둘 커넥션 대기에 묶이고, ${TIMEOUT}초를 넘게 기다린 요청은 실패합니다. 스레드가 전부 묶이면 새 요청은 스레드조차 얻지 못합니다.`,
    };
  if (threadDemand(params) > THREADS + 1e-9)
    return {
      tone: 'bad',
      title: '스레드가 먼저 모자람',
      body: '커넥션은 남는데 요청 스레드가 부족합니다. 앞 글에서 본 스레드 풀 과부하입니다. 요청 수나 쿼리 시간을 줄이면 풀립니다.',
    };
  if (need > params.pool * 0.8)
    return {
      tone: 'warn',
      title: '한계 근처',
      body: '커넥션이 거의 다 나가 있습니다. 지금은 버티지만 요청이 조금만 몰리거나 쿼리가 조금만 느려져도 스레드가 줄을 서기 시작합니다.',
    };
  return {
    tone: 'good',
    title: '여유 있음',
    body: '스레드가 커넥션을 찾을 때마다 빈 커넥션이 있습니다. 기다림이 없으니 응답 시간은 요청이 하는 일의 시간과 같습니다.',
  };
}

type ThreadState = 'idle' | 'work' | 'wait' | 'db' | 'held';

function threadView(job: Job | null): { state: ThreadState; label: string; progress: number } {
  if (!job) return { state: 'idle', label: '쉬는 중', progress: 0 };
  const progress = 1 - job.left / job.total;
  if (job.phase === 'pre') return { state: 'work', label: '요청 처리', progress };
  if (job.phase === 'wait')
    return { state: 'wait', label: `커넥션 대기 ${seconds(job.total - job.left).toFixed(1)}초`, progress };
  const conn = job.conn === null ? '' : ` · conn-${job.conn + 1}`;
  if (job.phase === 'db') return { state: 'db', label: `쿼리${conn}`, progress };
  return { state: job.conn === null ? 'work' : 'held', label: `외부 API${conn}`, progress };
}

type ConnState = 'free' | 'db' | 'held' | 'leaked';

function connView(conn: Conn, threads: Sim['threads']): { state: ConnState; label: string } {
  if (conn.leaked) return { state: 'leaked', label: '누수 · 반납 안 됨' };
  if (conn.holder === null) return { state: 'free', label: '비어 있음' };
  const who = `exec-${conn.holder + 1}`;
  return threads[conn.holder]?.phase === 'api'
    ? { state: 'held', label: `${who} · 외부 API 대기` }
    : { state: 'db', label: `${who} · 쿼리 중` };
}

interface Props {
  autoPlay?: boolean;
}

export default function ConnectionPoolSim({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [params, setParams] = useState<Params>(DEFAULTS);
  const [sim, setSim] = useState<Sim>(() => createSim(DEFAULTS.pool));
  const [running, setRunning] = useState(false);

  // 타이머 안에서 항상 최신 설정을 쓰도록 ref 로 들고 있는다
  const latest = useRef(params);
  latest.current = params;

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setSim((s) => step(s, latest.current)), DT * 1000);
    return () => window.clearInterval(id);
  }, [running]);

  useAutoStart(rootRef, () => setRunning(true), autoPlay);

  const set = (patch: Partial<Params>) => setParams((p) => ({ ...p, ...patch }));
  const reset = () => setSim(createSim(params.pool));

  // 멈춰 있을 때 풀 크기를 바꿔도 바로 보이도록, 그릴 때도 설정에 맞춘다
  const conns = fitPool(sim.conns, params.pool);
  const busy = busyThreads(sim);
  const waiting = waitingThreads(sim);
  const inUse = connsInUse(sim);
  const latency = averageLatency(sim);
  const need = demand(params);
  const held = holdTime(params);
  const status = verdict(params, sim, conns.length);
  const justTimedOut = sim.tick - sim.timeoutAt < FLASH_TICKS;
  const justRejected = sim.tick - sim.rejectedAt < FLASH_TICKS;

  return (
    <div className="viz cp" ref={rootRef}>
      <div className="viz-toolbar cp-toolbar">
        <label className="viz-field">
          들어오는 요청
          <input
            className="viz-range"
            type="range"
            min={1}
            max={MAX_RATE}
            step={1}
            value={params.rate}
            onChange={(e) => set({ rate: Number(e.target.value) })}
          />
          <output>초당 {params.rate}건</output>
        </label>
        <label className="viz-field">
          커넥션 풀 크기
          <input
            className="viz-range"
            type="range"
            min={1}
            max={MAX_POOL}
            step={1}
            value={params.pool}
            onChange={(e) => set({ pool: Number(e.target.value) })}
          />
          <output>{params.pool}개</output>
        </label>
        <label className="viz-field">
          쿼리 시간
          <input
            className="viz-range"
            type="range"
            min={0.1}
            max={2}
            step={0.1}
            value={params.hold}
            onChange={(e) => set({ hold: Number(e.target.value) })}
          />
          <output>{params.hold.toFixed(1)}초</output>
        </label>
        <div className="cp-checks">
          <label className="cp-check">
            <input type="checkbox" checked={params.apiInTx} onChange={(e) => set({ apiInTx: e.target.checked })} />
            트랜잭션 안에서 외부 API 호출 (커넥션을 {API_TIME.toFixed(1)}초 더 쥠)
          </label>
          <label className="cp-check">
            <input type="checkbox" checked={params.leak} onChange={(e) => set({ leak: e.target.checked })} />
            커넥션 누수 ({LEAK_EVERY}건 중 1건이 돌려주지 않음)
          </label>
        </div>
      </div>

      <div
        className="viz-stage cp-stage"
        role="img"
        aria-label={`요청 스레드 ${THREADS}개 중 ${busy}개가 일하는 중이고 그중 ${waiting}개는 커넥션을 기다리는 중. 커넥션 ${conns.length}개 중 ${inUse}개가 빌려 나감. 스레드를 기다리는 요청 ${sim.queue.length}건, 완료 ${sim.done}건, 시간 초과 ${sim.timeouts}건, 돌려보낸 요청 ${sim.rejected}건`}
      >
        <section className="cp-front">
          <h4>
            스레드를 기다리는 요청 <b>{sim.queue.length}</b> / {QUEUE_SIZE}
          </h4>
          <ol className="cp-queue">
            {Array.from({ length: QUEUE_SIZE }, (_, i) => (
              <li key={i} data-filled={i < sim.queue.length || undefined} />
            ))}
          </ol>
          <p className="cp-alert" data-flash={justRejected || undefined}>
            <span aria-hidden="true">✕</span> 자리가 없어 돌려보냄 <b>{sim.rejected}</b>건
          </p>
        </section>

        <section className="cp-threads">
          <h4>
            요청 스레드 <b>{busy}</b> / {THREADS} 일하는 중, 그중 커넥션 대기 <b>{waiting}</b>
          </h4>
          <ol>
            {sim.threads.map((job, i) => {
              const view = threadView(job);
              const timedOut = sim.tick - sim.threadTimeoutAt[i]! < FLASH_TICKS;
              return (
                <li key={i} className="cp-thread" data-state={view.state} data-timeout={timedOut || undefined}>
                  <span className="cp-thread__name">exec-{i + 1}</span>
                  <span className="cp-thread__track">
                    {job && (
                      <span
                        key={`${job.id}-${job.phase}`}
                        className="cp-thread__fill"
                        style={{ width: `${view.progress * 100}%` } as CSSProperties}
                      />
                    )}
                  </span>
                  <span className="cp-thread__label">{timedOut ? '✕ 시간 초과로 실패' : view.label}</span>
                </li>
              );
            })}
          </ol>
        </section>

        <section className="cp-pool">
          <h4>
            커넥션 풀 <b>{inUse}</b> / {conns.length} 빌려 나감
          </h4>
          <ol>
            {conns.map((conn, i) => {
              const view = connView(conn, sim.threads);
              return (
                <li key={i} className="cp-conn" data-state={view.state} data-retiring={i >= params.pool || undefined}>
                  <span className="cp-conn__name">conn-{i + 1}</span>
                  <span className="cp-conn__slot">{view.label}</span>
                </li>
              );
            })}
          </ol>
          <p className="cp-alert" data-flash={justTimedOut || undefined}>
            <span aria-hidden="true">✕</span> {TIMEOUT}초를 기다리다 시간 초과 <b>{sim.timeouts}</b>건
          </p>
        </section>

        <ul className="viz-legend cp-legend">
          <li>
            <i style={{ '--swatch': 'var(--s3)' } as CSSProperties} />
            커넥션 없이 일함
          </li>
          <li>
            <i className="cp-legend__wait" />
            커넥션을 기다림
          </li>
          <li>
            <i style={{ '--swatch': 'var(--s1)' } as CSSProperties} />
            커넥션을 쥐고 쿼리
          </li>
          <li>
            <i style={{ '--swatch': 'var(--s2)' } as CSSProperties} />
            커넥션을 쥔 채 외부 API 대기
          </li>
        </ul>
      </div>

      <div className="viz-panel cp-panel">
        <div className="cp-compare">
          <p className="cp-compare__label">
            동시에 필요한 커넥션 = 초당 {params.rate}건 × 쥐고 있는 시간 {held.toFixed(1)}초
            {params.apiInTx && ` (쿼리 ${params.hold.toFixed(1)} + 외부 API ${API_TIME.toFixed(1)})`}
          </p>
          <div className="cp-compare__row">
            <span>필요한 커넥션</span>
            <span className="cp-compare__track">
              <span data-kind="need" style={{ width: `${Math.min(1, need / BAR_SCALE) * 100}%` }} />
            </span>
            <b>{need.toFixed(1)}</b>
          </div>
          <div className="cp-compare__row">
            <span>풀 크기</span>
            <span className="cp-compare__track">
              <span data-kind="pool" style={{ width: `${Math.min(1, params.pool / BAR_SCALE) * 100}%` }} />
            </span>
            <b>{params.pool.toFixed(1)}</b>
          </div>
        </div>

        <dl className="viz-readout">
          <div>
            <dt>평균 응답 시간(성공한 요청)</dt>
            <dd>{latency === null ? '–' : `${latency.toFixed(1)}초`}</dd>
          </div>
          <div>
            <dt>커넥션 대기 스레드</dt>
            <dd>{waiting}개</dd>
          </div>
          <div>
            <dt>시간 초과</dt>
            <dd>{sim.timeouts}건</dd>
          </div>
          <div>
            <dt>완료</dt>
            <dd>{sim.done}건</dd>
          </div>
          <div>
            <dt>경과</dt>
            <dd>{seconds(sim.tick).toFixed(0)}초</dd>
          </div>
        </dl>

        <div className="cp-verdict" data-tone={status.tone}>
          <p className="viz-step__title">{status.title}</p>
          <p className="viz-step__body">{status.body}</p>
        </div>
      </div>

      <div className="viz-controls">
        <div className="viz-controls__buttons">
          <button className="viz-btn viz-btn--primary" type="button" onClick={() => setRunning((v) => !v)}>
            {running ? '일시정지' : '재생'}
          </button>
          <button className="viz-btn" type="button" onClick={reset}>
            처음부터
          </button>
          <button
            className="viz-btn"
            type="button"
            onClick={() => {
              setParams(DEFAULTS);
              setSim(createSim(DEFAULTS.pool));
            }}
          >
            기본 설정으로
          </button>
        </div>
      </div>
    </div>
  );
}
