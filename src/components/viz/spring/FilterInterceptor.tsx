import { useRef, useState, type CSSProperties } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import {
  LINKS,
  NODE_H,
  NODES,
  SCENARIO_IDS,
  SCENARIOS,
  findLink,
  linkKey,
  viewAt,
  type Move,
  type NodeId,
  type ScenarioId,
} from './filterChain';
import './FilterInterceptor.css';

/**
 * 요청 하나가 필터 → DispatcherServlet → 인터셉터 → 컨트롤러를 지나는 길.
 * 정상 요청, 컨트롤러 예외, 필터 예외, 필터가 직접 응답하는 경우를 골라 보며
 * 예외가 어느 쪽에서 났느냐에 따라 @ExceptionHandler가 불리는지가 갈리는 것을 본다.
 */

const W = 760;
const H = 312;

const REGIONS = [
  { x: 128, w: 244, label: 'Tomcat이 맡는다', anchor: 'start' as const },
  { x: 388, w: 362, label: 'Spring이 맡는다', anchor: 'end' as const },
];
const REGION_Y = 34;
const REGION_H = 266;

type Pt = [number, number];

/** 상자 중심에서 (tx, ty) 쪽으로 나가는 선이 상자 테두리와 만나는 점 */
function edgePoint(id: NodeId, tx: number, ty: number, pad = 7): Pt {
  const n = NODES[id];
  const dx = tx - n.x;
  const dy = ty - n.y;
  const scale = Math.min((n.w / 2 + pad) / Math.abs(dx || 1e-9), (NODE_H / 2 + pad) / Math.abs(dy || 1e-9));
  return [n.x + dx * scale, n.y + dy * scale];
}

interface Path {
  a: Pt;
  b: Pt;
  /** 곡선의 조절점. 없으면 직선 */
  c?: Pt;
}

/** from 에서 to 로 가는 길의 모양. 그림에 정해 둔 길의 휨을 따른다. */
function pathOf(from: NodeId, to: NodeId): Path {
  const link = findLink(from, to);
  const A = NODES[from];
  const B = NODES[to];
  if (!link?.bend) {
    return { a: edgePoint(from, B.x, B.y), b: edgePoint(to, A.x, A.y) };
  }
  // 정해 둔 방향(link.from → link.to)의 왼쪽으로 휜다
  const P = NODES[link.from];
  const Q = NODES[link.to];
  const len = Math.hypot(Q.x - P.x, Q.y - P.y) || 1;
  const nx = (Q.y - P.y) / len;
  const ny = -(Q.x - P.x) / len;
  const c: Pt = [(P.x + Q.x) / 2 + nx * link.bend, (P.y + Q.y) / 2 + ny * link.bend];
  return { a: edgePoint(from, c[0], c[1]), b: edgePoint(to, c[0], c[1]), c };
}

const pointAt = ({ a, b, c }: Path, t: number): Pt => {
  if (!c) return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
};

const toD = ({ a, b, c }: Path) => (c ? `M${a[0]} ${a[1]} Q${c[0]} ${c[1]} ${b[0]} ${b[1]}` : `M${a[0]} ${a[1]} L${b[0]} ${b[1]}`);

const textWidth = (s: string) => [...s].reduce((w, ch) => w + (ch.charCodeAt(0) < 128 ? 7.4 : 12.4), 0);

/** 움직이는 꼬리표가 출발하고 멈추는 자리 */
function tagTrack(m: Move, path: Path, w: number): [Pt, Pt] {
  if (path.c) {
    // 곡선 위의 꼬리표는 선 위에 그대로 얹는다
    return [pointAt(path, 0.2), pointAt(path, 0.5)];
  }
  const { a, b } = path;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  // 가로에 가까운 길은 위쪽, 세로에 가까운 길은 오른쪽으로 띄운다
  let nx = -(b[1] - a[1]) / len;
  let ny = (b[0] - a[0]) / len;
  if (ny > 0.3 || (Math.abs(ny) <= 0.3 && nx < 0)) {
    nx = -nx;
    ny = -ny;
  }
  const link = findLink(m.from, m.to);
  if (link?.tagBelow) {
    nx = -nx;
    ny = -ny;
  }
  let gap = 21 + Math.max(0, w / 2 - 13) * Math.abs(nx);
  // 가로 길인데 두 상자 사이가 꼬리표보다 좁으면 상자 위로 올린다
  const cramped = Math.abs(ny) > 0.7 && w > len - 12;
  if (cramped) gap = NODE_H / 2 + 22;
  const at = (t: number): Pt => {
    const p = pointAt(path, t);
    return [p[0] + nx * gap, p[1] + ny * gap];
  };
  if (cramped) return [at(0.15), at(0.5)];
  const end = link?.tagEnd ?? 0.52;
  return [at(end - 0.4), at(end)];
}

