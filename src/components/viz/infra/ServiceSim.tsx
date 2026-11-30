import { useEffect, useRef, useState } from 'react';
import { useAutoStart } from '../shared/useStepper';
import { PODS, SERVICE_IP, createSim, endpoints, isReady, repin, restart, step, type Mode, type Sim } from './serviceModel';
import './ServiceSim.css';

/** 파드가 다시 뜨며 주소가 바뀔 때, 주소로 직접 부르는 것과 서비스로 부르는 것을 비교한다. 로직은 serviceModel.ts. */

const MODES: { id: Mode; label: string }[] = [
  { id: 'direct', label: '파드 주소로 직접 부르기' },
  { id: 'service', label: '서비스 이름으로 부르기' },
];
const TICK_MS = 750;

interface Props {
  autoPlay?: boolean;
}

export default function ServiceSim({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>('direct');
  const [sim, setSim] = useState<Sim>(createSim);
  const [running, setRunning] = useState(false);

  // 타이머 안에서 항상 최신 방식을 쓰도록 ref 로 들고 있는다
  const latest = useRef(mode);
  latest.current = mode;

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setSim((s) => step(s, latest.current)), TICK_MS);
    return () => window.clearInterval(id);
  }, [running]);

  useAutoStart(rootRef, () => setRunning(true), autoPlay);

  const targets = endpoints(sim);
  const hit = sim.last?.target;

  return (
    <div className="viz sv" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="결제 파드를 부르는 방법">
          {MODES.map((m) => (
            <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div
        className="viz-stage sv-stage"
        role="img"
        aria-label={`주문 파드가 결제 파드 ${PODS}개를 부른다. 지금까지 ${sim.sent}건 가운데 ${sim.failed}건 실패.`}
      >
        <section className="sv-box sv-client" data-fail={(sim.last && !sim.last.ok) || undefined}>
          <h4>주문 파드</h4>
          <p className="sv-label">부르는 곳</p>
          <p className="sv-addr">{mode === 'direct' ? sim.pinned : 'payment'}</p>
          <p className="sv-note">
            {mode === 'direct' ? '처음에 받아 적어 둔 주소입니다.' : `이름입니다. 늘 ${SERVICE_IP}로 풀립니다.`}
          </p>
          <p className="sv-last" data-ok={sim.last ? sim.last.ok : undefined}>
            {!sim.last ? ' ' : sim.last.ok ? '방금 요청: 응답 받음' : '방금 요청: 응답 없음'}
          </p>
        </section>

        <section className="sv-box sv-service" data-off={mode === 'direct' || undefined}>
          <h4>서비스 payment</h4>
          <p className="sv-label">고정 주소 {SERVICE_IP}</p>
          <p className="sv-label">지금 보낼 수 있는 파드</p>
          <ul className="sv-endpoints">
            {targets.map((ip) => (
              <li key={ip} data-hit={(mode === 'service' && hit === ip) || undefined}>
                {ip}
              </li>
            ))}
            {targets.length === 0 && <li className="sv-none">없음</li>}
          </ul>
          <p className="sv-note">{mode === 'direct' ? '쓰지 않는 중입니다.' : '준비된 파드만 이 목록에 올라옵니다.'}</p>
        </section>

        <div className="sv-pods">
          {sim.pods.map((p) => (
            <section key={p.slot} className="sv-box sv-pod" data-ready={isReady(p)} data-hit={(hit === p.ip && sim.last?.ok) || undefined}>
              <h4>결제 파드 {p.slot + 1}</h4>
              <p className="sv-addr">{p.ip}</p>
              <p className="sv-note">{isReady(p) ? '요청 받는 중' : '뜨는 중 (아직 못 받음)'}</p>
              <button className="viz-btn" type="button" onClick={() => setSim((s) => restart(s, [p.slot]))}>
                다시 띄우기
              </button>
            </section>
          ))}
        </div>
      </div>

      <div className="viz-panel sv-panel">
        <ol className="sv-history" aria-hidden="true">
          {sim.history.map((ok, i) => (
            <li key={sim.sent - sim.history.length + i} data-fail={!ok || undefined} />
          ))}
        </ol>
        <dl className="viz-readout">
          <div>
            <dt>보낸 요청</dt>
            <dd>{sim.sent}건</dd>
          </div>
          <div>
            <dt>실패</dt>
            <dd data-bad={sim.failed > 0 || undefined}>{sim.failed}건</dd>
          </div>
        </dl>
      </div>

      <div className="viz-controls">
        <div className="viz-controls__buttons">
          <button className="viz-btn viz-btn--primary" type="button" onClick={() => setRunning((v) => !v)}>
            {running ? '일시정지' : '재생'}
          </button>
          <button className="viz-btn" type="button" onClick={() => setSim((s) => restart(s, [0, 1, 2]))}>
            세 개 한꺼번에 다시 띄우기
          </button>
          <button className="viz-btn" type="button" onClick={() => setSim(repin)}>
            주소 다시 받아 적기
          </button>
          <button className="viz-btn" type="button" onClick={() => setSim(createSim())}>
            처음부터
          </button>
        </div>
      </div>
    </div>
  );
}
