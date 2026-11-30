import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useAutoStart } from '../shared/useStepper';
import {
  DEFAULTS,
  DT,
  MAX_CONNECTIONS,
  REAL,
  ROW,
  WORKERS,
  averageLatency,
  busyCount,
  createSim,
  demand,
  realConnections,
  realDemand,
  resize,
  step,
  threadCount,
  type Mode,
  type Params,
  type Sim,
} from './nioConnectorSim';
import './NioConnector.css';

const W = 740;
const H = 226;
/** Acceptor 스레드의 테두리 */
const ACC = { x: 12, y: 64, w: 88, h: 104 };
/** Poller 스레드의 테두리. 이 안에 연결들이 놓인다. */
const POLL = { x: 114, y: 30, w: 516, h: 184 };
/** 첫 연결의 중심과 연결 사이 간격 */
const FIELD = { x: 132, y: 80, dx: 12, dy: 16 };
/** 작업 스레드 한 칸 */
const SLOT = { x: 644, y: 30, w: 84, h: 19.5, gap: 4 };

const MODES: { id: Mode; label: string }[] = [
  { id: 'perConn', label: '연결마다 스레드 (옛 방식)' },
  { id: 'nio', label: 'NIO 커넥터' },
];

const home = (i: number) => ({ x: FIELD.x + (i % ROW) * FIELD.dx, y: FIELD.y + Math.floor(i / ROW) * FIELD.dy });
const slotY = (s: number) => SLOT.y + s * (SLOT.h + SLOT.gap);
const comma = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

function verdict(params: Params): { tone: 'good' | 'warn' | 'bad'; title: string; body: string } {
  const need = demand(params.connections, params);
  if (params.mode === 'perConn')
    return {
      tone: 'warn',
      title: '스레드 대부분이 잠들어 있음',
      body: `스레드 ${params.connections}개 가운데 요청을 처리하는 것은 평균 ${need.toFixed(1)}개입니다. 나머지는 자기 연결에 다음 요청이 올 때까지 읽기에서 멈춰 서 있습니다. 줄은 서지 않지만 그 값으로 연결 수만큼 스레드를 만들어 두어야 합니다.`,
    };
  const load = need / WORKERS;
  if (load > 1.001)
    return {
      tone: 'bad',
      title: '작업 스레드가 모자람',
      body: `동시에 처리해야 할 요청이 평균 ${need.toFixed(1)}개인데 작업 스레드는 ${WORKERS}개입니다. 요청을 보낸 연결(주황)이 Poller 곁에서 차례를 기다립니다. 처리 중인 요청은 NIO에서도 스레드를 하나씩 차지합니다.`,
    };
  if (load > 0.8)
    return {
      tone: 'warn',
      title: '한계 근처',
      body: `동시에 처리 중인 요청이 평균 ${need.toFixed(1)}개로 작업 스레드 ${WORKERS}개에 바짝 붙었습니다. 요청이 조금만 몰려도 주황 점이 쌓입니다.`,
    };
  return {
    tone: 'good',
    title: '조용한 연결은 스레드를 쓰지 않음',
    body: `Poller 스레드 하나가 연결을 전부 지켜봅니다. 요청을 보낸 연결만 작업 스레드를 잠깐 빌렸다가 돌려줍니다. 동시에 처리 중인 요청은 평균 ${need.toFixed(1)}개입니다.`,
  };
}

function realScale(params: Params): string {
  const conns = realConnections(params.connections);
  const need = realDemand(params);
  if (params.mode === 'perConn')
    return `실제 크기로 옮기면 연결 ${comma(conns)}개에 스레드 ${comma(conns + 1)}개가 필요합니다. 그중 일하는 것은 평균 ${comma(need)}개쯤입니다.`;
  const fit = need > REAL.threads ? '모자랍니다' : need > REAL.threads * 0.8 ? '빠듯합니다' : '넉넉합니다';
  return `실제 크기로 옮기면 연결 ${comma(conns)}개에 처리 중인 요청이 평균 ${comma(need)}개쯤입니다. 작업 스레드 ${REAL.threads}개로 ${fit}.`;
}

interface Props {
  autoPlay?: boolean;
}

