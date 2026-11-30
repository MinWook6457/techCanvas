import { useEffect, useRef, useState } from 'react';
import { useAutoStart } from '../shared/useStepper';
import { ALGOS, DEFAULTS, DT, SERVERS, createSim, spread, step, type Algo, type Params, type Sim } from './lbModel';
import './LoadBalancerSim.css';

/** 같은 요청 흐름을 세 가지 방식으로 나눠 보는 시뮬레이션. 로직은 lbModel.ts 에 있다. */

const INFO: Record<Algo, { name: string; rule: string }> = {
  rr: { name: '라운드 로빈', rule: '1번, 2번, 3번, 4번, 다시 1번. 차례대로 돌린다.' },
  least: { name: '최소 연결', rule: '지금 처리 중인 요청이 가장 적은 서버로 보낸다.' },
  hash: { name: '해시', rule: '사용자 번호로 서버를 정한다. 같은 사용자는 늘 같은 서버로 간다.' },
};

/** 한 서버에 쌓인 요청을 블록으로 그릴 때의 최대 개수. 넘치면 숫자로만 보여 준다. */
const MAX_BLOCKS = 10;
const TICK_MS = 110;

interface Props {
  autoPlay?: boolean;
}

export default function LoadBalancerSim({ autoPlay = true }: Props) {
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

  const toggle = (key: keyof Params) => setParams((p) => ({ ...p, [key]: !p[key] }));

  return (
    <div className="viz lb" ref={rootRef}>
      <div className="viz-toolbar lb-toolbar">
        <label className="lb-check">
          <input type="checkbox" checked={params.slowMix} onChange={() => toggle('slowMix')} />
          느린 요청 섞기 (네 건 중 한 건이 6배 오래 걸림)
        </label>
        <label className="lb-check">
          <input type="checkbox" checked={params.heavyClient} onChange={() => toggle('heavyClient')} />
          한 사용자가 요청 몰아 보내기
        </label>
        <label className="lb-check">
          <input type="checkbox" checked={params.down} onChange={() => toggle('down')} />
          3번 서버 끄기
        </label>
      </div>

      <div className="viz-stage lb-stage">
        {ALGOS.map((algo) => {
          const pool = sim.pools[algo];
          return (
            <section
              key={algo}
              className="lb-pool"
              aria-label={`${INFO[algo].name}: 서버별 처리 중 ${pool.servers.map((s) => s.length).join(', ')}건, 한 서버에 가장 많이 쌓인 수 ${pool.peak}건`}
            >
              <h4>{INFO[algo].name}</h4>
              <p className="lb-rule">{INFO[algo].rule}</p>
              <ol className="lb-servers">
                {pool.servers.map((jobs, i) => (
                  <li key={i} data-down={(params.down && i === 2) || undefined}>
                    <span className="lb-stack" aria-hidden="true">
                      {jobs.slice(0, MAX_BLOCKS).map((job, k) => (
                        <i key={k} data-slow={job.slow || undefined} />
                      ))}
                    </span>
                    <b>{params.down && i === 2 ? '꺼짐' : jobs.length}</b>
                    <span className="lb-name">서버 {i + 1}</span>
                    <span className="lb-total">누적 {pool.handled[i]}</span>
                  </li>
                ))}
              </ol>
              <dl className="viz-readout lb-readout">
                <div>
                  <dt>한 서버에 가장 많이 쌓인 수</dt>
                  <dd>{pool.peak}건</dd>
                </div>
                <div>
                  <dt>지금 서버 간 차이</dt>
                  <dd>{spread(pool, params)}건</dd>
                </div>
                {pool.dropped > 0 && (
                  <div>
                    <dt>끊긴 요청</dt>
                    <dd className="lb-bad">{pool.dropped}건</dd>
                  </div>
                )}
              </dl>
            </section>
          );
        })}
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
        <span className="viz-count">
          경과 {(sim.tick * DT).toFixed(0)}초 · 요청 {sim.tick}건 · 서버 {SERVERS}대
        </span>
      </div>
    </div>
  );
}
