import { useRef, useState } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import { RESERVE, SYSTEM, TURNS, WINDOWS, unlimited, view, type Strategy } from './contextModel';
import './ContextWindow.css';

/** 대화가 길어질 때 매 요청에 실려 가는 것과 창 밖으로 밀려나는 것을 보여 준다. 로직은 contextModel.ts. */

const STRATEGIES: { id: Strategy; label: string }[] = [
  { id: 'drop', label: '넘치면 앞에서부터 버리기' },
  { id: 'summarize', label: '오래된 대화는 요약하기' },
];

const FIRST: Record<'sent' | 'dropped' | 'summarized', string> = {
  sent: '첫 메시지가 아직 그대로 실려 갑니다. "내 이름이 뭐였지?"라고 물으면 모델은 답할 수 있습니다.',
  dropped:
    '첫 메시지가 창 밖으로 밀려났습니다. 이번 요청에는 실리지 않으므로 "내 이름이 뭐였지?"라고 물어도 모델은 알 길이 없습니다. 잊은 것이 아니라 처음부터 받지 못한 것입니다.',
  summarized:
    '첫 메시지는 원문 대신 요약 속에 들어 있습니다. 요약이 이름을 적어 두었다면 답할 수 있지만, 요약하면서 빠진 세부는 되살릴 수 없습니다.',
};

const n = (value: number) => value.toLocaleString('ko-KR');

interface Props {
  autoPlay?: boolean;
}

export default function ContextWindow({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [windowIndex, setWindowIndex] = useState(2);
  const [strategy, setStrategy] = useState<Strategy>('drop');
  const stepper = useStepper(TURNS, { interval: 1500 });
  useAutoStart(rootRef, stepper.restart, autoPlay);

  const turn = stepper.step + 1;
  const size = WINDOWS[windowIndex]!;
  const now = view(turn, size, strategy);
  const whole = unlimited(turn);
  const fill = Math.min(100, (now.input / size) * 100);

  return (
    <div className="viz cw" ref={rootRef}>
      <div className="viz-toolbar">
        <label className="viz-field cw-size">
          창의 크기
          <input
            className="viz-range"
            type="range"
            min={0}
            max={WINDOWS.length - 1}
            step={1}
            value={windowIndex}
            onChange={(e) => setWindowIndex(Number(e.target.value))}
          />
          <output>{n(size)}토큰</output>
        </label>
        <div className="viz-seg" role="group" aria-label="창이 넘칠 때의 처리">
          {STRATEGIES.map((s) => (
            <button key={s.id} type="button" aria-pressed={strategy === s.id} onClick={() => setStrategy(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div
        className="viz-stage cw-stage"
        role="img"
        aria-label={`${turn}번째 질문. 메시지 ${now.messages.length}개 가운데 ${now.messages.filter((m) => m.state === 'sent').length}개가 이번 요청에 실린다. 입력 ${now.input}토큰, 창 ${size}토큰.`}
      >
        <p className="cw-label">지금까지의 대화 (왼쪽 위가 가장 오래된 메시지, 칸의 너비가 길이)</p>
        <ol className="cw-tape">
          {now.messages.map((m, i) => (
            <li
              key={i}
              data-who={m.who}
              data-state={m.state}
              data-first={i === 0 || undefined}
              style={{ width: `${Math.max(24, m.tokens / 7)}px` }}
              title={`${m.turn}번째 ${m.who === 'user' ? '질문' : '답'} · ${m.tokens}토큰`}
            >
              {i === 0 ? '이름' : m.turn}
            </li>
          ))}
        </ol>

        <p className="cw-label">
          이번 요청에 실리는 입력 <b>{n(now.input)}</b> / 창 {n(size)}토큰
        </p>
        <div className="cw-meter">
          <span style={{ width: `${fill}%` }} />
          <i style={{ left: `${((size - RESERVE) / size) * 100}%` }} />
        </div>
        <p className="cw-note">세로선 오른쪽 {n(RESERVE)}토큰은 답을 쓸 자리로 비워 둡니다.</p>

        <ul className="viz-legend">
          <li>
            <i style={{ ['--swatch' as string]: 'var(--s1)' }} />
            내 질문
          </li>
          <li>
            <i style={{ ['--swatch' as string]: 'var(--s7)' }} />
            모델의 답
          </li>
          <li>
            <i className="cw-swatch-out" />
            {strategy === 'drop' ? '버려져서 실리지 않음' : '요약으로 대체됨'}
          </li>
        </ul>
      </div>

      <div className="viz-panel cw-panel" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step cw-step">
          <div className="viz-step__head">
            <span className="viz-chip">{turn}번째 질문</span>
            <p className="viz-step__title">
              {now.first === 'sent' ? '대화 전체가 실려 간다' : now.first === 'dropped' ? '오래된 메시지가 밀려났다' : '오래된 대화가 요약으로 바뀌었다'}
            </p>
          </div>
          <p className="viz-step__body">{FIRST[now.first]}</p>
        </div>
        <dl className="viz-readout">
          <div>
            <dt>대화 자체의 길이</dt>
            <dd>{n(whole.input - SYSTEM)}토큰</dd>
          </div>
          <div>
            <dt>이번 요청의 입력</dt>
            <dd>
              {n(now.input)}토큰{now.summary > 0 && <small> (요약 {n(now.summary)} 포함)</small>}
            </dd>
          </div>
          <div>
            <dt>첫 질문부터 지금까지 보낸 입력의 합</dt>
            <dd>{n(now.cumulative)}토큰</dd>
          </div>
        </dl>
      </div>

      <StepControls stepper={stepper} variant="slider" />
    </div>
  );
}
