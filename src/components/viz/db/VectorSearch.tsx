import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import {
  BASE_EDGES,
  COUNT,
  ENTRY,
  POINTS,
  UPPER_EDGES,
  UPPER_IDS,
  nearest,
  search,
  type Method,
  type Vec,
} from './ann';
import './VectorSearch.css';

const METHODS: Record<Method, string> = {
  brute: '전부 비교',
  graph: '그래프 따라가기',
  layered: '층을 나눈 그래프',
};
const ORDER: Method[] = ['brute', 'graph', 'layered'];

/* ---- 그림 안의 자리 ---- */
const W = 720;
const H = 430;
const PAD = { x: 20, y: 16 };
const sx = (x: number) => PAD.x + x * (W - PAD.x * 2);
const sy = (y: number) => PAD.y + y * (H - PAD.y * 2);
const UPPER_SET = new Set(UPPER_IDS);

/** 처음 질문 자리: 출발점(왼쪽 아래)에서 먼 오른쪽 위 */
const DEFAULT_QUERY: Vec = { x: 0.82, y: 0.2 };

interface Props {
  autoPlay?: boolean;
}

export default function VectorSearch({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [method, setMethod] = useState<Method>('brute');
  const [query, setQuery] = useState<Vec>(DEFAULT_QUERY);
  // 처음 한 번은 세 방법을 차례로 보여 준다
  const [touring, setTouring] = useState(false);

  const runs = useMemo(
    () => ({ brute: search('brute', query), graph: search('graph', query), layered: search('layered', query) }),
    [query],
  );
  const truth = useMemo(() => nearest(query), [query]);
  const run = runs[method];

  const stepper = useStepper(run.frames.length, { interval: method === 'brute' ? 55 : 520 });
  useAutoStart(
    rootRef,
    () => {
      setTouring(true);
      stepper.restart();
    },
    autoPlay,
  );

  const frame = run.frames[stepper.step]!;
  const finished = stepper.atEnd && !stepper.playing;

  useEffect(() => {
    if (!touring || !finished) return;
    const next = ORDER[ORDER.indexOf(method) + 1];
    if (!next) {
      setTouring(false);
      return;
    }
    const id = window.setTimeout(() => {
      setMethod(next);
      stepper.restart();
    }, 1500);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touring, finished, method]);

  const choose = (next: Method) => {
    setTouring(false);
    setMethod(next);
    stepper.restart();
  };

  const moveQuery = (e: MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    const y = ((e.clientY - box.top) / box.height) * H;
    const clamp = (v: number) => Math.min(0.98, Math.max(0.02, v));
    setTouring(false);
    setQuery({ x: clamp((x - PAD.x) / (W - PAD.x * 2)), y: clamp((y - PAD.y) / (H - PAD.y * 2)) });
    stepper.restart();
  };

  const seen = new Set(frame.seen);
  const checking = new Set(frame.checking);
  const onPath = new Set(frame.path);
  const qx = sx(query.x);
  const qy = sy(query.y);
  const answer = stepper.atEnd ? run.result : null;
  const missed = stepper.atEnd && run.result !== truth;

  const pointState = (id: number) => {
    if (id === answer) return 'answer';
    if (method === 'brute' && id === frame.best) return 'best';
    if (id === frame.current) return 'current';
    if (onPath.has(id)) return 'path';
    if (seen.has(id)) return 'seen';
    return 'idle';
  };

  return (
    <div className="viz vs" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="찾는 방법">
          {ORDER.map((id) => (
            <button key={id} type="button" aria-pressed={method === id} onClick={() => choose(id)}>
              {METHODS[id]}
            </button>
          ))}
        </div>
        <ul className="viz-legend" aria-label="점 색의 뜻">
          <li>
            <i style={{ '--swatch': 'var(--s1)' } as CSSProperties} />
            거리를 잰 점
          </li>
          <li>
            <i style={{ '--swatch': 'var(--s2)' } as CSSProperties} />
            지나온 길
          </li>
          <li>
            <i style={{ '--swatch': 'var(--s3)' } as CSSProperties} />
            찾은 점
          </li>
        </ul>
      </div>

      <div className="viz-stage viz-stage--scroll">
        <svg
          className="vs-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`점 ${COUNT}개 가운데 질문과 가장 가까운 점을 찾는 그림. ${METHODS[method]}: 거리 계산 ${frame.comparisons}회.`}
          onClick={moveQuery}
        >
          <g className="vs-edges" data-hidden={method === 'brute' || undefined}>
            {BASE_EDGES.map(([a, b]) => (
              <line key={`${a}-${b}`} x1={sx(POINTS[a]!.x)} y1={sy(POINTS[a]!.y)} x2={sx(POINTS[b]!.x)} y2={sy(POINTS[b]!.y)} />
            ))}
          </g>
          {method === 'layered' && (
            <g className="vs-highways">
              {UPPER_EDGES.map(([a, b]) => (
                <line key={`${a}-${b}`} x1={sx(POINTS[a]!.x)} y1={sy(POINTS[a]!.y)} x2={sx(POINTS[b]!.x)} y2={sy(POINTS[b]!.y)} />
              ))}
            </g>
          )}

          {/* 이번에 거리를 재는 점들로 뻗는 선 */}
          {frame.checking.map((id) => (
            <line key={`ray-${stepper.step}-${id}`} className="vs-ray" x1={qx} y1={qy} x2={sx(POINTS[id]!.x)} y2={sy(POINTS[id]!.y)} />
          ))}

          {frame.path.length > 1 && (
            <polyline className="vs-path" points={frame.path.map((id) => `${sx(POINTS[id]!.x)},${sy(POINTS[id]!.y)}`).join(' ')} />
          )}

          {POINTS.map((p) => (
            <g key={p.id} className="vs-point" data-state={pointState(p.id)} data-checking={checking.has(p.id) || undefined}>
              {method === 'layered' && UPPER_SET.has(p.id) && <circle className="vs-point__ring" cx={sx(p.x)} cy={sy(p.y)} r="10.5" />}
              <circle className="vs-point__dot" cx={sx(p.x)} cy={sy(p.y)} r="5.5" />
            </g>
          ))}

          {method !== 'brute' && (
            <text className="vs-label" x={sx(POINTS[ENTRY]!.x) + 14} y={sy(POINTS[ENTRY]!.y) + 4}>
              출발점
            </text>
          )}
          {missed && (
            <g>
              <circle className="vs-truth" cx={sx(POINTS[truth]!.x)} cy={sy(POINTS[truth]!.y)} r="11" />
              <text className="vs-label" x={sx(POINTS[truth]!.x) + 15} y={sy(POINTS[truth]!.y) + 4}>
                진짜 가장 가까운 점
              </text>
            </g>
          )}

          <g className="vs-query" transform={`translate(${qx} ${qy})`}>
            <path d="M0 -9 L9 0 L0 9 L-9 0 Z" />
            <text className="vs-label" x="14" y="-9">
              질문
            </text>
          </g>
        </svg>
        <p className="viz-hint">빈 곳을 누르면 질문이 그 자리로 옮겨 갑니다</p>
      </div>

      <div className="viz-panel vs-panel" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div>
          <p className="vs-panel__label">이 질문에서 방법마다 거리를 잰 횟수</p>
          <ul className="vs-bars">
            {ORDER.map((id) => {
              const live = id === method;
              const value = live ? frame.comparisons : runs[id].comparisons;
              return (
                <li key={id} data-live={live || undefined}>
                  <span className="vs-bars__name">{METHODS[id]}</span>
                  <span className="vs-bars__track">
                    <span style={{ width: `${(value / COUNT) * 100}%` }} />
                  </span>
                  <span className="vs-bars__value">
                    {value}
                    {live && !stepper.atEnd ? '…' : '회'}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        <p className="viz-step__body vs-note">
          {stepper.atEnd
            ? missed
              ? '멈춘 자리가 진짜 가장 가까운 점이 아닙니다. 다 보지 않고 찾는 방법이 치르는 값입니다.'
              : method === 'brute'
                ? frame.note
                : `${frame.comparisons}번만 재고도 가장 가까운 점을 정확히 찾았습니다.`
            : frame.note}
        </p>
      </div>

      <StepControls stepper={stepper} variant="slider" />
    </div>
  );
}
