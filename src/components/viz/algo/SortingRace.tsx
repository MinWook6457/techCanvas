import { useMemo, useRef, useState, type CSSProperties } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import { ALGORITHMS, buildFrames, shuffled, type AlgorithmId, type Frame } from './sorting';
import './SortingRace.css';

const SPEEDS = {
  slow: { label: '느리게', ms: 420 },
  normal: { label: '보통', ms: 140 },
  fast: { label: '빠르게', ms: 45 },
} as const;
type SpeedId = keyof typeof SPEEDS;

type BarState = 'idle' | 'compare' | 'fixed' | 'pivot';

function barState(frame: Frame, index: number): BarState {
  if (frame.pivot === index) return 'pivot';
  if (frame.pair?.includes(index)) return 'compare';
  if (frame.fixed[index]) return 'fixed';
  return 'idle';
}

interface LaneProps {
  id: AlgorithmId;
  frames: Frame[];
  tick: number;
  size: number;
  /** 한 알고리즘만 자세히 볼 때: 값과 현재 동작을 글자로도 보여 준다 */
  detailed: boolean;
  rank: number | null;
}

function Lane({ id, frames, tick, size, detailed, rank }: LaneProps) {
  const last = frames.length - 1;
  const frame = frames[Math.min(tick, last)]!;
  const finished = tick >= last;
  const position = new Map(frame.arr.map((value, index) => [value, index]));
  const { name, summary } = ALGORITHMS[id];

  return (
    <section className="sr-lane" data-detailed={detailed || undefined}>
      <header className="sr-lane__head">
        <h4>{name}</h4>
        <span className="sr-lane__summary">{summary}</span>
        <span className="sr-lane__stats">
          비교 <b>{frame.comparisons}</b>
          <i aria-hidden="true">·</i>
          교환 <b>{frame.swaps}</b>
        </span>
        <span className="sr-lane__done" data-on={finished || undefined}>
          {rank ? `${rank}위로 완료` : '완료'}
        </span>
      </header>

      <div
        className="sr-bars"
        role="img"
        aria-label={`${name}: ${frame.arr.join(', ')}. 비교 ${frame.comparisons}회, 교환 ${frame.swaps}회.`}
      >
        {/* DOM 순서를 값 기준으로 고정해야 교환 시 막대가 미끄러지듯 움직인다 */}
        {Array.from({ length: size }, (_, k) => k + 1).map((value) => {
          const index = position.get(value)!;
          return (
            <div
              key={value}
              className="sr-bar"
              data-state={barState(frame, index)}
              style={{ '--pos': index, '--h': value / size } as CSSProperties}
            >
              <div className="sr-bar__fill" />
              <span className="sr-bar__mark" />
              {detailed && <span className="sr-bar__value">{value}</span>}
            </div>
          );
        })}
      </div>

      {detailed && <p className="sr-note">{frame.note}</p>}
    </section>
  );
}

interface Props {
  /** 한 개만 주면 "자세히 보기", 여러 개를 주면 같은 배열로 벌이는 경주 */
  algorithms?: AlgorithmId[];
  /** 막대 개수 */
  size?: number;
  /** 처음 배열을 정하는 값. 같은 값이면 항상 같은 배열 */
  seed?: number;
  speed?: SpeedId;
  autoPlay?: boolean;
}

export default function SortingRace({
  algorithms = ['bubble', 'insertion', 'quick'],
  size = 20,
  seed = 11,
  speed: initialSpeed,
  autoPlay = true,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const detailed = algorithms.length === 1;
  const [currentSeed, setSeed] = useState(seed);
  const [speed, setSpeed] = useState<SpeedId>(initialSpeed ?? (detailed ? 'slow' : 'normal'));

  const algorithmKey = algorithms.join(',');
  const lanes = useMemo(() => {
    const input = shuffled(size, currentSeed);
    return (algorithmKey.split(',') as AlgorithmId[]).map((id) => ({ id, frames: buildFrames(id, input) }));
  }, [algorithmKey, size, currentSeed]);

  const longest = Math.max(...lanes.map((lane) => lane.frames.length));
  const stepper = useStepper(longest, { interval: SPEEDS[speed].ms });
  useAutoStart(rootRef, stepper.restart, autoPlay);

  // 프레임 수가 적은 순서대로 등수를 매긴다 (한 프레임 = 비교 또는 교환 한 번)
  const ranks = useMemo(() => {
    const order = [...lanes].sort((a, b) => a.frames.length - b.frames.length);
    return new Map(order.map((lane, i) => [lane.id, i + 1]));
  }, [lanes]);

  const reshuffle = () => {
    setSeed(Math.floor(Math.random() * 2 ** 31));
    stepper.restart();
  };

  const transition = Math.min(SPEEDS[speed].ms * 0.85, 240);

  return (
    <div
      className="viz sr"
      ref={rootRef}
      style={{ '--n': size, '--dur': `${transition}ms` } as CSSProperties}
    >
      <div className="viz-toolbar">
        <ul className="viz-legend" aria-label="막대 색의 뜻">
          <li>
            <i style={{ '--swatch': 'var(--s2)' } as CSSProperties} />
            비교 중 ▲
          </li>
          <li>
            <i style={{ '--swatch': 'var(--s3)' } as CSSProperties} />
            자리 확정
          </li>
          {algorithms.includes('quick') && (
            <li>
              <i style={{ '--swatch': 'var(--ink)' } as CSSProperties} />
              피벗(기준값) ◆
            </li>
          )}
        </ul>
      </div>

      <div className="viz-stage sr-stage">
        {lanes.map((lane) => (
          <Lane
            key={lane.id}
            id={lane.id}
            frames={lane.frames}
            tick={stepper.step}
            size={size}
            detailed={detailed}
            rank={detailed ? null : ranks.get(lane.id)!}
          />
        ))}
      </div>

      <StepControls stepper={stepper} variant="slider">
        <div className="viz-seg" role="group" aria-label="재생 속도">
          {(Object.keys(SPEEDS) as SpeedId[]).map((id) => (
            <button key={id} type="button" aria-pressed={speed === id} onClick={() => setSpeed(id)}>
              {SPEEDS[id].label}
            </button>
          ))}
        </div>
        <button className="viz-btn" type="button" onClick={reshuffle}>
          새로 섞기
        </button>
      </StepControls>
    </div>
  );
}
