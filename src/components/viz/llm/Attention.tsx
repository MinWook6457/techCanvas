import { useMemo, useState } from 'react';
import { ENDINGS, SWAP_INDEX, attention, sentence, type Ending } from './toyModel';
import './llm.css';

const W = 720;
const H = 250;
const BASE = 196; // 토큰 상자의 윗변
const BOX_H = 38;
const GAP = 10;

/** 15px 굵은 글씨 기준의 대략적인 상자 폭 */
const boxWidth = (token: string) => Math.max(34, [...token].length * 15.5 + 22);

export default function Attention() {
  const [ending, setEnding] = useState<Ending>('tired');
  const [selected, setSelected] = useState(SWAP_INDEX);

  const tokens = sentence(ending);
  const weights = useMemo(() => attention(ending), [ending]);

  const layout = useMemo(() => {
    const widths = tokens.map(boxWidth);
    const total = widths.reduce((a, b) => a + b, 0) + GAP * (tokens.length - 1);
    let x = (W - total) / 2;
    return widths.map((w) => {
      const box = { x, w, cx: x + w / 2 };
      x += w + GAP;
      return box;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ending]);

  const row = weights[selected]!;
  // 자기 자신을 뺀 나머지 중 가장 많이 참고한 토큰
  const others = row.map((w, j) => ({ w, j })).filter(({ j }) => j < selected);
  const top = others.reduce((best, cur) => (cur.w > best.w ? cur : best), { w: 0, j: -1 });

  return (
    <div className="viz at">
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="문장 끝부분 바꾸기">
          {(Object.keys(ENDINGS) as Ending[]).map((id) => (
            <button key={id} type="button" aria-pressed={ending === id} onClick={() => setEnding(id)}>
              {ENDINGS[id].label}
            </button>
          ))}
        </div>
      </div>

      <div className="viz-stage viz-stage--scroll">
        <svg className="at-svg" viewBox={`0 0 ${W} ${H}`} role="group" aria-label="토큰 사이의 어텐션">
          {/* 선택한 토큰에서 앞선 토큰들로 뻗는 호. 굵을수록 많이 참고한다는 뜻 */}
          {others.map(({ w, j }) => {
            const from = layout[selected]!.cx;
            const to = layout[j]!.cx;
            const lift = Math.min(170, 34 + Math.abs(from - to) * 0.42);
            return (
              <g key={j}>
                <path
                  className="at-arc"
                  data-top={j === top.j || undefined}
                  d={`M${from} ${BASE - 2} Q${(from + to) / 2} ${BASE - 2 - lift * 2} ${to} ${BASE - 2}`}
                  strokeWidth={1 + w * 13}
                  opacity={0.25 + Math.min(0.75, w * 1.6)}
                />
                {w >= 0.08 && (
                  <text className="at-weight" x={(from + to) / 2} y={BASE - 2 - lift + 4} textAnchor="middle">
                    {Math.round(w * 100)}%
                  </text>
                )}
              </g>
            );
          })}

          {tokens.map((token, i) => {
            const box = layout[i]!;
            return (
              <g
                key={i}
                className="at-token"
                role="button"
                tabIndex={0}
                aria-pressed={selected === i}
                aria-label={`${token} 선택`}
                data-selected={selected === i || undefined}
                data-future={i > selected || undefined}
                onClick={() => setSelected(i)}
                onMouseEnter={() => setSelected(i)}
                onFocus={() => setSelected(i)}
              >
                <rect x={box.x} y={BASE} width={box.w} height={BOX_H} rx="9" />
                <text x={box.cx} y={BASE + BOX_H / 2} textAnchor="middle" dominantBaseline="central">
                  {token}
                </text>
              </g>
            );
          })}
          <text className="at-self" x={layout[selected]!.cx} y={BASE + BOX_H + 14} textAnchor="middle">
            자기 자신 {Math.round(row[selected]! * 100)}%
          </text>
        </svg>
      </div>

      <div className="viz-panel viz-step" aria-live="polite">
        <div className="viz-step__head">
          <span className="viz-chip">선택한 토큰</span>
          <p className="viz-step__title">{tokens[selected]}</p>
        </div>
        <p className="viz-step__body">
          {top.j >= 0 ? (
            <>
              앞선 토큰 중 가장 많이 참고한 것은 <b>{tokens[top.j]}</b> ({Math.round(top.w * 100)}%).{' '}
              {selected === SWAP_INDEX &&
                (ending === 'tired'
                  ? '피곤할 수 있는 것은 길이 아니라 동물이기 때문입니다.'
                  : '넓을 수 있는 것은 동물이 아니라 길이기 때문입니다. 단어 하나가 바뀌자 가리키는 대상이 바뀌었습니다.')}
            </>
          ) : (
            '문장의 첫 토큰이라 참고할 앞 토큰이 없습니다.'
          )}{' '}
          흐리게 보이는 토큰은 아직 쓰이지 않은 뒤쪽이라 볼 수 없습니다.
        </p>
      </div>
    </div>
  );
}
