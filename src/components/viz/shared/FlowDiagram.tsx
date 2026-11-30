import { useMemo, useRef, type CSSProperties } from 'react';
import StepControls from './StepControls';
import { useAutoStart, useStepper } from './useStepper';
import './FlowDiagram.css';

/**
 * "상자들 사이로 무언가가 오가는 과정"을 단계별로 보여 주는 범용 흐름도.
 * 상자(nodes), 길(links), 단계(steps)를 데이터로 넘기기만 하면 되므로
 * 새 글을 쓸 때 그림 코드를 다시 짤 필요가 없다. 사용 예: rag/RagPipeline.tsx
 */

export interface FlowNode {
  id: string;
  /** 상자 중심 좌표 (viewBox 기준) */
  x: number;
  y: number;
  label: string;
  sub?: string;
  w?: number;
  h?: number;
}

export interface FlowLink {
  from: string;
  to: string;
}

export interface FlowMove {
  from: string;
  to: string;
  /** 오가는 것에 붙는 꼬리표 */
  label: string;
}

export interface FlowStep {
  /** phases 의 id */
  phase: string;
  title: string;
  body: string;
  /** 이 단계에서 이동하는 것들. links 에 있는 길이어야 한다(방향은 반대여도 된다). */
  moves?: FlowMove[];
  /** 이동 없이 강조만 할 상자 */
  focus?: string[];
  /** 이 단계부터 상자의 작은 글씨를 바꾼다 (이후 단계에도 유지) */
  notes?: Record<string, string>;
}

interface Props {
  nodes: FlowNode[];
  links: FlowLink[];
  phases: { id: string; label: string }[];
  steps: FlowStep[];
  /** 그림의 가로·세로 크기 */
  size?: [number, number];
  /** 그림 위에 얹는 작은 안내 글 */
  annotations?: { x: number; y: number; text: string }[];
  /** 상자 여러 개를 한 묶음으로 감싸는 점선 영역 (예: "여기까지는 Tomcat") */
  regions?: { x: number; y: number; w: number; h: number; label: string }[];
  /** 자동 재생 시 한 단계에 머무는 시간(ms) */
  interval?: number;
  autoPlay?: boolean;
  ariaLabel: string;
}

const NODE_W = 128;
const NODE_H = 62;

type Point = [number, number];
type Sized = Required<Pick<FlowNode, 'x' | 'y' | 'w' | 'h'>>;

/** 상자 중심에서 (tx, ty) 쪽으로 나가는 선이 상자 테두리와 만나는 점 */
function edgePoint(n: Sized, tx: number, ty: number, pad = 7): Point {
  const dx = tx - n.x;
  const dy = ty - n.y;
  const scale = Math.min((n.w / 2 + pad) / Math.abs(dx || 1e-9), (n.h / 2 + pad) / Math.abs(dy || 1e-9));
  return [n.x + dx * scale, n.y + dy * scale];
}

const textWidth = (s: string) => [...s].reduce((w, ch) => w + (ch.charCodeAt(0) < 128 ? 7.4 : 12.4), 0);

