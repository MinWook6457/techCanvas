import { useEffect, useMemo, useRef, useState } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import {
  LINK_MTU,
  NODES,
  OVERHEAD,
  RECEIVER,
  SENDER,
  VNI,
  VXLAN_PORT,
  buildStages,
  overheadBytes,
  podMtu,
  type Mode,
  type NodeId,
  type Part,
  type Spot,
  type Target,
} from './podRoute';
import './PodNetworkPath.css';

const W = 760;
const H = 404;
const NX: Record<NodeId, number> = { A: 16, B: 396 };
const NODE_Y = 14;
const NODE_W = 348;
const NODE_H = 330;
/** 노드 왼쪽 끝에서 파드 중심까지 */
const POD_DX = [94, 254] as const;
const POD_W = 116;
const POD_Y = 46;
const POD_H = 62;
const BR_Y = 150;
const BOX_Y = 214;
const BOX_H = 54;
const ETH_Y = 290;
const ETH_H = 44;
const WIRE_Y = 372;
const MID_X = 380;
/** 패킷이 한 구간을 건너는 시간(ms) */
const MOVE_MS = 700;

type Pt = readonly [number, number];

const SPOTS = {} as Record<Spot, Pt>;
SPOTS.mid = [MID_X, WIRE_Y];
for (const id of ['A', 'B'] as NodeId[]) {
  const nx = NX[id];
  POD_DX.forEach((dx, i) => {
    const n = i + 1;
    SPOTS[`${id}.pod${n}` as Spot] = [nx + dx, POD_Y + POD_H];
    SPOTS[`${id}.veth${n}` as Spot] = [nx + dx, 129];
    SPOTS[`${id}.br${n}` as Spot] = [nx + dx, BR_Y + 15];
  });
  SPOTS[`${id}.rt` as Spot] = [nx + 91, BOX_Y];
  SPOTS[`${id}.vx` as Spot] = [nx + 257, BOX_Y];
  SPOTS[`${id}.eth` as Spot] = [nx + 174, ETH_Y];
  SPOTS[`${id}.down` as Spot] = [nx + 174, WIRE_Y];
}
const START = SPOTS['A.pod1'];

const pts = (spots: Spot[]) => spots.map((s) => SPOTS[s].join(',')).join(' ');
const last = <T,>(arr: T[]) => arr[arr.length - 1]!;

/** 꺾은선 위에서 처음부터 거리 d 만큼 간 점 */
function pointAt(line: Pt[], d: number): Pt {
  let left = d;
  for (let i = 1; i < line.length; i++) {
    const [x0, y0] = line[i - 1]!;
    const [x1, y1] = line[i]!;
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (left <= len && len > 0) return [x0 + ((x1 - x0) * left) / len, y0 + ((y1 - y0) * left) / len];
    left -= len;
  }
  return last(line);
}

function lengthOf(line: Pt[]): number {
  let sum = 0;
  for (let i = 1; i < line.length; i++) sum += Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]);
  return sum;
}

const TARGETS: { id: Target; label: string }[] = [
  { id: 'same', label: `${RECEIVER.same.name} · 같은 노드` },
  { id: 'other', label: `${RECEIVER.other.name} · 다른 노드` },
];
const MODES: { id: Mode; label: string }[] = [
  { id: 'overlay', label: '오버레이 (VXLAN)' },
  { id: 'direct', label: '직접 라우팅' },
];

interface Props {
  target?: Target;
  mode?: Mode;
  autoPlay?: boolean;
}