export default function NioConnector({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [params, setParams] = useState<Params>(DEFAULTS);
  const [sim, setSim] = useState<Sim>(() => createSim(DEFAULTS));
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

  const set = (patch: Partial<Params>) => {
    const next = { ...params, ...patch };
    setParams(next);
    // 멈춰 있을 때도 연결 수가 바로 보이게 한다
    if (patch.connections !== undefined) setSim((s) => resize(s, next.connections));
  };
  // 방식을 바꾸면 같은 시드로 처음부터 다시 돌린다. 같은 연결이 같은 때에 요청을 보내므로 비교가 공평하다.
  const restart = (next: Params) => {
    setParams(next);
    setSim(createSim(next));
  };

  const perConn = params.mode === 'perConn';
  const count = sim.conns.length;
  const busy = busyCount(sim);
  const waiting = sim.queue.length;
  const latency = averageLatency(sim);
  const old = threadCount('perConn', count, busy);
  const nio = threadCount('nio', count, busy);
  const now = perConn ? old : nio;
  const status = verdict(params);
  const scale = MAX_CONNECTIONS + 1;

  return (
    <div className="viz nc" ref={rootRef}>
      <div className="viz-toolbar nc-toolbar">
        <div className="viz-seg nc-modes" role="group" aria-label="연결과 스레드를 짝짓는 방식">
          {MODES.map((m) => (
            <button key={m.id} type="button" aria-pressed={params.mode === m.id} onClick={() => restart({ ...params, mode: m.id })}>
              {m.label}
            </button>
          ))}
        </div>
        <label className="viz-field">
          연결 수
          <input
            className="viz-range"
            type="range"
            min={ROW}
            max={MAX_CONNECTIONS}
            step={ROW}
            value={params.connections}
            onChange={(e) => set({ connections: Number(e.target.value) })}
          />
          <output>{params.connections}개</output>
        </label>
        <label className="viz-field">
          연결당 요청 간격
          <input
            className="viz-range"
            type="range"
            min={5}
            max={120}
            step={5}
            value={params.idle}
            onChange={(e) => set({ idle: Number(e.target.value) })}
          />
          <output>평균 {params.idle}초</output>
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
        <ul className="viz-legend nc-legend">
          <li>
            <i className="nc-key-thread" />
            테두리 하나가 스레드 하나
          </li>
          <li>
            <i style={{ '--swatch': 'var(--ink-3)' } as CSSProperties} />
            조용한 연결
          </li>
          <li>
            <i style={{ '--swatch': 'var(--s2)' } as CSSProperties} />
            요청이 왔지만 스레드를 기다리는 연결
          </li>
          <li>
            <i style={{ '--swatch': 'var(--s1)' } as CSSProperties} />
            처리 중인 연결
          </li>
        </ul>
      </div>

      <div className="viz-stage viz-stage--scroll">
        <svg
          className="nc-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`${perConn ? '연결마다 스레드를 하나씩 붙이는 옛 방식' : 'NIO 커넥터'}. 연결 ${count}개 가운데 ${busy}개가 처리 중이고 ${waiting}개가 스레드를 기다린다. 지금 쓰는 스레드는 ${now.total}개.`}
        >
          {/* Acceptor: 두 방식 모두 연결을 받는 스레드는 하나다 */}
          <g className="nc-thread-box">
            <rect x={ACC.x} y={ACC.y} width={ACC.w} height={ACC.h} rx="12" />
            <text className="nc-name" x={ACC.x + ACC.w / 2} y={ACC.y + 26} textAnchor="middle">
              Acceptor
            </text>
            <text className="nc-detail" x={ACC.x + ACC.w / 2} y={ACC.y + 48} textAnchor="middle">
              새 연결을 받아
            </text>
            <text className="nc-detail" x={ACC.x + ACC.w / 2} y={ACC.y + 63} textAnchor="middle">
              {perConn ? '스레드를 붙인다' : 'Poller에 넘긴다'}
            </text>
            <text className="nc-num" x={ACC.x + ACC.w / 2} y={ACC.y + 88} textAnchor="middle">
              연결 {count}개
            </text>
          </g>
          <path className="nc-arrow" d={`M${ACC.x + ACC.w + 3} ${ACC.y + ACC.h / 2 - 5} l6 5 l-6 5`} />

          {perConn ? (
            <>
              <text className="nc-name" x={POLL.x + 16} y={POLL.y + 23}>
                연결마다 스레드
              </text>
              <text className="nc-detail" x={POLL.x + 124} y={POLL.y + 23}>
                연결 {count}개에 스레드 {count}개. 요청이 없어도 붙어 있다
              </text>
              {sim.conns.map((c, i) => {
                const p = home(i);
                return (
                  <rect
                    key={i}
                    className="nc-own"
                    data-on={c.phase === 'busy' || undefined}
                    x={p.x - 5}
                    y={p.y - 5}
                    width="10"
                    height="10"
                    rx="2.5"
                  />
                );
              })}
              <text className="nc-detail" x={SLOT.x + SLOT.w / 2} y={96} textAnchor="middle">
                스레드
              </text>
              <text className="nc-big" x={SLOT.x + SLOT.w / 2} y={128} textAnchor="middle">
                {old.total}
              </text>
              <text className="nc-detail" x={SLOT.x + SLOT.w / 2} y={156} textAnchor="middle">
                그중 일하는 것
              </text>
              <text className="nc-num" x={SLOT.x + SLOT.w / 2} y={176} textAnchor="middle">
                {old.working}개
              </text>
            </>
          ) : (
            <>
              <g className="nc-thread-box">
                <rect x={POLL.x} y={POLL.y} width={POLL.w} height={POLL.h} rx="14" />
                <text className="nc-name" x={POLL.x + 16} y={POLL.y + 23}>
                  Poller
                </text>
                <text className="nc-detail" x={POLL.x + 66} y={POLL.y + 23}>
                  스레드 하나가 조용한 연결을 한꺼번에 지켜본다
                </text>
              </g>
              <path className="nc-arrow" d={`M${POLL.x + POLL.w + 3} ${POLL.y + POLL.h / 2 - 5} l6 5 l-6 5`} />
              <text className="nc-detail" x={SLOT.x} y={20}>
                작업 스레드 {nio.working}/{WORKERS}
              </text>
              {sim.workers.map((ci, s) => {
                const c = ci >= 0 ? sim.conns[ci] : undefined;
                const y = slotY(s);
                return (
                  <g key={s} className="nc-slot" data-on={c ? true : undefined}>
                    <rect className="nc-slot__box" x={SLOT.x} y={y} width={SLOT.w} height={SLOT.h} rx="5" />
                    {c && (
                      <rect
                        className="nc-slot__fill"
                        x={SLOT.x + 1.5}
                        y={y + 1.5}
                        width={(SLOT.w - 3) * (1 - c.left / c.total)}
                        height={SLOT.h - 3}
                        rx="3.5"
                      />
                    )}
                    <text className="nc-slot__name" x={SLOT.x + 27} y={y + SLOT.h / 2 + 4}>
                      exec-{s + 1}
                    </text>
                  </g>
                );
              })}
              {/* 작업 스레드로 옮겨 간 연결의 빈자리. 요청이 도착한 순간 한 번 번쩍인다. */}
              {sim.conns.map((c, i) => {
                if (c.phase !== 'busy' || c.slot < 0) return null;
                const p = home(i);
                return <circle key={`${i}:${c.served}`} className="nc-home" cx={p.x} cy={p.y} r="3.4" />;
              })}
            </>
          )}

          {sim.conns.map((c, i) => {
            const away = c.phase === 'busy' && c.slot >= 0;
            const p = away ? { x: SLOT.x + 13, y: slotY(c.slot) + SLOT.h / 2 } : home(i);
            return (
              <circle
                key={i}
                className="nc-dot"
                data-phase={c.phase}
                r={c.phase === 'idle' ? 2.6 : 4}
                style={{ transform: `translate(${p.x}px, ${p.y}px)` } as CSSProperties}
              />
            );
          })}
        </svg>
      </div>

      <div className="viz-panel nc-panel">
        <div className="nc-compare">
          <p className="nc-compare__label">연결 {count}개를 받는 데 지금 쓰는 스레드</p>
          <div className="nc-compare__row" data-current={perConn || undefined}>
            <span>연결마다 스레드</span>
            <span className="nc-compare__track">
              <span className="nc-compare__bar" style={{ width: `${(old.total / scale) * 100}%` }}>
                <span style={{ width: `${(old.working / old.total) * 100}%` }} />
              </span>
            </span>
            <b>{old.total}개</b>
          </div>
          <div className="nc-compare__row" data-current={!perConn || undefined}>
            <span>NIO</span>
            <span className="nc-compare__track">
              <span className="nc-compare__bar" style={{ width: `${(nio.total / scale) * 100}%` }}>
                <span style={{ width: `${(nio.working / nio.total) * 100}%` }} />
              </span>
            </span>
            <b>{nio.total}개</b>
          </div>
          <p className="nc-compare__note">
            파란 부분이 요청을 처리하는 스레드입니다. 옛 방식은 Acceptor 1 + 연결 스레드 {count}, NIO는 Acceptor 1 + Poller 1 + 일하는
            작업 스레드 {nio.working}(많아야 {WORKERS})입니다.
          </p>
        </div>

        <dl className="viz-readout">
          <div>
            <dt>처리 중인 요청</dt>
            <dd>{busy}건</dd>
          </div>
          <div>
            <dt>스레드를 기다리는 요청</dt>
            <dd>{waiting}건</dd>
          </div>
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

        <div className="nc-verdict" data-tone={status.tone}>
          <p className="viz-step__title">{status.title}</p>
          <p className="viz-step__body">{status.body}</p>
          <p className="nc-real">{realScale(params)}</p>
        </div>
      </div>

      <div className="viz-controls">
        <div className="viz-controls__buttons">
          <button className="viz-btn viz-btn--primary" type="button" onClick={() => setRunning((v) => !v)}>
            {running ? '일시정지' : '재생'}
          </button>
          <button className="viz-btn" type="button" onClick={() => setSim(createSim(params))}>
            처음부터
          </button>
          <button className="viz-btn" type="button" onClick={() => restart(DEFAULTS)}>
            기본 설정으로
          </button>
        </div>
      </div>
    </div>
  );
}