export default function FlowDiagram({
  nodes,
  links,
  phases,
  steps,
  size = [760, 420],
  annotations = [],
  regions = [],
  interval = 4200,
  autoPlay = true,
  ariaLabel,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stepper = useStepper(steps.length, { interval });
  useAutoStart(rootRef, stepper.restart, autoPlay);
  const { step } = stepper;
  const current = steps[step]!;

  const byId = useMemo(() => {
    const map = new Map<string, FlowNode & Sized>();
    for (const n of nodes) map.set(n.id, { ...n, w: n.w ?? NODE_W, h: n.h ?? NODE_H });
    return map;
  }, [nodes]);

  const segment = (from: string, to: string): [Point, Point] => {
    const a = byId.get(from)!;
    const b = byId.get(to)!;
    return [edgePoint(a, b.x, b.y), edgePoint(b, a.x, a.y)];
  };

  // 지금까지 한 번이라도 등장한 상자·길, 그리고 누적된 작은 글씨
  const { reached, used, notes } = useMemo(() => {
    const reached = new Set<string>();
    const used = new Set<string>();
    const notes: Record<string, string> = {};
    for (const s of steps.slice(0, step + 1)) {
      for (const id of s.focus ?? []) reached.add(id);
      for (const m of s.moves ?? []) {
        reached.add(m.from).add(m.to);
        used.add(`${m.from}>${m.to}`).add(`${m.to}>${m.from}`);
      }
      Object.assign(notes, s.notes);
    }
    return { reached, used, notes };
  }, [steps, step]);

  const active = new Set([...(current.focus ?? []), ...(current.moves ?? []).flatMap((m) => [m.from, m.to])]);
  const phaseLabel = phases.find((p) => p.id === current.phase)?.label ?? '';

  return (
    <div className="viz fd" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="구간 바로가기">
          {phases.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={current.phase === p.id}
              onClick={() => stepper.goTo(steps.findIndex((s) => s.phase === p.id))}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="viz-stage viz-stage--scroll">
        <svg
          className="fd-svg"
          viewBox={`0 0 ${size[0]} ${size[1]}`}
          role="img"
          aria-label={`${ariaLabel}. 현재 단계: ${current.title}`}
        >
          <defs>
            <marker id="fd-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M1 1 L9 5 L1 9 Z" className="fd-arrowhead" />
            </marker>
          </defs>

          {regions.map((r) => (
            <g key={r.label} className="fd-region">
              <rect x={r.x} y={r.y} width={r.w} height={r.h} rx="16" />
              <text x={r.x + 14} y={r.y + 21}>
                {r.label}
              </text>
            </g>
          ))}

          {annotations.map((a) => (
            <text key={a.text} className="fd-annotation" x={a.x} y={a.y}>
              {a.text}
            </text>
          ))}

          {links.map((link) => {
            const [a, b] = segment(link.from, link.to);
            return (
              <line
                key={`${link.from}>${link.to}`}
                className="fd-link"
                data-used={used.has(`${link.from}>${link.to}`) || undefined}
                x1={a[0]}
                y1={a[1]}
                x2={b[0]}
                y2={b[1]}
              />
            );
          })}

          {(current.moves ?? []).map((m) => {
            const [a, b] = segment(m.from, m.to);
            return (
              <line
                key={`live-${step}-${m.from}>${m.to}`}
                className="fd-link fd-link--live"
                x1={a[0]}
                y1={a[1]}
                x2={b[0]}
                y2={b[1]}
                markerEnd="url(#fd-arrow)"
              />
            );
          })}

          {[...byId.values()].map((n) => {
            const sub = notes[n.id] ?? n.sub;
            return (
              <g
                key={n.id}
                className="fd-node"
                transform={`translate(${n.x} ${n.y})`}
                data-active={active.has(n.id) || undefined}
                data-idle={!reached.has(n.id) || undefined}
              >
                <rect x={-n.w / 2} y={-n.h / 2} width={n.w} height={n.h} rx="13" />
                <text className="fd-node__label" y={sub ? -6 : 0} textAnchor="middle" dominantBaseline="central">
                  {n.label}
                </text>
                {sub && (
                  <text key={sub} className="fd-node__sub" y="14" textAnchor="middle" dominantBaseline="central">
                    {sub}
                  </text>
                )}
              </g>
            );
          })}

          {(current.moves ?? []).map((m) => {
            const [a, b] = segment(m.from, m.to);
            const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
            // 꼬리표는 선 옆으로 띄운다: 가로에 가까운 길은 위쪽, 세로에 가까운 길은 오른쪽
            let nx = -(b[1] - a[1]) / len;
            let ny = (b[0] - a[0]) / len;
            if (ny > 0.3 || (Math.abs(ny) <= 0.3 && nx < 0)) {
              nx = -nx;
              ny = -ny;
            }
            const w = textWidth(m.label) + 34;
            // 세로 길에서는 꼬리표 폭의 절반만큼 더 밀어내야 선을 가리지 않는다
            let gap = 21 + Math.max(0, w / 2 - 13) * Math.abs(nx);
            // 가로 길인데 두 상자 사이가 꼬리표보다 좁으면, 상자 위로 올려 겹치지 않게 한다
            const cramped = Math.abs(ny) > 0.7 && w > len - 12;
            if (cramped) gap = Math.max(byId.get(m.from)!.h, byId.get(m.to)!.h) / 2 + 22;
            const at = (t: number): Point => [a[0] + (b[0] - a[0]) * t + nx * gap, a[1] + (b[1] - a[1]) * t + ny * gap];
            const from = at(cramped ? 0.15 : 0.12);
            const to = at(cramped ? 0.5 : 0.52);
            return (
              <g
                key={`tag-${step}-${m.from}>${m.to}`}
                className="fd-tag"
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
          <span className="viz-chip">{phaseLabel}</span>
          <p className="viz-step__title">{current.title}</p>
        </div>
        <p className="viz-step__body">{current.body}</p>
      </div>

      <StepControls stepper={stepper} labels={steps.map((s) => s.title)} />
    </div>
  );
}
