import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import {
  LANDSCAPES,
  describe,
  descend,
  randomStart,
  type LandscapeId,
  type PathPoint,
} from './landscapes';
import './GradientDescent.css';

// three.js 는 무겁다. 그림이 화면에 들어온 뒤에야 내려받는다.
const Scene = lazy(() => import('./GradientDescentScene'));

function LossChart({ points, step }: { points: PathPoint[]; step: number }) {
  const W = 240;
  const H = 76;
  const pad = { l: 6, r: 8, t: 8, b: 8 };
  const losses = points.map((p) => p.loss);
  const min = Math.min(...losses);
  const max = Math.max(...losses);
  const span = max - min || 1;
  const px = (i: number) => pad.l + ((W - pad.l - pad.r) * i) / Math.max(1, points.length - 1);
  const py = (v: number) => H - pad.b - ((H - pad.t - pad.b) * (v - min)) / span;
  const d = (upTo: number) =>
    points
      .slice(0, upTo + 1)
      .map((p, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)} ${py(p.loss).toFixed(1)}`)
      .join(' ');

  return (
    <figure className="gd-chart" aria-hidden="true">
      <figcaption>걸음마다의 손실</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`}>
        <path className="gd-chart__base" d={`M${pad.l} ${H - pad.b + 0.5} H${W - pad.r}`} />
        <path className="gd-chart__ghost" d={d(points.length - 1)} />
        <path className="gd-chart__line" d={d(step)} />
        <circle className="gd-chart__dot" cx={px(step)} cy={py(points[step]!.loss)} r="4.5" />
      </svg>
    </figure>
  );
}

interface Props {
  /** 처음 보여 줄 지형 */
  landscape?: LandscapeId;
  /** 처음 학습률 */
  learningRate?: number;
  autoPlay?: boolean;
}

export default function GradientDescent({ landscape: initial = 'valley', learningRate = 0.3, autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const [landscapeId, setLandscapeId] = useState<LandscapeId>(initial);
  const landscape = LANDSCAPES[landscapeId];
  const [lr, setLr] = useState(learningRate);
  const [start, setStart] = useState<[number, number]>(landscape.start);

  const path = useMemo(() => descend(landscape, start, lr), [landscape, start, lr]);
  const stepper = useStepper(path.points.length, { interval: 230 });
  useAutoStart(rootRef, stepper.restart, autoPlay);

  const { step } = stepper;
  const current = path.points[step]!;
  const verdict = describe(path);

  const chooseLandscape = (id: LandscapeId) => {
    setLandscapeId(id);
    setStart(LANDSCAPES[id].start);
    stepper.restart();
  };
  const changeRate = (value: number) => {
    setLr(value);
    stepper.restart();
  };
  const moveStart = (x: number, y: number) => {
    setStart([x, y]);
    stepper.restart();
  };

  return (
    <div className="viz gd" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="지형 선택">
          {(Object.keys(LANDSCAPES) as LandscapeId[]).map((id) => (
            <button key={id} type="button" aria-pressed={landscapeId === id} onClick={() => chooseLandscape(id)}>
              {LANDSCAPES[id].name}
            </button>
          ))}
        </div>
        <label className="viz-field gd-rate">
          학습률
          <input
            className="viz-range"
            type="range"
            min={0.02}
            max={1.2}
            step={0.01}
            value={lr}
            onChange={(e) => changeRate(Number(e.target.value))}
          />
          <output>{lr.toFixed(2)}</output>
        </label>
        <button className="viz-btn" type="button" onClick={() => moveStart(...randomStart())}>
          시작점 바꾸기
        </button>
      </div>

      <div className="viz-stage viz-canvas">
        {mounted ? (
          <Suspense fallback={<div className="viz-loading">3D 장면을 불러오는 중…</div>}>
            <Scene landscape={landscape} points={path.points} step={step} onPick={moveStart} />
          </Suspense>
        ) : (
          <div className="viz-loading">3D 장면을 불러오는 중…</div>
        )}
        <p className="viz-hint">끌어서 회전 · 표면을 눌러 시작점 옮기기</p>
      </div>

      <div className="viz-panel gd-panel">
        <div className="gd-status" aria-live={stepper.playing ? 'off' : 'polite'}>
          <dl className="viz-readout">
            <div>
              <dt>걸음</dt>
              <dd>
                {step} / {path.points.length - 1}
              </dd>
            </div>
            <div>
              <dt>손실</dt>
              <dd>{current.loss.toFixed(3)}</dd>
            </div>
          </dl>
          {stepper.atEnd ? (
            <div className="gd-verdict" data-tone={verdict.tone}>
              <p className="viz-step__title">{verdict.title}</p>
              <p className="viz-step__body">{verdict.body}</p>
            </div>
          ) : (
            <div className="gd-verdict">
              <p className="viz-step__title">내려가는 중</p>
              <p className="viz-step__body">
                공이 선 자리의 기울기를 재고, 가장 가파른 내리막 쪽으로 기울기 × 학습률만큼 옮깁니다.
              </p>
            </div>
          )}
        </div>
        <LossChart points={path.points} step={step} />
      </div>

      <StepControls stepper={stepper} variant="slider" />
    </div>
  );
}
