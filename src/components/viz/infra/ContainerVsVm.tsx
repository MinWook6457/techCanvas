import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import { BLOCKS, STEPS, TOWERS } from './layers';

// three.js 는 무겁다. 그림이 화면에 들어온 뒤에야 내려받는다.
const Scene = lazy(() => import('./ContainerVsVmScene'));

const LEGEND: { swatch: string; label: string }[] = [
  { swatch: 'var(--s2)', label: '운영체제' },
  { swatch: 'var(--s1)', label: '격리를 맡는 층' },
  { swatch: 'var(--s3)', label: '앱' },
  { swatch: 'var(--neutral-fill)', label: '하드웨어' },
];

interface Props {
  autoPlay?: boolean;
}

export default function ContainerVsVm({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const stepper = useStepper(STEPS.length, { interval: 4200 });
  useAutoStart(rootRef, stepper.restart, autoPlay);
  const { step } = stepper;
  const current = STEPS[step]!;

  // 마우스를 올린 층이 우선, 없으면 눌러서 고정한 층
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const focusId = hovered ?? selected;
  const candidate = BLOCKS.find((b) => b.id === focusId);
  const focus = candidate && step >= candidate.step ? candidate : null;

  return (
    <div className="viz" ref={rootRef}>
      <div className="viz-toolbar">
        <ul className="viz-legend" aria-label="층 색의 뜻">
          {LEGEND.map((item) => (
            <li key={item.label}>
              <i style={{ '--swatch': item.swatch } as CSSProperties} />
              {item.label}
            </li>
          ))}
        </ul>
      </div>

      <div className="viz-stage viz-canvas">
        {mounted ? (
          <Suspense fallback={<div className="viz-loading">3D 장면을 불러오는 중…</div>}>
            <Scene step={step} activeId={focus?.id ?? null} onHover={setHovered} onSelect={setSelected} />
          </Suspense>
        ) : (
          <div className="viz-loading">3D 장면을 불러오는 중…</div>
        )}
        <p className="viz-hint">끌어서 회전 · 층을 가리키면 설명</p>
      </div>

      <div className="viz-panel viz-step" aria-live={stepper.playing ? 'off' : 'polite'}>
        {focus ? (
          <>
            <div className="viz-step__head">
              <span className="viz-chip">{TOWERS[focus.tower].name}</span>
              <p className="viz-step__title">{focus.label}</p>
            </div>
            <p className="viz-step__body">{focus.info}</p>
          </>
        ) : (
          <>
            <div className="viz-step__head">
              <span className="viz-chip">{step + 1}단계</span>
              <p className="viz-step__title">{current.title}</p>
            </div>
            <p className="viz-step__body">{current.body}</p>
          </>
        )}
      </div>

      <StepControls stepper={stepper} labels={STEPS.map((s) => s.title)} />
    </div>
  );
}
