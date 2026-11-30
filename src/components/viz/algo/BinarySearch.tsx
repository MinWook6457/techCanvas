import { useId, useMemo, useRef, useState } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import {
  DEFAULT_TARGET,
  MISSING_TARGET,
  VALUES,
  binaryFrames,
  linearFrames,
  type BinaryFrame,
  type LinearFrame,
} from './searchFrames';
import './BinarySearch.css';

type CellState = 'idle' | 'seen' | 'now' | 'found' | 'out';

function linearState(frame: LinearFrame, i: number): CellState {
  if (frame.found === i) return 'found';
  if (frame.index === i) return 'now';
  if (frame.index !== null && i < frame.index) return 'seen';
  return 'idle';
}

function binaryState(frame: BinaryFrame, i: number): CellState {
  if (frame.found === i) return 'found';
  if (i < frame.low || i > frame.high) return 'out';
  if (frame.mid === i) return 'now';
  return 'idle';
}

interface LaneProps {
  name: string;
  summary: string;
  comparisons: number;
  total: number;
  done: boolean;
  note: string;
  states: CellState[];
  /** 칸 아래에 붙일 표식 (이분 탐색의 low·mid·high) */
  marks?: string[][];
  label: string;
  onPick: (value: number) => void;
}

function Lane({ name, summary, comparisons, total, done, note, states, marks, label, onPick }: LaneProps) {
  return (
    <section className="bs-lane">
      <header className="bs-lane__head">
        <h4>{name}</h4>
        <span className="bs-lane__summary">{summary}</span>
        <span className="bs-lane__stats">
          비교 <b>{comparisons}</b>번 <i aria-hidden="true">/</i> 모두 {total}번
        </span>
        <span className="bs-lane__done" data-on={done || undefined}>
          끝
        </span>
      </header>

      <div className="bs-cells" role="img" aria-label={label}>
        {VALUES.map((value, i) => (
          // 마우스로 칸을 눌러도 찾을 값이 바뀐다. 키보드로는 위쪽의 "찾을 값" 목록을 쓴다.
          <div key={value} className="bs-cell" data-state={states[i]} onClick={() => onPick(value)}>
            <span className="bs-cell__value">{value}</span>
            <span className="bs-cell__index">{i}</span>
            {marks && (
              <span className="bs-cell__marks">
                {marks[i]!.map((m) => (
                  <b key={m} data-mark={m}>
                    {m}
                  </b>
                ))}
              </span>
            )}
          </div>
        ))}
      </div>

      <p className="bs-note">{note}</p>
    </section>
  );
}

interface Props {
  target?: number;
  autoPlay?: boolean;
}

export default function BinarySearch({ target: initialTarget = DEFAULT_TARGET, autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const selectId = useId();
  const [target, setTarget] = useState(initialTarget);

  const linear = useMemo(() => linearFrames(VALUES, target), [target]);
  const binary = useMemo(() => binaryFrames(VALUES, target), [target]);
  const stepper = useStepper(Math.max(linear.length, binary.length), { interval: 1500 });
  useAutoStart(rootRef, stepper.restart, autoPlay);

  const lin = linear[Math.min(stepper.step, linear.length - 1)]!;
  const bin = binary[Math.min(stepper.step, binary.length - 1)]!;

  const pick = (value: number) => {
    setTarget(value);
    stepper.restart();
  };

  const marks = VALUES.map((_, i) => {
    const list: string[] = [];
    if (!bin.done || bin.found !== null) {
      if (bin.low === i) list.push('L');
      if (bin.mid === i) list.push('M');
      if (bin.high === i) list.push('H');
    }
    return list;
  });

  const describe = (states: CellState[]) => {
    const now = states.indexOf('now');
    const found = states.indexOf('found');
    if (found !== -1) return `${found}번 칸에서 찾음`;
    if (now !== -1) return `${now}번 칸(${VALUES[now]})과 비교하는 중`;
    return '비교하는 칸 없음';
  };
  const linearStates = VALUES.map((_, i) => linearState(lin, i));
  const binaryStates = VALUES.map((_, i) => binaryState(bin, i));

  return (
    <div className="viz bs" ref={rootRef}>
      <div className="viz-toolbar">
        <label className="viz-field" htmlFor={selectId}>
          찾을 값
          <select id={selectId} className="bs-select" value={target} onChange={(e) => pick(Number(e.target.value))}>
            {VALUES.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
            <option value={MISSING_TARGET}>{MISSING_TARGET} (배열에 없는 값)</option>
          </select>
        </label>
        <button className="viz-btn" type="button" onClick={() => pick(MISSING_TARGET)}>
          없는 값 {MISSING_TARGET} 찾기
        </button>
        <ul className="viz-legend" aria-label="칸 표시의 뜻">
          <li>
            <i style={{ background: 'var(--s2)' }} />
            지금 비교
          </li>
          <li>
            <i style={{ background: 'var(--s3)' }} />
            찾음
          </li>
          <li>
            <i className="bs-swatch-out" />
            후보에서 제외
          </li>
          <li>L·M·H = low·mid·high</li>
        </ul>
      </div>

      <div className="viz-stage bs-stage" aria-live={stepper.playing ? 'off' : 'polite'}>
        <Lane
          name="순차 탐색"
          summary="앞에서부터 하나씩"
          comparisons={lin.comparisons}
          total={linear.at(-1)!.comparisons}
          done={lin.done}
          note={lin.note}
          states={linearStates}
          label={`순차 탐색: 정렬된 값 ${VALUES.length}개 가운데 ${target} 찾기. ${describe(linearStates)}. 비교 ${lin.comparisons}번.`}
          onPick={pick}
        />
        <Lane
          name="이분 탐색"
          summary="가운데와 비교해 절반을 버린다"
          comparisons={bin.comparisons}
          total={binary.at(-1)!.comparisons}
          done={bin.done}
          note={bin.note}
          states={binaryStates}
          marks={marks}
          label={`이분 탐색: 정렬된 값 ${VALUES.length}개 가운데 ${target} 찾기. 남은 후보는 ${
            bin.low <= bin.high ? `${bin.low}번부터 ${bin.high}번까지` : '없음'
          }. ${describe(binaryStates)}. 비교 ${bin.comparisons}번.`}
          onPick={pick}
        />
      </div>

      <StepControls stepper={stepper} />
    </div>
  );
}
