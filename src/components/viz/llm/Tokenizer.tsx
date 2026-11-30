import { useMemo, useRef, useState } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import { DEFAULT_TEXT, WORD_START, buildFrames } from './bpe';
import './Tokenizer.css';

/** 글자에서 시작해 자주 붙어 나오는 쌍을 하나씩 합쳐 가는 과정을 단계별로 보여 준다. */

const show = (token: string) => token.replace(WORD_START, '␣');

interface Props {
  autoPlay?: boolean;
}

export default function Tokenizer({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(DEFAULT_TEXT);
  const frames = useMemo(() => buildFrames(text), [text]);
  const stepper = useStepper(frames.length, { interval: 1700 });
  useAutoStart(rootRef, stepper.restart, autoPlay);

  const frame = frames[stepper.step]!;
  const first = frames[0]!;
  const fresh = frame.merged ? frame.merged.left + frame.merged.right : null;

  return (
    <div className="viz tk" ref={rootRef}>
      <div className="viz-toolbar">
        <label className="viz-field tk-input">
          학습할 글
          <input
            type="text"
            value={text}
            maxLength={120}
            spellCheck={false}
            onChange={(e) => {
              setText(e.target.value);
              stepper.goTo(0);
            }}
          />
        </label>
        <button
          className="viz-btn"
          type="button"
          onClick={() => {
            setText(DEFAULT_TEXT);
            stepper.goTo(0);
          }}
        >
          예시로 되돌리기
        </button>
      </div>

      <div
        className="viz-stage tk-stage"
        role="img"
        aria-label={`${first.words.length}개 단어가 조각 ${frame.tokens}개로 나뉜 상태. 조각의 종류는 ${frame.vocab}가지.`}
      >
        {frame.words.length === 0 ? (
          <p className="tk-empty">글을 입력하면 조각으로 나눠 보여 줍니다.</p>
        ) : (
          <ol className="tk-words">
            {frame.words.map((word, i) => (
              <li key={i}>
                {word.map((token, j) => (
                  <span key={j} className="tk-token" data-fresh={token === fresh || undefined} data-whole={word.length === 1 || undefined}>
                    {show(token)}
                  </span>
                ))}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="viz-panel tk-panel" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step tk-step">
          <div className="viz-step__head">
            <span className="viz-chip">{stepper.step === 0 ? '시작' : `합치기 ${stepper.step}번째`}</span>
            <p className="viz-step__title">
              {frame.merged ? (
                <>
                  <code>{show(frame.merged.left)}</code> + <code>{show(frame.merged.right)}</code> → <code>{show(fresh!)}</code>
                </>
              ) : (
                '글자 하나가 조각 하나'
              )}
            </p>
          </div>
          <p className="viz-step__body">
            {frame.merged
              ? `지금 가장 자주 붙어 나오는 쌍입니다. ${frame.merged.count}번 나왔습니다. 이 둘을 한 조각으로 합치고 새 조각을 어휘에 추가합니다.${
                  stepper.atEnd ? ' 이제 두 번 이상 나오는 쌍이 없어 여기서 멈춥니다.' : ''
                }`
              : '아직 아무것도 합치지 않았습니다. ␣는 단어가 시작되는 자리, 곧 띄어쓰기입니다. 이제 이웃한 두 조각이 몇 번씩 나오는지 셉니다.'}
          </p>
        </div>
        <dl className="viz-readout">
          <div>
            <dt>글 전체의 조각 수</dt>
            <dd>
              {frame.tokens}개 <small>(처음 {first.tokens}개)</small>
            </dd>
          </div>
          <div>
            <dt>조각의 종류 (어휘)</dt>
            <dd>
              {frame.vocab}가지 <small>(처음 {first.vocab}가지)</small>
            </dd>
          </div>
        </dl>
      </div>

      <StepControls stepper={stepper} variant={frames.length > 14 ? 'slider' : 'dots'} />
    </div>
  );
}
