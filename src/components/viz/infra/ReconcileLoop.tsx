import { useEffect, useRef, useState } from 'react';
import { useAutoStart } from '../shared/useStepper';
import {
  MAX_REPLICAS,
  NODES,
  believed,
  createSim,
  killPod,
  serving,
  setDesired,
  step,
  toggleNode,
  type Sim,
} from './reconcileModel';
import './ReconcileLoop.css';

/** 파드를 죽이고 노드를 꺼 보며 조정 루프가 원하는 수를 되찾는 과정을 본다. 로직은 reconcileModel.ts. */

const TICK_MS = 700;

interface Props {
  autoPlay?: boolean;
}

export default function ReconcileLoop({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [sim, setSim] = useState<Sim>(createSim);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setSim(step), TICK_MS);
    return () => window.clearInterval(id);
  }, [running]);

  useAutoStart(rootRef, () => setRunning(true), autoPlay);

  const up = serving(sim);
  const known = believed(sim);

  return (
    <div className="viz rl" ref={rootRef}>
      <div className="viz-toolbar">
        <label className="viz-field rl-desired">
          원하는 파드 수
          <input
            className="viz-range"
            type="range"
            min={1}
            max={MAX_REPLICAS}
            step={1}
            value={sim.desired}
            onChange={(e) => setSim((s) => setDesired(s, Number(e.target.value)))}
          />
          <output>{sim.desired}개</output>
        </label>
        <span className="rl-hint">파드를 누르면 지워지고, 노드의 전원 버튼을 누르면 노드가 꺼집니다.</span>
      </div>

      <div className="viz-stage rl-stage">
        {Array.from({ length: NODES }, (_, node) => {
          const left = sim.down[node] ?? null;
          const off = left !== null;
          const pods = sim.pods.filter((p) => p.node === node);
          return (
            <section key={node} className="rl-node" data-off={off || undefined}>
              <header>
                <h4>노드 {node + 1}</h4>
                <button
                  className="viz-btn rl-power"
                  type="button"
                  aria-pressed={off}
                  onClick={() => setSim((s) => toggleNode(s, node))}
                >
                  {off ? '다시 켜기' : '전원 끄기'}
                </button>
              </header>
              <p className="rl-status">
                {!off ? '정상' : left! > 0 ? `꺼짐 · 컨트롤러가 알아채기까지 ${left}초` : '꺼짐 · 컨트롤러가 알고 있음'}
              </p>
              <ul className="rl-pods">
                {pods.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      data-state={off ? 'lost' : p.state}
                      onClick={() => setSim((s) => killPod(s, p.id))}
                      aria-label={`파드 ${p.id} 지우기 (${off ? '응답 없음' : p.state === 'running' ? '실행 중' : '만드는 중'})`}
                    >
                      <b>파드 {p.id}</b>
                      <span>{off ? '응답 없음' : p.state === 'running' ? '실행 중' : '만드는 중'}</span>
                    </button>
                  </li>
                ))}
                {pods.length === 0 && <li className="rl-empty">비어 있음</li>}
              </ul>
            </section>
          );
        })}
      </div>

      <div className="viz-panel rl-panel">
        <dl className="viz-readout">
          <div>
            <dt>원하는 수</dt>
            <dd>{sim.desired}개</dd>
          </div>
          <div>
            <dt>컨트롤러가 있다고 아는 수</dt>
            <dd>{known}개</dd>
          </div>
          <div>
            <dt>실제로 요청을 받는 수</dt>
            <dd data-short={up < sim.desired || undefined}>{up}개</dd>
          </div>
          <div>
            <dt>경과</dt>
            <dd>{sim.tick}초</dd>
          </div>
        </dl>
        <ol className="rl-log" aria-label="컨트롤러의 기록" aria-live="polite">
          {sim.log.map((line, i) => (
            <li key={`${sim.tick}-${i}`} data-latest={i === sim.log.length - 1 || undefined}>
              {line}
            </li>
          ))}
        </ol>
      </div>

      <div className="viz-controls">
        <div className="viz-controls__buttons">
          <button className="viz-btn viz-btn--primary" type="button" onClick={() => setRunning((v) => !v)}>
            {running ? '일시정지' : '재생'}
          </button>
          <button className="viz-btn" type="button" onClick={() => setSim(createSim())}>
            처음부터
          </button>
        </div>
      </div>
    </div>
  );
}
