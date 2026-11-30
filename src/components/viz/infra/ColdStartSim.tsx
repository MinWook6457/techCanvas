import { useEffect, useRef, useState } from 'react';
import { useAutoStart } from '../shared/useStepper';
import {
  DEFAULTS,
  EXEC,
  HISTORY,
  INTERVALS,
  KEEP_ALIVE,
  MAX_SHOWN,
  billedSeconds,
  createSim,
  step,
  type Params,
  type Sim,
} from './coldStartModel';
import './ColdStartSim.css';

/** 요청 간격에 따라 콜드 스타트가 얼마나 자주 나는지 보는 시뮬레이션. 로직은 coldStartModel.ts 에 있다. */

const TICK_MS = 380;

const duration = (seconds: number) =>
  seconds < 60 ? `${seconds}초` : seconds < 3600 ? `${Math.round(seconds / 60)}분` : `${(seconds / 3600).toFixed(1)}시간`;

interface Props {
  autoPlay?: boolean;
}

export default function ColdStartSim({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [params, setParams] = useState<Params>(DEFAULTS);
  const [sim, setSim] = useState<Sim>(createSim);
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

  const set = (patch: Partial<Params>) => setParams((p) => ({ ...p, ...patch }));
  const coldRate = sim.requests ? (sim.cold / sim.requests) * 100 : 0;
  const average = sim.requests ? sim.latencySum / sim.requests : 0;
  const billed = billedSeconds(sim);
  const share = sim.time ? (billed / sim.time) * 100 : 0;
  const shown = sim.instances.slice(0, MAX_SHOWN);

  return (
    <div className="viz cs" ref={rootRef}>
      <div className="viz-toolbar cs-toolbar">
        <label className="viz-field">
          요청 간격 (평균)
          <input
            className="viz-range"
            type="range"
            min={0}
            max={INTERVALS.length - 1}
            step={1}
            value={params.intervalIndex}
            onChange={(e) => set({ intervalIndex: Number(e.target.value) })}
          />
          <output>{duration(INTERVALS[params.intervalIndex]!)}</output>
        </label>
        <label className="viz-field">
          켜지는 데 걸리는 시간
          <input
            className="viz-range"
            type="range"
            min={0.2}
            max={5}
            step={0.1}
            value={params.coldTime}
            onChange={(e) => set({ coldTime: Number(e.target.value) })}
          />
          <output>{params.coldTime.toFixed(1)}초</output>
        </label>
        <label className="viz-field">
          늘 켜 두는 수
          <input
            className="viz-range"
            type="range"
            min={0}
            max={3}
            step={1}
            value={params.provisioned}
            onChange={(e) => set({ provisioned: Number(e.target.value) })}
          />
          <output>{params.provisioned}개</output>
        </label>
        <label className="cs-check">
          <input type="checkbox" checked={params.bursts} onChange={(e) => set({ bursts: e.target.checked })} />
          가끔 세 건씩 한꺼번에 오기
        </label>
      </div>

      <div
        className="viz-stage cs-stage"
        role="img"
        aria-label={`켜져 있는 인스턴스 ${sim.instances.length}개. 지금까지 요청 ${sim.requests}건 가운데 ${sim.cold}건이 콜드 스타트.`}
      >
        <section>
          <h4>
            켜져 있는 인스턴스 <b>{sim.instances.length}</b>개 <small>({duration(KEEP_ALIVE)} 동안 안 쓰이면 꺼짐)</small>
          </h4>
          <ol className="cs-instances">
            {Array.from({ length: MAX_SHOWN }, (_, i) => {
              const x = shown[i];
              if (!x) return <li key={`empty-${i}`} data-state="empty" />;
              const idle = Math.round(sim.time - x.lastUsed);
              return (
                <li key={x.id} data-state={x.justBorn ? 'born' : x.justUsed ? 'used' : 'idle'} data-pinned={x.pinned || undefined}>
                  <b>{x.justBorn ? '새로 켜짐' : x.justUsed ? '처리함' : '대기'}</b>
                  <span>{x.justUsed ? (x.justBorn ? `+${params.coldTime.toFixed(1)}초` : '바로 응답') : `${duration(idle)}째 쉼`}</span>
                  {x.pinned && <i>늘 켜 둠</i>}
                </li>
              );
            })}
          </ol>
        </section>

        <section>
          <h4>
            최근 요청 {Math.min(sim.requests, HISTORY)}건 <small>(왼쪽이 오래된 것)</small>
          </h4>
          <ol className="cs-history">
            {sim.history.map((cold, i) => (
              <li key={sim.requests - sim.history.length + i} data-cold={cold || undefined} />
            ))}
          </ol>
          <ul className="viz-legend">
            <li>
              <i style={{ ['--swatch' as string]: 'var(--s1)' }} />
              켜져 있던 인스턴스가 받음 ({EXEC}초)
            </li>
            <li>
              <i style={{ ['--swatch' as string]: 'var(--s2)' }} />
              콜드 스타트 ({(EXEC + params.coldTime).toFixed(1)}초)
            </li>
          </ul>
        </section>
      </div>

      <div className="viz-panel">
        <dl className="viz-readout">
          <div>
            <dt>콜드 스타트 비율</dt>
            <dd>
              {coldRate.toFixed(0)}% <small>({sim.cold} / {sim.requests}건)</small>
            </dd>
          </div>
          <div>
            <dt>평균 응답 시간</dt>
            <dd>{average.toFixed(2)}초</dd>
          </div>
          <div>
            <dt>가장 느린 응답</dt>
            <dd>{sim.latencyMax.toFixed(1)}초</dd>
          </div>
          <div>
            <dt>지나간 시간</dt>
            <dd>{duration(Math.round(sim.time))}</dd>
          </div>
          <div>
            <dt>요금이 붙은 시간</dt>
            <dd>
              {duration(Math.round(billed))} <small>(지나간 시간의 {share < 10 ? share.toFixed(2) : share.toFixed(0)}%)</small>
            </dd>
          </div>
        </dl>
      </div>

      <div className="viz-controls">
        <div className="viz-controls__buttons">
          <button className="viz-btn viz-btn--primary" type="button" onClick={() => setRunning((v) => !v)}>
            {running ? '일시정지' : '재생'}
          </button>
          <button className="viz-btn" type="button" onClick={() => setSim(createSim())}>
            처음부터
          </button>
          <button
            className="viz-btn"
            type="button"
            onClick={() => {
              setParams(DEFAULTS);
              setSim(createSim());
            }}
          >
            기본 설정으로
          </button>
        </div>
      </div>
    </div>
  );
}
