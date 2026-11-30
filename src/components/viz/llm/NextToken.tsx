import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useAutoStart } from '../shared/useStepper';
import { DONE, MODEL, PROMPT, START, distribution } from './toyModel';
import './llm.css';

interface Picked {
  token: string;
  /** 뽑히던 순간 이 토큰의 확률 */
  p: number;
}

interface Draw {
  /** 0~1 사이의 난수. 띠 위에서 바늘이 멈추는 자리 */
  r: number;
  index: number;
  p: number;
}

const percent = (p: number) => (p >= 0.995 ? '100%' : p < 0.01 ? '<1%' : `${Math.round(p * 100)}%`);

interface Props {
  /** 처음 온도 */
  temperature?: number;
  autoPlay?: boolean;
}

export default function NextToken({ temperature: initial = 0.8, autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [temperature, setTemperature] = useState(initial);
  const [stateId, setStateId] = useState(START);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [draw, setDraw] = useState<Draw | null>(null);
  const [auto, setAuto] = useState(false);

  const candidates = MODEL[stateId];
  const finished = stateId === DONE;
  const greedy = temperature < 0.05;
  const probs = useMemo(
    () => (candidates ? distribution(candidates, temperature) : []),
    [candidates, temperature],
  );

  const pick = () => {
    if (!candidates || draw) return;
    if (greedy) {
      // 온도 0: 뽑기가 아니라 그냥 1등. 띠에는 칸이 하나만 남는다.
      const index = probs.indexOf(1);
      setDraw({ r: 0.5, index, p: 1 });
      return;
    }
    // 확률에 비례한 넓이의 칸 위로 바늘을 떨어뜨린다
    const r = Math.random();
    let index = probs.length - 1;
    let acc = 0;
    for (let i = 0; i < probs.length; i++) {
      acc += probs[i]!;
      if (r < acc) {
        index = i;
        break;
      }
    }
    setDraw({ r, index, p: probs[index]! });
  };

  // 바늘이 멈춘 뒤, 뽑힌 토큰을 문장에 붙이고 다음 문맥으로 넘어간다
  useEffect(() => {
    if (!draw || !candidates) return;
    const chosen = candidates[draw.index]!;
    const id = window.setTimeout(() => {
      setPicked((list) => [...list, { token: chosen.token, p: draw.p }]);
      setStateId(chosen.next);
      setDraw(null);
    }, 1000);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draw]);

  // "끝까지 생성": 문장이 끝날 때까지 스스로 반복
  useEffect(() => {
    if (!auto || draw) return;
    if (finished) {
      setAuto(false);
      return;
    }
    const id = window.setTimeout(pick, 600);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, draw, stateId]);

  const reset = (thenRun = false) => {
    setPicked([]);
    setStateId(START);
    setDraw(null);
    setAuto(thenRun);
  };

  useAutoStart(rootRef, () => setAuto(true), autoPlay);

  return (
    <div className="viz nt" ref={rootRef}>
      <div className="viz-toolbar">
        <label className="viz-field nt-temp">
          온도
          <input
            className="viz-range"
            type="range"
            min={0}
            max={2}
            step={0.1}
            value={temperature}
            onChange={(e) => setTemperature(Number(e.target.value))}
          />
          <output>{temperature.toFixed(1)}</output>
        </label>
        <span className="nt-temp__hint">
          {greedy ? '항상 1등만 고른다' : temperature < 0.6 ? '안전하게' : temperature <= 1.2 ? '적당히 다양하게' : '모험적으로'}
        </span>
      </div>

      <div className="viz-stage nt-stage">
        <p className="nt-label">지금까지의 문장</p>
        <div className="nt-text" aria-live="polite">
          {PROMPT.map((word) => (
            <span key={word} className="nt-token nt-token--prompt">
              {word}
            </span>
          ))}
          {picked.map((item, i) => (
            <span key={i} className="nt-token" data-rare={item.p < 0.1 || undefined}>
              {item.token}
              <small>{percent(item.p)}</small>
            </span>
          ))}
          {!finished && <span className="nt-token nt-token--next">?</span>}
        </div>

        {candidates ? (
          <>
            <p className="nt-label">다음 토큰 후보와 확률</p>
            <ol className="nt-list">
              {candidates.map((cand, i) => (
                <li key={cand.token} data-chosen={draw?.index === i || undefined}>
                  <span className="nt-list__token">{cand.token}</span>
                  <span className="nt-list__track">
                    <span className="nt-list__fill" style={{ width: `${probs[i]! * 100}%` }} />
                  </span>
                  <span className="nt-list__pct">{percent(probs[i]!)}</span>
                </li>
              ))}
            </ol>

            <p className="nt-label">뽑기: 넓은 칸일수록 바늘이 떨어질 확률이 높다</p>
            <div className="nt-strip" aria-hidden="true">
              <div className="nt-strip__cells">
                {candidates.map((cand, i) => (
                  <span
                    key={cand.token}
                    style={{ flexGrow: probs[i]!, flexBasis: 0 } as CSSProperties}
                    data-chosen={draw?.index === i || undefined}
                    data-empty={probs[i]! < 0.001 || undefined}
                  >
                    {probs[i]! > 0.13 && cand.token}
                  </span>
                ))}
              </div>
              <i className="nt-strip__needle" data-on={draw ? true : undefined} style={{ left: `${(draw?.r ?? 0) * 100}%` }} />
            </div>
          </>
        ) : (
          <p className="nt-done">
            문장이 끝났습니다. <b>다시 생성</b>을 눌러 보세요.{' '}
            {greedy
              ? '온도가 0이면 몇 번을 해도 똑같은 문장이 나옵니다.'
              : '프롬프트가 같아도 매번 다른 문장이 나옵니다.'}
          </p>
        )}
      </div>

      <div className="viz-controls">
        <div className="viz-controls__buttons">
          <button className="viz-btn" type="button" onClick={pick} disabled={finished || !!draw || auto}>
            토큰 하나 뽑기
          </button>
          {finished ? (
            <button className="viz-btn viz-btn--primary" type="button" onClick={() => reset(true)}>
              다시 생성
            </button>
          ) : (
            <button className="viz-btn viz-btn--primary" type="button" onClick={() => setAuto((v) => !v)}>
              {auto ? '멈춤' : '끝까지 생성'}
            </button>
          )}
          <button className="viz-btn" type="button" onClick={() => reset(false)} disabled={picked.length === 0 && !draw}>
            처음으로
          </button>
        </div>
      </div>
    </div>
  );
}
