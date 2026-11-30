import { useMemo, useRef, useState } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import {
  SCENARIOS,
  buildFrames,
  opLabel,
  type Frame,
  type OpState,
  type RowId,
  type Scenario,
  type ScenarioId,
  type TxId,
  type TxStatus,
} from './deadlock';
import './DeadlockTimeline.css';

const STATUS: Record<TxStatus, string> = {
  idle: '시작 전',
  running: '진행 중',
  waiting: '대기 중',
  committed: '커밋 완료',
  rolledback: '롤백됨',
};

const OP_MARK: Record<OpState, string> = { pending: '', done: '완료', waiting: '대기', undone: '취소' };

function Lane({ id, scenario, frame }: { id: TxId; scenario: Scenario; frame: Frame }) {
  const view = frame.tx[id];
  return (
    <section className="dl-lane" data-tx={id}>
      <header className="dl-lane__head">
        <h4>트랜잭션 {id}</h4>
        <span className="dl-lane__intent">{scenario.intent[id]}</span>
        {view.attempt > 1 && <span className="dl-lane__attempt">{view.attempt}번째 시도</span>}
        <span className="dl-lane__status" data-status={view.status}>
          {STATUS[view.status]}
        </span>
      </header>
      <ol className="dl-ops">
        {scenario.programs[id].map((op, i) => (
          <li key={i} className="dl-op" data-state={view.ops[i]} data-active={view.active === i || undefined}>
            <span className="dl-op__no">{i + 1}</span>
            <span className="dl-op__text">{opLabel(op)}</span>
            {OP_MARK[view.ops[i]!] && <span className="dl-op__mark">{OP_MARK[view.ops[i]!]}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

function WaitGraph({ frame }: { frame: Frame }) {
  const aWaits = frame.waits.some((w) => w.from === 'A');
  const bWaits = frame.waits.some((w) => w.from === 'B');
  const text = frame.deadlock
    ? 'A → B → A. 고리가 생겼다'
    : aWaits
      ? 'A → B. A가 B를 기다린다'
      : bWaits
        ? 'B → A. B가 A를 기다린다'
        : '기다리는 쪽 없음';
  return (
    <div className="dl-graph" data-deadlock={frame.deadlock || undefined}>
      <span className="dl-graph__title">기다림 그래프</span>
      <svg viewBox="0 0 200 72" aria-hidden="true">
        {aWaits && (
          <g className="dl-edge">
            <path d="M56 24 Q100 0 144 24" />
            <path className="dl-edge__head" d="M147 27 L135 25 L142 15 Z" />
          </g>
        )}
        {bWaits && (
          <g className="dl-edge">
            <path d="M144 48 Q100 72 56 48" />
            <path className="dl-edge__head" d="M53 45 L65 47 L58 57 Z" />
          </g>
        )}
        <g className="dl-vertex" data-tx="A">
          <circle cx="38" cy="36" r="17" />
          <text x="38" y="36" textAnchor="middle" dominantBaseline="central">
            A
          </text>
        </g>
        <g className="dl-vertex" data-tx="B">
          <circle cx="162" cy="36" r="17" />
          <text x="162" y="36" textAnchor="middle" dominantBaseline="central">
            B
          </text>
        </g>
      </svg>
      <span className="dl-graph__text">{text}</span>
    </div>
  );
}

function RowCard({ row, frame }: { row: RowId; frame: Frame }) {
  const { holder, waiter } = frame.locks[row];
  return (
    <div className="dl-row" data-tx={holder ?? undefined}>
      <span className="dl-row__name">{row}번 행</span>
      <span className="dl-row__balance">
        커밋된 잔액 <b>{frame.balance[row]}</b>
      </span>
      <span className="dl-row__lock">
        {holder ? (
          <b className="dl-badge" data-tx={holder}>
            {holder}가 잠금
          </b>
        ) : (
          <span className="dl-row__free">잠금 없음</span>
        )}
        {waiter && (
          <b className="dl-badge dl-badge--wait" data-tx={waiter}>
            {waiter} 대기
          </b>
        )}
      </span>
    </div>
  );
}

function describe(frame: Frame): string {
  const lock = (row: RowId) => {
    const { holder, waiter } = frame.locks[row];
    return `${row}번 행은 ${holder ? `${holder}가 잠금` : '잠금 없음'}${waiter ? `, ${waiter}가 대기` : ''}`;
  };
  return `${lock(1)}. ${lock(2)}. 커밋된 잔액은 1번 ${frame.balance[1]}, 2번 ${frame.balance[2]}. A는 ${STATUS[frame.tx.A.status]}, B는 ${STATUS[frame.tx.B.status]}.`;
}

interface Props {
  scenario?: ScenarioId;
  autoPlay?: boolean;
}

export default function DeadlockTimeline({ scenario: initial = 'cross', autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [scenarioId, setScenarioId] = useState<ScenarioId>(initial);
  const scenario = SCENARIOS[scenarioId];
  const frames = useMemo(() => buildFrames(scenario), [scenario]);

  const stepper = useStepper(frames.length, { interval: 3600 });
  useAutoStart(rootRef, stepper.restart, autoPlay);
  const frame = frames[stepper.step]!;
  const end = frames.at(-1)!;

  const choose = (id: ScenarioId) => {
    setScenarioId(id);
    stepper.restart();
  };

  return (
    <div className="viz dl" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="잠금을 잡는 순서">
          {(Object.keys(SCENARIOS) as ScenarioId[]).map((id) => (
            <button key={id} type="button" aria-pressed={scenarioId === id} onClick={() => choose(id)}>
              {SCENARIOS[id].label}
            </button>
          ))}
        </div>
      </div>

      <div
        className="viz-stage dl-stage"
        role="img"
        aria-label={`두 트랜잭션이 행 두 개를 잠그는 순서를 보여 주는 시간표. ${frame.title}. ${describe(frame)}`}
      >
        <Lane id="A" scenario={scenario} frame={frame} />

        <div className="dl-middle">
          <div className="dl-rows">
            <RowCard row={1} frame={frame} />
            <RowCard row={2} frame={frame} />
          </div>
          <WaitGraph frame={frame} />
        </div>

        <Lane id="B" scenario={scenario} frame={frame} />
      </div>

      <div className="viz-panel dl-panel" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step">
          <div className="viz-step__head">
            <span className="viz-chip" data-kind={frame.deadlock || frame.kind === 'deadlock' ? 'critical' : undefined}>
              {frame.chip}
            </span>
            <p className="viz-step__title">{frame.title}</p>
          </div>
          <p className="viz-step__body">{frame.body}</p>
        </div>
        <dl className="viz-readout">
          <div>
            <dt>지금까지 실행한 문장</dt>
            <dd>{frame.statements}개</dd>
          </div>
          <div>
            <dt>이 순서는 끝까지 모두</dt>
            <dd>{end.statements}개</dd>
          </div>
          <div>
            <dt>끝났을 때 잔액 (1번 / 2번)</dt>
            <dd>
              {end.balance[1]} / {end.balance[2]}
            </dd>
          </div>
        </dl>
      </div>

      <StepControls stepper={stepper} labels={frames.map((f) => f.title)} />
    </div>
  );
}