export default function PodNetworkPath({ target: initialTarget = 'other', mode: initialMode = 'overlay', autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const tokenRef = useRef<SVGGElement>(null);
  const prevRef = useRef<{ key: string; step: number } | null>(null);
  const [target, setTarget] = useState<Target>(initialTarget);
  const [mode, setMode] = useState<Mode>(initialMode);
  const stages = useMemo(() => buildStages(target, mode), [target, mode]);
  const stepper = useStepper(stages.length, { interval: 4200 });
  useAutoStart(rootRef, stepper.restart, autoPlay);

  const step = Math.min(stepper.step, stages.length - 1);
  const stage = stages[step]!;
  const dst = RECEIVER[target];
  const key = `${target}-${mode}`;

  const lit = new Set<Part>(stage.lit);
  const seen = new Set<Part>(stages.slice(0, step).flatMap((s) => s.lit));
  const state = (p: Part) => (lit.has(p) ? 'now' : seen.has(p) ? 'seen' : 'idle');

  const before: Spot[] = stages.slice(0, step).flatMap((s) => s.path);
  const nowPath: Spot[] = step > 0 ? [last(before), ...stage.path] : [];

  // 패킷 점은 화면에 붙은 뒤에만 옮긴다. 처음 그리는 자리는 늘 출발점이라 서버와 같다.
  useEffect(() => {
    const g = tokenRef.current;
    if (!g) return;
    const prev = prevRef.current;
    prevRef.current = { key, step };
    const place = (p: Pt) => g.setAttribute('transform', `translate(${p[0]} ${p[1]})`);
    const end = SPOTS[last(stage.path)];
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!prev || prev.key !== key || step !== prev.step + 1 || reduce) {
      place(end);
      return;
    }
    const line: Pt[] = [SPOTS[last(stages[prev.step]!.path)], ...stage.path.map((s) => SPOTS[s])];
    const total = lengthOf(line);
    place(line[0]!);
    const t0 = performance.now();
    let raf = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, (now - t0) / MOVE_MS);
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      place(pointAt(line, eased * total));
      if (t < 1) raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [key, step, stage, stages]);

  const choose = (next: { target?: Target; mode?: Mode }) => {
    if (next.target) setTarget(next.target);
    if (next.mode) setMode(next.mode);
    stepper.goTo(0);
  };

  const overhead = overheadBytes(mode);
  const outer = stage.wrapped
    ? [
        { name: '바깥 IP', bytes: OVERHEAD[0].bytes, text: `${NODES.A.ip} → ${NODES.B.ip}` },
        { name: 'UDP', bytes: OVERHEAD[1].bytes, text: `목적지 포트 ${VXLAN_PORT}` },
        { name: 'VXLAN', bytes: OVERHEAD[2].bytes, text: `VNI ${VNI}` },
        { name: '안쪽 이더넷', bytes: OVERHEAD[3].bytes, text: 'MAC 주소' },
      ]
    : [];

  return (
    <div className="viz pn" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="받는 파드">
          {TARGETS.map((t) => (
            <button key={t.id} type="button" aria-pressed={target === t.id} onClick={() => choose({ target: t.id })}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="viz-seg" role="group" aria-label="노드 사이를 건너는 방식">
          {MODES.map((m) => (
            <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => choose({ mode: m.id })}>
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div className="viz-stage viz-stage--scroll">
        <svg
          className="pn-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`노드 두 대와 파드 네 개. ${SENDER.name}(${SENDER.ip})에서 ${dst.name}(${dst.ip})로 가는 패킷. 현재 단계: ${stage.title}`}
        >
          {(['A', 'B'] as NodeId[]).map((id) => {
            const node = NODES[id];
            const nx = NX[id];
            return (
              <g key={id}>
                <rect className="pn-node" x={nx} y={NODE_Y} width={NODE_W} height={NODE_H} rx="16" />
                <text className="pn-name" x={nx + 14} y={NODE_Y + 22}>
                  {node.label}
                </text>
                <text className="pn-detail" x={nx + NODE_W - 14} y={NODE_Y + 22} textAnchor="end">
                  podCIDR {node.podCidr}
                </text>
              </g>
            );
          })}

          <path className="pn-wire-line" d={`M${NX.A + 174} ${ETH_Y + ETH_H} V${WIRE_Y} H${NX.B + 174} V${ETH_Y + ETH_H}`} />
          <text className="pn-detail" x={MID_X} y={WIRE_Y + 22} textAnchor="middle">
            물리 네트워크 · 192.168.0.0/24
          </text>

          {/* 지나온 길. 상자 밑에 깔려서 상자 사이 틈으로만 보인다 */}
          {before.length > 1 && <polyline className="pn-trail" points={pts(before)} />}
          {nowPath.length > 1 && <polyline key={`${key}-${step}`} className="pn-trail pn-trail--now" points={pts(nowPath)} pathLength={1} />}

          {(['A', 'B'] as NodeId[]).map((id) => {
            const node = NODES[id];
            const nx = NX[id];
            return (
              <g key={id}>
                {node.pods.map((pod, i) => {
                  const n = (i + 1) as 1 | 2;
                  const cx = nx + POD_DX[i]!;
                  return (
                    <g key={pod.name}>
                      <g className="pn-box" data-state={state(`${id}.veth${n}`)}>
                        <line className="pn-veth" x1={cx} y1={POD_Y + POD_H} x2={cx} y2={BR_Y} />
                        <text className="pn-small" x={cx + 8} y={135}>
                          veth
                        </text>
                      </g>
                      <g className="pn-box" data-state={state(`${id}.pod${n}`)} data-role={pod === SENDER ? 'from' : pod === dst ? 'to' : undefined}>
                        <rect x={cx - POD_W / 2} y={POD_Y} width={POD_W} height={POD_H} rx="10" />
                        <text className="pn-name" x={cx} y={POD_Y + 25} textAnchor="middle">
                          {pod.name}
                        </text>
                        <text className="pn-detail" x={cx} y={POD_Y + 46} textAnchor="middle">
                          {pod.ip}
                        </text>
                      </g>
                    </g>
                  );
                })}

                <g className="pn-box" data-state={state(`${id}.br`)}>
                  <rect x={nx + 16} y={BR_Y} width={NODE_W - 32} height={30} rx="8" />
                  <text className="pn-detail" x={nx + NODE_W / 2} y={BR_Y + 19} textAnchor="middle">
                    cni0 · {node.gateway}
                  </text>
                </g>

                <g className="pn-box" data-state={state(`${id}.rt`)}>
                  <rect x={nx + 16} y={BOX_Y} width={150} height={BOX_H} rx="10" />
                  <text className="pn-name" x={nx + 91} y={BOX_Y + 23} textAnchor="middle">
                    라우팅 표
                  </text>
                  <text className="pn-detail" x={nx + 91} y={BOX_Y + 42} textAnchor="middle">
                    ip route
                  </text>
                </g>

                <g className="pn-box" data-state={state(`${id}.vx`)} data-off={mode === 'direct' || undefined}>
                  <rect x={nx + 182} y={BOX_Y} width={150} height={BOX_H} rx="10" />
                  <text className="pn-name" x={nx + 257} y={BOX_Y + 23} textAnchor="middle">
                    flannel.1
                  </text>
                  <text className="pn-detail" x={nx + 257} y={BOX_Y + 42} textAnchor="middle">
                    {mode === 'overlay' ? `VXLAN · mtu ${podMtu('overlay')}` : '직접 라우팅엔 없음'}
                  </text>
                </g>

                <g className="pn-box" data-state={state(`${id}.eth`)}>
                  <rect x={nx + 90} y={ETH_Y} width={168} height={ETH_H} rx="10" />
                  <text className="pn-name" x={nx + 174} y={ETH_Y + 18} textAnchor="middle">
                    eth0
                  </text>
                  <text className="pn-detail" x={nx + 174} y={ETH_Y + 36} textAnchor="middle">
                    {node.ip} · mtu {LINK_MTU}
                  </text>
                </g>
              </g>
            );
          })}

          <g className="pn-token" ref={tokenRef} transform={`translate(${START[0]} ${START[1]})`} data-wrapped={stage.wrapped || undefined}>
            <circle className="pn-token__outer" r="12" />
            <circle className="pn-token__inner" r="7" />
          </g>
        </svg>
      </div>

      <div className="viz-panel viz-step" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step__head">
          <span className="viz-chip">{stage.chip}</span>
          <p className="viz-step__title">{stage.title}</p>
        </div>
        <p className="viz-step__body">{stage.body}</p>

        {stage.table && (
          <div className="pn-table">
            <p className="pn-table__owner">{stage.table.owner}</p>
            <ol>
              {stage.table.rows.map((row, i) => (
                <li key={row} data-hit={i === stage.table!.hit || undefined}>
                  <code>{row}</code>
                </li>
              ))}
            </ol>
          </div>
        )}

        <ol className="pn-packet" aria-label="지금 패킷의 헤더. 바깥쪽부터">
          {outer.map((h) => (
            <li key={h.name} data-layer="outer">
              <span className="pn-packet__name">
                {h.name} <small>{h.bytes}B</small>
              </span>
              <span className="pn-packet__text">{h.text}</span>
            </li>
          ))}
          <li data-layer="inner">
            <span className="pn-packet__name">
              {stage.wrapped ? '안쪽 IP' : 'IP'} <small>20B</small>
            </span>
            <span className="pn-packet__text">
              {SENDER.ip} → {dst.ip}
            </span>
          </li>
          <li data-layer="data">
            <span className="pn-packet__name">데이터</span>
          </li>
        </ol>
      </div>

      <div className="pn-mtu">
      <dl className="viz-readout">
        <div>
          <dt>노드 eth0 MTU</dt>
          <dd>{LINK_MTU}</dd>
        </div>
        <div>
          <dt>감싸는 데 드는 바이트</dt>
          <dd>{overhead}</dd>
        </div>
        <div>
          <dt>파드 eth0 MTU</dt>
          <dd>{podMtu(mode)}</dd>
        </div>
      </dl>
        <p className="pn-mtu__note">
          {mode === 'overlay'
            ? `${OVERHEAD.map((h) => `${h.name} ${h.bytes}`).join(' + ')} = ${overhead}`
            : '덧붙는 헤더가 없어 노드와 같은 MTU를 씁니다'}
        </p>
      </div>

      <StepControls stepper={stepper} labels={stages.map((s) => s.title)} />
    </div>
  );
}
