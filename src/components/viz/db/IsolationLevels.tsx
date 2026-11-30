import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import {
  LEVELS,
  LEVEL_ORDER,
  PRODUCTS,
  PRODUCT_ORDER,
  RULES,
  SCENARIOS,
  fmt,
  simulate,
  verdictsFor,
  type Level,
  type Product,
  type ScenarioId,
  type TxName,
  type VersionInfo,
} from './isolation';
import './IsolationLevels.css';

/* ---- 그림 안의 자리 ---- */
const W = 760;
const H = 372;
/** 왼쪽 이름표가 차지하는 폭 */
const GUTTER = 104;
/** 첫 단계 칸이 시작하는 곳. 그 앞은 "처음부터 있던 값"의 자리다. */
const X1 = 162;
const RIGHT = W - 10;
const HEAD_Y = 20;
const CARD_H = 44;
/** 트랜잭션마다: 카드의 윗변, 사진 표시가 놓이는 높이 */
const LANE: Record<TxName, { card: number; mark: number }> = {
  A: { card: 48, mark: 37 },
  B: { card: 266, mark: 323 },
};
const TABLE_TOP = 104;
const TABLE_BOTTOM = 254;
const TABLE_MID = (TABLE_TOP + TABLE_BOTTOM) / 2;
const PILL_W = 50;
const PILL_H = 22;
const PITCH = 30;
const ROW_GAP = 10;
const LEGEND_Y = 357;

const TXS: TxName[] = ['A', 'B'];
const px = (value: number) => ({ width: `${Math.max(0, value)}px` }) as CSSProperties;

/** 버전마다 세로 자리를 정한다. 같은 행의 버전끼리 붙여 놓는다. */
function layout(versions: VersionInfo[]) {
  const rows = [...new Set(versions.map((v) => v.row))].sort((a, b) => a - b);
  const count = versions.length;
  let y = TABLE_MID - ((count - 1) * PITCH + (rows.length - 1) * ROW_GAP) / 2;
  const yOf = new Map<number, number>();
  const bands = rows.map((row) => {
    const mine = versions.filter((v) => v.row === row);
    const top = y;
    for (const v of mine) {
      yOf.set(v.id, y);
      y += PITCH;
    }
    const bottom = y - PITCH;
    y += ROW_GAP;
    return { row, top, bottom, bornAt: Math.min(...mine.map((v) => v.bornAt)) };
  });
  return { yOf, bands };
}

function Camera() {
  return (
    <g className="iso-cam">
      <rect x="-8" y="-4.5" width="16" height="10" rx="2" />
      <rect x="-3" y="-7" width="6" height="3.5" rx="1" />
      <circle cy="0.5" r="2.7" />
    </g>
  );
}

function Padlock() {
  return (
    <g className="iso-lock">
      <path d="M-3 -1.5 v-2.2 a3 3 0 0 1 6 0 v2.2" />
      <rect x="-5.5" y="-1.5" width="11" height="8" rx="1.8" />
    </g>
  );
}

interface Props {
  autoPlay?: boolean;
}