interface Props {
  /** 처음 보여 줄 경우 */
  scenario?: ScenarioId;
  autoPlay?: boolean;
}

export default function FilterInterceptor({ scenario: initial = 'ok', autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [scenarioId, setScenarioId] = useState<ScenarioId>(initial);
  const scenario = SCENARIOS[scenarioId];
  const stepper = useStepper(scenario.steps.length, { interval: 4200 });
  useAutoStart(rootRef, stepper.restart, autoPlay);

  const { step } = stepper;
  const current = scenario.steps[step]!;
  const view = viewAt(scenarioId, step);
  const moves = current.moves ?? [];

  const choose = (id: ScenarioId) => {
    setScenarioId(id);
    stepper.restart();
  };

  return (
    <div className="viz fi" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg fi-seg" role="group" aria-label="요청이 겪는 일">
          {SCENARIO_IDS.map((id) => (
            <button key={id} type="button" aria-pressed={scenarioId === id} onClick={() => choose(id)}>
              {SCENARIOS[id].label}
            </button>
          ))}
        </div>
        <p className="fi-result">
          응답 <b>{scenario.result}</b>
        </p>
      </div>

      <div className="viz-stage viz-stage--scroll">
        <svg
          className="fi-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`${scenario.label}: 브라우저의 요청이 필터, DispatcherServlet, 인터셉터, 컨트롤러 쪽으로 들어가는 길. 아래에 Tomcat 오류 처리와 @ExceptionHandler가 있다. 현재 단계: ${current.title}`}
        >
          <defs>
            <marker id="fi-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M1 1 L9 5 L1 9 Z" className="fi-arrowhead" />
            </marker>
            <marker id="fi-arrow-error" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M1 1 L9 5 L1 9 Z" className="fi-arrowhead fi-arrowhead--error" />
            </marker>
          </defs>

          {REGIONS.map((r) => (
            <g key={r.label} className="fi-region">
              <rect x={r.x} y={REGION_Y} width={r.w} height={REGION_H} rx="16" />
              <text x={r.anchor === 'start' ? r.x + 14 : r.x + r.w - 14} y={REGION_Y + 21} textAnchor={r.anchor}>
                {r.label}
              </text>
            </g>
          ))}

          {LINKS.map((link) => {
            const key = linkKey(link.from, link.to);
            return (
              <path
                key={key}
                className="fi-link"
                data-route={view.route.has(key) || undefined}
                data-used={view.used.has(key) || undefined}
                d={toD(pathOf(link.from, link.to))}
              />
            );
          })}

          {moves.map((m) => (
            <path
              key={`live-${scenarioId}-${step}-${m.from}>${m.to}`}
              className="fi-link fi-link--live"
              data-error={m.error || undefined}
              d={toD(pathOf(m.from, m.to))}
              markerEnd={m.error ? 'url(#fi-arrow-error)' : 'url(#fi-arrow)'}
            />
          ))}

          {(Object.keys(NODES) as NodeId[]).map((id) => {
            const n = NODES[id];
            const sub = view.notes[id] ?? n.sub;
            return (
              <g
                key={id}
                className="fi-node"
                transform={`translate(${n.x} ${n.y})`}
                data-active={view.active.has(id) || undefined}
                data-idle={!view.reached.has(id) || undefined}
              >
                <rect x={-n.w / 2} y={-NODE_H / 2} width={n.w} height={NODE_H} rx="13" />
                <text className="fi-node__label" y="-6" textAnchor="middle" dominantBaseline="central">
                  {n.label}
                </text>
                <text key={sub} className="fi-node__sub" y="14" textAnchor="middle" dominantBaseline="central">
                  {sub}
                </text>
              </g>
            );
          })}

          {moves.map((m) => {
            const w = textWidth(m.label) + 34;
            const [from, to] = tagTrack(m, pathOf(m.from, m.to), w);
            return (
              <g
                key={`tag-${scenarioId}-${step}-${m.from}>${m.to}`}
                className="fi-tag"
                data-error={m.error || undefined}
                style={
                  {
                    '--fx': `${from[0]}px`,
                    '--fy': `${from[1]}px`,
                    '--tx': `${to[0]}px`,
                    '--ty': `${to[1]}px`,
                  } as CSSProperties
                }
              >
                <rect x={-w / 2} y="-13" width={w} height="26" rx="13" />
                <circle cx={-w / 2 + 13} cy="0" r="4" />
                <text x="7" textAnchor="middle" dominantBaseline="central">
                  {m.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="viz-panel viz-step" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step__head">
          <span className="viz-chip fi-chip" data-error={current.chip === '예외' || undefined}>
            {current.chip}
          </span>
          <p className="viz-step__title">{current.title}</p>
        </div>
        <p className="viz-step__body">{current.body}</p>
      </div>

      <StepControls stepper={stepper} labels={scenario.steps.map((s) => s.title)} />
    </div>
  );
}
