import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useAutoStart } from '../shared/useStepper';
import {
  DEFAULTS,
  DT,
  QUEUE_SIZE,
  SLOW_EVERY,
  SLOW_FACTOR,
  averageLatency,
  capacity,
  createSim,
  step,
  type Params,
  type Sim,
} from './threadPool';
import './ThreadPoolSim.css';

const MAX_RATE = 12;

function verdict(load: number): { tone: 'good' | 'warn' | 'bad'; title: string; body: string } {
  if (load > 1.001)
    return {
      tone: 'bad',
      title: '과부하',
      body: '처리할 수 있는 양보다 많이 들어옵니다. 줄이 계속 길어지고, 대기 자리가 다 차면 요청을 돌려보냅니다. 줄에 선 요청은 처리 시간에 기다린 시간이 더해져 훨씬 느려집니다.',
    };
  if (load > 0.8)
    return {
      tone: 'warn',
      title: '한계 근처',
      body: '스레드가 거의 다 일하고 있습니다. 지금은 버티지만 요청이 조금만 몰리거나 조금만 느려져도 줄이 생깁니다.',
    };
  return {
    tone: 'good',
    title: '여유 있음',
    body: '쉬는 스레드가 있어서 요청이 오는 즉시 처리됩니다. 응답 시간은 처리 시간과 같습니다.',
  };
}

interface Props {
  autoPlay?: boolean;
}

export default function ThreadPoolSim({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [params, setParams] = useState<Params>(DEFAULTS);
  const [sim, setSim] = useState<Sim>(() => createSim(DEFAULTS.threads));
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
  const reset = () => setSim(createSim(params.threads));

  const cap = capacity(params);
  const status = verdict(params.rate / cap);
  const latency = averageLatency(sim);
  const justRejected = sim.time - sim.rejectedAt < 0.6;
  const busy = sim.workers.filter(Boolean).length;

  return (
    <div className="viz ts" ref={rootRef}>
      <div className="viz-toolbar ts-toolbar">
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
          처리 시간
          <input
            className="viz-range"
            type="range"
            min={0.2}
            max={3}
            step={0.1}
            value={params.service}
            onChange={(e) => set({ service: Number(e.target.value) })}
          />
          <output>{params.service.toFixed(1)}초</output>
        </label>
        <label className="viz-field">
          스레드 수
          <input
            className="viz-range"
            type="range"
            min={2}
            max={12}
            step={1}
            value={params.threads}
            onChange={(e) => set({ threads: Number(e.target.value) })}
          />
          <output>{params.threads}개</output>
        </label>
        <label className="ts-check">
          <input type="checkbox" checked={params.slowMix} onChange={(e) => set({ slowMix: e.target.checked })} />
          느린 요청 섞기 ({SLOW_EVERY}건 중 1건이 {SLOW_FACTOR}배 오래 걸림)
        </label>
      </div>

      <div
        className="viz-stage ts-stage"
        role="img"
        aria-label={`스레드 ${params.threads}개 중 ${busy}개가 일하는 중, 대기 ${sim.queue.length}건, 완료 ${sim.done}건, 돌려보낸 요청 ${sim.rejected}건`}
      >
        <section className="ts-wait">
          <h4>
            대기 자리 <b>{sim.queue.length}</b> / {QUEUE_SIZE}
          </h4>
          <ol className="ts-queue">
            {Array.from({ length: QUEUE_SIZE }, (_, i) => {
              const job = sim.queue[i];
              return <li key={i} data-state={job ? (job.slow ? 'slow' : 'normal') : 'empty'} />;
            })}
          </ol>
          <p className="ts-rejected" data-flash={justRejected || undefined}>
            <span aria-hidden="true">✕</span> 자리가 없어 돌려보냄 <b>{sim.rejected}</b>건
          </p>
        </section>

        <section className="ts-pool">
          <h4>
            작업 스레드 <b>{busy}</b> / {params.threads} 일하는 중
          </h4>
          <ol className="ts-workers">
            {sim.workers.map((job, i) => (
              <li key={i} data-retiring={i >= params.threads || undefined}>
                <span className="ts-workers__name">exec-{i + 1}</span>
                <span className="ts-workers__track">
                  {job && (
                    <span
                      className="ts-workers__fill"
                      data-slow={job.slow || undefined}
                      style={{ width: `${(1 - job.left / job.total) * 100}%` } as CSSProperties}
                    />
                  )}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <div className="viz-panel ts-panel">
        <div className="ts-compare">
          <p className="ts-compare__label">1초에 들어오는 양과 처리할 수 있는 양</p>
          <div className="ts-compare__row">
            <span>들어오는 양</span>
            <span className="ts-compare__track">
              <span data-kind="in" style={{ width: `${(params.rate / MAX_RATE) * 100}%` }} />
            </span>
            <b>{params.rate.toFixed(1)}</b>
          </div>
          <div className="ts-compare__row">
            <span>처리 가능량</span>
            <span className="ts-compare__track">
              <span data-kind="cap" style={{ width: `${Math.min(1, cap / MAX_RATE) * 100}%` }} />
            </span>
            <b>{cap.toFixed(1)}</b>
          </div>
        </div>

        <dl className="viz-readout">
          <div>
            <dt>평균 응답 시간</dt>
            <dd>{latency === null ? '–' : `${latency.toFixed(1)}초`}</dd>
          </div>
          <div>
            <dt>완료</dt>
            <dd>{sim.done}건</dd>
          </div>
          <div>
            <dt>경과</dt>
            <dd>{sim.time.toFixed(0)}초</dd>
          </div>
        </dl>

        <div className="ts-verdict" data-tone={status.tone}>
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
              setSim(createSim(DEFAULTS.threads));
            }}
          >
            기본 설정으로
          </button>
        </div>
      </div>
    </div>
  );
}