export default function IsolationLevels({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [scenario, setScenario] = useState<ScenarioId>('fuzzy');
  const [level, setLevel] = useState<Level>('RC');
  const [product, setProduct] = useState<Product>('postgres');
  // 처음 한 번은 READ COMMITTED 를 끝까지 보여 준 뒤 저절로 REPEATABLE READ 로 넘어간다
  const [touring, setTouring] = useState(false);
  // 수준이나 제품을 바꾸면 결과 화면으로 곧장 가서 읽은 값을 바로 견줄 수 있게 한다
  const jump = useRef(false);

  const run = useMemo(() => simulate(scenario, level, product), [scenario, level, product]);
  const verdicts = useMemo(() => verdictsFor(scenario, product), [scenario, product]);
  const info = SCENARIOS.find((s) => s.id === scenario)!;

  const n = run.steps.length;
  const total = n + 2; // 시작 전 + 단계들 + 결과
  const stepper = useStepper(total, { interval: 4200 });
  useAutoStart(
    rootRef,
    () => {
      setTouring(true);
      stepper.restart();
    },
    autoPlay,
  );

  const finished = stepper.atEnd && !stepper.playing;
  useEffect(() => {
    if (!touring || !finished) return;
    if (level !== 'RC') {
      setTouring(false);
      return;
    }
    const id = window.setTimeout(() => {
      setLevel('RR');
      stepper.restart();
    }, 2600);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touring, finished, level]);

  useEffect(() => {
    if (!jump.current) return;
    jump.current = false;
    stepper.goTo(total - 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level, product, total]);

  const pickScenario = (next: ScenarioId) => {
    setTouring(false);
    setScenario(next);
    stepper.restart();
  };
  const pickLevel = (next: Level) => {
    setTouring(false);
    if (next === level) return;
    jump.current = true;
    setLevel(next);
  };
  const pickProduct = (next: Product) => {
    setTouring(false);
    if (next === product) return;
    jump.current = true;
    setProduct(next);
  };

  /* ---- 지금 보여 줄 범위 ---- */
  const frame = stepper.step;
  const shown = Math.min(frame, n);
  const current = frame >= 1 && frame <= n ? run.steps[frame - 1]! : null;
  const done = frame === n + 1;
  const visibleSteps = run.steps.filter((s) => s.no <= shown);

  const colW = (RIGHT - X1) / Math.max(n, 5);
  const cardW = colW - 12;
  const cx = (no: number) => X1 + (no - 0.5) * colW;
  const xEnd = shown === 0 ? X1 - 6 : X1 + shown * colW - 4;
  const { yOf, bands } = useMemo(() => layout(run.versions), [run]);

  /** 카드에서 테이블 쪽으로 난 변의 높이 */
  const inner = (tx: TxName) => (tx === 'A' ? LANE.A.card + CARD_H : LANE.B.card);

  const chip = done ? '결과' : current ? `${current.no}단계 · 트랜잭션 ${current.tx}` : '시작 전';
  const title = done ? run.verdict.title : current ? current.title : `${info.label} (${info.english})`;
  const body = done ? run.verdict.body : current ? current.body : info.intro;

  const cameras = new Set<string>();

  return (
    <div className="viz iso" ref={rootRef}>
      <div className="viz-toolbar iso-toolbar">
        <div className="iso-pick">
          <span>현상</span>
          <div className="viz-seg iso-seg" role="group" aria-label="보고 싶은 현상">
            {SCENARIOS.map((s) => (
              <button key={s.id} type="button" aria-pressed={scenario === s.id} onClick={() => pickScenario(s.id)}>
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <div className="iso-pick">
          <span>격리 수준</span>
          <div className="viz-seg iso-seg" role="group" aria-label="격리 수준">
            {LEVEL_ORDER.map((id) => (
              <button key={id} type="button" aria-pressed={level === id} onClick={() => pickLevel(id)}>
                {LEVELS[id]}
              </button>
            ))}
          </div>
        </div>
        <div className="iso-pick">
          <span>제품</span>
          <div className="viz-seg iso-seg" role="group" aria-label="어느 제품의 규칙으로 계산할지">
            {PRODUCT_ORDER.map((id) => (
              <button key={id} type="button" aria-pressed={product === id} onClick={() => pickProduct(id)}>
                {PRODUCTS[id]}
              </button>
            ))}
          </div>
        </div>
        <p className="iso-rule">
          <b>
            {PRODUCTS[product]}의 {LEVELS[level]}
          </b>
          {RULES[product][level]}
        </p>
      </div>

      <div className="viz-stage viz-stage--scroll">
        <svg
          className="iso-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`위아래는 트랜잭션 A와 B의 시간표, 가운데는 두 트랜잭션이 함께 쓰는 account 테이블의 행 버전. ${PRODUCTS[product]}, ${LEVELS[level]}, ${info.label}. ${title}. ${body}`}
        >
          <rect className="iso-band" x="0" y={TABLE_TOP - 4} width={W} height={TABLE_BOTTOM - TABLE_TOP + 8} />
          {current && <rect className="iso-now" x={X1 + (current.no - 1) * colW} y="28" width={colW} height="304" rx="8" />}

          {/* 머리줄: 단계 번호 */}
          <text className="iso-head" x="14" y={HEAD_Y}>
            시간 →
          </text>
          <text className="iso-head" x={GUTTER + 2 + PILL_W / 2} y={HEAD_Y} textAnchor="middle">
            처음
          </text>
          {run.steps.map((s) => (
            <text
              key={s.no}
              className="iso-head"
              data-now={current?.no === s.no || undefined}
              data-ahead={s.no > shown || undefined}
              x={cx(s.no)}
              y={HEAD_Y}
              textAnchor="middle"
            >
              {s.no}
            </text>
          ))}

          {/* 왼쪽 이름표 */}
          {TXS.map((tx) => (
            <g key={tx} className="iso-lane" data-tx={tx}>
              <circle cx="19" cy={LANE[tx].card + 14} r="5" />
              <text className="iso-lane__name" x="30" y={LANE[tx].card + 18}>
                트랜잭션 {tx}
              </text>
              <text className="iso-lane__role" x="14" y={LANE[tx].card + 36}>
                {info.roles[tx]}
              </text>
            </g>
          ))}
          <text className="iso-lane__role" x="14" y={TABLE_TOP + 12}>
            account 테이블
          </text>
          {bands
            .filter((band) => band.bornAt <= shown)
            .map((band) => (
              <g key={band.row} className="iso-rowname">
                <text x="14" y={(band.top + band.bottom) / 2 + 4}>
                  {band.row}번 계좌
                </text>
                <line x1={GUTTER - 6} x2={GUTTER - 6} y1={band.top - PILL_H / 2} y2={band.bottom + PILL_H / 2} />
              </g>
            ))}

          {/* 카드에서 버전으로 내려가는 선: 읽은 버전, 새로 만든 버전 */}
          {visibleSteps.map((s) => {
            const targets = s.read ? s.read.versions : s.wrote !== null ? [s.wrote] : [];
            if (s.outcome !== 'ok' || targets.length === 0) return null;
            const ys = targets.map((id) => yOf.get(id)!);
            const far = s.tx === 'A' ? Math.max(...ys) : Math.min(...ys);
            const reach = s.read ? far : far + (s.tx === 'A' ? -PILL_H / 2 : PILL_H / 2);
            return (
              <line
                key={s.no}
                className="iso-link"
                data-tx={s.tx}
                data-now={current?.no === s.no || undefined}
                x1={cx(s.no)}
                x2={cx(s.no)}
                y1={inner(s.tx)}
                y2={reach}
              />
            );
          })}

          {/* 행의 버전들 */}
          {run.versions
            .filter((v) => v.bornAt <= shown)
            .map((v) => {
              const y = yOf.get(v.id)!;
              const x0 = v.bornAt === 0 ? GUTTER + 2 : cx(v.bornAt) - PILL_W / 2;
              const start = x0 + PILL_W;
              const aborted = v.abortedAt !== null && v.abortedAt <= shown;
              const committed = v.committedAt !== null && v.committedAt <= shown;
              const old = committed && v.supersededAt !== null && v.supersededAt <= shown;
              const stop = aborted ? cx(v.abortedAt!) : xEnd;
              const commitX = committed ? (v.committedAt === 0 ? start : cx(v.committedAt!)) : stop;
              const oldX = old ? Math.max(commitX, cx(v.supersededAt!)) : stop;
              const state = aborted ? 'aborted' : old ? 'old' : committed ? 'committed' : 'pending';
              return (
                <g key={v.id} className="iso-version" data-by={v.by ?? 'init'} data-state={state}>
                  <rect className="iso-life iso-life--pending" x={start} y={y - 3} height="6" rx="3" style={px(commitX - start)} />
                  <rect className="iso-life iso-life--current" x={commitX} y={y - 3.5} height="7" rx="2" style={px(oldX - commitX)} />
                  <rect className="iso-life iso-life--old" x={oldX} y={y - 1.25} height="2.5" style={px(stop - oldX)} />
                  {committed && v.committedAt !== 0 && <rect className="iso-tick" x={commitX - 1.5} y={y - 8} width="3" height="16" rx="1.5" />}
                  {aborted && <path className="iso-cross" d={`M${stop - 5} ${y - 5} L${stop + 5} ${y + 5} M${stop + 5} ${y - 5} L${stop - 5} ${y + 5}`} />}
                  <rect className="iso-pill" x={x0} y={y - PILL_H / 2} width={PILL_W} height={PILL_H} rx="6" />
                  <text className="iso-pill__value" x={x0 + PILL_W / 2} y={y} textAnchor="middle" dominantBaseline="central">
                    {fmt(v.value)}
                  </text>
                  {aborted && <line className="iso-strike" x1={x0 + 8} x2={x0 + PILL_W - 8} y1={y} y2={y} />}
                </g>
              );
            })}

          {/* 읽은 자리 표시 */}
          {visibleSteps.flatMap((s) =>
            s.outcome === 'ok' && s.read
              ? s.read.versions.map((id) => {
                  const y = yOf.get(id)!;
                  return (
                    <g
                      key={`${s.no}-${id}`}
                      className="iso-read"
                      data-tx={s.tx}
                      data-dirty={s.read!.dirty || undefined}
                      data-now={current?.no === s.no || undefined}
                      transform={`translate(${cx(s.no)} ${y})`}
                    >
                      {s.read!.mode === 'locking' ? <rect x="-6" y="-6" width="12" height="12" rx="2.5" /> : <circle r="6" />}
                      {s.read!.dirty && (
                        <text textAnchor="middle" dominantBaseline="central">
                          !
                        </text>
                      )}
                    </g>
                  );
                })
              : [],
          )}

          {/* 기다린 구간 */}
          {visibleSteps
            .filter((s) => s.outcome === 'wait')
            .map((s) => {
              const until = s.waitEnd !== null && s.waitEnd <= shown ? cx(s.waitEnd) - cardW / 2 : xEnd;
              const y = LANE[s.tx].card + CARD_H / 2;
              return <line key={s.no} className="iso-wait" data-tx={s.tx} x1={cx(s.no) + cardW / 2} x2={Math.max(until, cx(s.no) + cardW / 2)} y1={y} y2={y} />;
            })}

          {/* 문장 카드 */}
          {visibleSteps.map((s) => (
            <g
              key={s.no}
              className="iso-card"
              data-tx={s.tx}
              data-outcome={s.outcome}
              data-now={current?.no === s.no || undefined}
              transform={`translate(${cx(s.no) - cardW / 2} ${LANE[s.tx].card})`}
            >
              <rect width={cardW} height={CARD_H} rx="8" />
              <text className="iso-card__label" x={cardW / 2} y="18" textAnchor="middle">
                {s.label}
              </text>
              <text className="iso-card__result" x={cardW / 2} y="35" textAnchor="middle">
                {s.result}
              </text>
            </g>
          ))}

          {/* 어느 사진으로 읽었나 */}
          {visibleSteps.map((s) => {
            if (s.outcome !== 'ok' || !s.read) return null;
            const y = LANE[s.tx].mark;
            if (s.read.mode === 'dirty') {
              return (
                <text key={s.no} className="iso-nosnap" x={cx(s.no)} y={y + 4} textAnchor="middle">
                  사진 없음
                </text>
              );
            }
            if (s.read.mode === 'locking') {
              return (
                <g key={s.no} className="iso-snap" data-tx={s.tx} transform={`translate(${cx(s.no)} ${y})`}>
                  <Padlock />
                </g>
              );
            }
            const at = s.read.snapshotAt!;
            const id = `${s.tx}-${at}`;
            const first = !cameras.has(id);
            cameras.add(id);
            const toward = s.tx === 'A' ? 7 : -7;
            return (
              <g key={s.no} className="iso-snap" data-tx={s.tx}>
                {at < s.no && <path d={`M${cx(at) + 11} ${y} H${cx(s.no)} v${toward}`} />}
                {first && (
                  <g transform={`translate(${cx(at)} ${y})`}>
                    <Camera />
                  </g>
                )}
              </g>
            );
          })}

          {/* 범례 */}
          <g className="iso-legend" transform={`translate(14 ${LEGEND_Y})`}>
            <rect className="iso-legend__pending" x="0" y="-4" width="24" height="8" rx="4" />
            <text x="30" y="4">
              커밋 전
            </text>
            <rect className="iso-legend__current" x="92" y="-3.5" width="24" height="7" rx="2" />
            <text x="122" y="4">
              커밋된 최신 버전
            </text>
            <rect className="iso-legend__old" x="232" y="-1.25" width="24" height="2.5" />
            <text x="262" y="4">
              옛 버전
            </text>
            <circle className="iso-legend__read" cx="328" cy="0" r="5.5" />
            <text x="339" y="4">
              읽은 버전
            </text>
            <g className="iso-snap" transform="translate(418 0)">
              <Camera />
            </g>
            <text x="432" y="4">
              사진을 찍은 때
            </text>
            <g className="iso-snap" transform="translate(536 -2)">
              <Padlock />
            </g>
            <text x="548" y="4">
              잠금을 걸고 읽음
            </text>
            <path className="iso-cross" d="M650 -4.5 L659 4.5 M659 -4.5 L650 4.5" />
            <text x="666" y="4">
              롤백
            </text>
          </g>
        </svg>
      </div>

      <div className="viz-panel iso-panel" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step iso-step">
          <div className="viz-step__head">
            <span className="viz-chip iso-chip" data-tx={current?.tx}>
              {chip}
            </span>
            <p className="viz-step__title" data-verdict={done ? (run.verdict.prevented ? 'ok' : 'bad') : undefined}>
              {done && <span aria-hidden="true">{run.verdict.prevented ? '✓ ' : '✕ '}</span>}
              {title}
            </p>
          </div>
          <p className="viz-step__body">{body}</p>
          {current && <code className="iso-sql">{current.sql}</code>}
          {current?.error && (
            <code className="iso-sql" data-error>
              {current.error}
            </code>
          )}
        </div>

        <div className="iso-result">
          <p>
            {PRODUCTS[product]}의 규칙으로 네 수준을 모두 돌린 결과 ({info.label})
          </p>
          <dl>
            {LEVEL_ORDER.map((id) => (
              <div key={id} data-on={id === level || undefined} data-ok={verdicts[id].prevented}>
                <dt>{LEVELS[id]}</dt>
                <dd>
                  <span aria-hidden="true">{verdicts[id].prevented ? '✓' : '✕'}</span> {verdicts[id].mark}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <StepControls stepper={stepper} labels={['시작 전', ...run.steps.map((s) => s.title), '결과']} />
    </div>
  );
}
