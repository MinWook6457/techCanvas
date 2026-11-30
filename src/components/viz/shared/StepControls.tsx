import type { ReactNode } from 'react';
import type { Stepper } from './useStepper';

const icon = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'currentColor',
  'aria-hidden': true,
} as const;

const Play = () => (
  <svg {...icon}>
    <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z" />
  </svg>
);
const Pause = () => (
  <svg {...icon}>
    <rect x="5.5" y="4" width="4.5" height="16" rx="1" />
    <rect x="14" y="4" width="4.5" height="16" rx="1" />
  </svg>
);
const Replay = () => (
  <svg {...icon} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 12a8 8 0 1 0 2.6-5.9" />
    <path d="M4 4v5h5" />
  </svg>
);
const Chevron = ({ dir }: { dir: 'left' | 'right' }) => (
  <svg {...icon} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
    <path d={dir === 'left' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
  </svg>
);

interface Props {
  stepper: Stepper;
  /**
   * dots  : 단계 수가 적을 때. 단계마다 누를 수 있는 막대가 생긴다.
   * slider: 프레임이 수십~수백 개일 때. 슬라이더로 훑는다.
   */
  variant?: 'dots' | 'slider';
  /** 각 단계의 이름 (dots 의 접근성 라벨) */
  labels?: string[];
  /** 오른쪽 끝에 붙일 추가 컨트롤 */
  children?: ReactNode;
}

export default function StepControls({ stepper, variant = 'dots', labels, children }: Props) {
  const { step, total, playing, atEnd } = stepper;
  const playLabel = playing ? '일시정지' : atEnd ? '다시 보기' : '재생';

  return (
    <div className="viz-controls">
      <div className="viz-controls__buttons">
        <button className="viz-btn" type="button" onClick={stepper.prev} disabled={step === 0} aria-label="이전 단계">
          <Chevron dir="left" />
        </button>
        <button className="viz-btn viz-btn--primary" type="button" onClick={stepper.toggle}>
          {playing ? <Pause /> : atEnd ? <Replay /> : <Play />}
          {playLabel}
        </button>
        <button className="viz-btn" type="button" onClick={stepper.next} disabled={atEnd} aria-label="다음 단계">
          <Chevron dir="right" />
        </button>
      </div>

      {variant === 'dots' ? (
        <ol className="viz-dots">
          {Array.from({ length: total }, (_, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => stepper.goTo(i)}
                aria-label={`${i + 1}단계${labels?.[i] ? `: ${labels[i]}` : ''}`}
                aria-current={i === step ? 'step' : undefined}
                data-state={i < step ? 'past' : undefined}
              />
            </li>
          ))}
        </ol>
      ) : (
        <input
          className="viz-range"
          type="range"
          min={0}
          max={Math.max(0, total - 1)}
          value={step}
          onChange={(e) => stepper.goTo(Number(e.target.value))}
          aria-label="진행 위치"
        />
      )}

      <span className="viz-count">
        {variant === 'dots' ? step + 1 : step} / {variant === 'dots' ? total : Math.max(0, total - 1)}
      </span>
      {children}
    </div>
  );
}
