import { useEffect, useMemo, useRef, useState } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import { DEFAULT_TARGET, NODES, ROWS, TREE, indexFrames, scanFrames, type TreeNode } from './btree';
import './BTreeIndex.css';

type Mode = 'scan' | 'index';
const MODES: Record<Mode, string> = { scan: '인덱스 없이 훑기', index: '인덱스로 찾기' };

/* ---- 그림 안의 자리 ---- */
const W = 760;
const H = 388;
const LEVEL_Y = [44, 124, 204];
const NODE_H = 30;
const ROW_Y = 318;
const ROW_W = 26;
const ROW_H = 30;
const ROW_X0 = (W - ROWS.length * ROW_W) / 2;

const LEAF_W = 76;
const leafX = (i: number) => 46 + i * 83.5;
const POSITION = new Map<string, { x: number; y: number; w: number }>();
TREE.leaves.forEach((n, i) => POSITION.set(n.id, { x: leafX(i), y: LEVEL_Y[2]!, w: LEAF_W }));
TREE.inner.forEach((n, i) => POSITION.set(n.id, { x: leafX(i * 3 + 1), y: LEVEL_Y[1]!, w: 84 }));
POSITION.set(TREE.root.id, { x: leafX(4), y: LEVEL_Y[0]!, w: 84 });

const rowX = (i: number) => ROW_X0 + i * ROW_W + ROW_W / 2;

function Node({ node, state, target }: { node: TreeNode; state: 'idle' | 'seen' | 'now'; target: number | null }) {
  const p = POSITION.get(node.id)!;
  const cell = p.w / node.keys.length;
  return (
    <g className="bt-node" data-state={state} transform={`translate(${p.x - p.w / 2} ${p.y - NODE_H / 2})`}>
      <rect width={p.w} height={NODE_H} rx="7" />
      {node.keys.map((key, i) => (
        <g key={key}>
          {i > 0 && <line x1={cell * i} y1="5" x2={cell * i} y2={NODE_H - 5} />}
          {key === target && <rect className="bt-node__hit" x={cell * i + 3} y="3" width={cell - 6} height={NODE_H - 6} rx="5" />}
          <text
            x={cell * i + cell / 2}
            y={NODE_H / 2}
            textAnchor="middle"
            dominantBaseline="central"
            data-hit={key === target || undefined}
          >
            {key}
          </text>
        </g>
      ))}
    </g>
  );
}

interface Props {
  autoPlay?: boolean;
}

export default function BTreeIndex({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>('scan');
  const [target, setTarget] = useState(DEFAULT_TARGET);
  // 처음 한 번은 훑기를 보여 준 뒤 저절로 인덱스 쪽으로 넘어간다
  const [touring, setTouring] = useState(false);

  const scan = useMemo(() => scanFrames(target), [target]);
  const index = useMemo(() => indexFrames(target), [target]);
  const frames = mode === 'scan' ? scan : index;

  const stepper = useStepper(frames.length, { interval: mode === 'scan' ? 260 : 1900 });
  useAutoStart(
    rootRef,
    () => {
      setTouring(true);
      stepper.restart();
    },
    autoPlay,
  );

  const frame = frames[stepper.step]!;
  const finished = stepper.atEnd && !stepper.playing;

  useEffect(() => {
    if (!touring || mode !== 'scan' || !finished) return;
    const id = window.setTimeout(() => {
      setTouring(false);
      setMode('index');
      stepper.restart();
    }, 1600);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touring, mode, finished]);

  const choose = (next: Mode) => {
    setTouring(false);
    setMode(next);
    stepper.restart();
  };
  const pick = (value: number) => {
    setTouring(false);
    setTarget(value);
    stepper.restart();
  };

  const nodeState = (id: string) => (frame.node === id ? 'now' : frame.seenNodes.includes(id) ? 'seen' : 'idle');
  const rowState = (i: number) => {
    if (frame.row === i) return frame.found ? 'found' : 'now';
    return frame.seenRows.includes(i) ? 'seen' : 'idle';
  };

  // 인덱스 탐색이 지나간 가지
  const pathIds = [...frame.seenNodes, ...(frame.node ? [frame.node] : [])];
  const onPath = (parent: string, child: string) => pathIds.includes(parent) && pathIds.includes(child);

  // 잎에서 테이블 행으로 가는 화살표
  const targetRow = ROWS.indexOf(target);
  const leaf = TREE.leaves.find((n) => n.keys.includes(target))!;
  const leafPos = POSITION.get(leaf.id)!;
  const hitX = leafPos.x - leafPos.w / 2 + (leafPos.w / 3) * (leaf.keys.indexOf(target) + 0.5);
  const showPointer = mode === 'index' && pathIds.includes(leaf.id);

  return (
    <div className="viz bt" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="찾는 방법">
          {(Object.keys(MODES) as Mode[]).map((id) => (
            <button key={id} type="button" aria-pressed={mode === id} onClick={() => choose(id)}>
              {MODES[id]}
            </button>
          ))}
        </div>
        <code className="bt-query">
          WHERE 주문번호 = <b>{target}</b>
        </code>
      </div>

      <div className="viz-stage viz-stage--scroll">
        <svg
          className="bt-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="group"
          aria-label={`위쪽은 3층짜리 B-트리 인덱스, 아래쪽은 저장된 순서대로 놓인 테이블 행 27개. ${frame.note}`}
        >
          <text className="bt-caption" x="16" y="22">
            인덱스: 값의 크기순으로 정리된 트리
          </text>
          <text className="bt-caption" x={ROW_X0} y={ROW_Y - ROW_H / 2 - 12}>
            테이블: 들어온 순서대로 저장된 행 (눌러서 찾을 값을 바꿀 수 있습니다)
          </text>

          <g data-dim={mode === 'scan' || undefined} className="bt-tree">
            {[TREE.root, ...TREE.inner].flatMap((parent) =>
              parent.children.map((childId) => {
                const a = POSITION.get(parent.id)!;
                const b = POSITION.get(childId)!;
                return (
                  <line
                    key={`${parent.id}-${childId}`}
                    className="bt-edge"
                    data-on={onPath(parent.id, childId) || undefined}
                    x1={a.x}
                    y1={a.y + NODE_H / 2}
                    x2={b.x}
                    y2={b.y - NODE_H / 2}
                  />
                );
              }),
            )}
            {[...NODES.values()].map((node) => (
              <Node
                key={node.id}
                node={node}
                state={nodeState(node.id)}
                target={node.level === 2 && pathIds.includes(node.id) ? target : null}
              />
            ))}
          </g>

          {showPointer && (
            <path
              className="bt-pointer"
              data-on={frame.found || undefined}
              d={`M${hitX} ${LEVEL_Y[2]! + NODE_H / 2} C${hitX} ${LEVEL_Y[2]! + 62} ${rowX(targetRow)} ${ROW_Y - 78} ${rowX(targetRow)} ${ROW_Y - ROW_H / 2 - 3}`}
            />
          )}

          {ROWS.map((value, i) => (
            <g
              key={value}
              className="bt-row"
              data-state={rowState(i)}
              role="button"
              tabIndex={0}
              aria-label={`${value} 찾기`}
              onClick={() => pick(value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  pick(value);
                }
              }}
            >
              <rect x={ROW_X0 + i * ROW_W + 1.5} y={ROW_Y - ROW_H / 2} width={ROW_W - 3} height={ROW_H} rx="5" />
              <text x={rowX(i)} y={ROW_Y} textAnchor="middle" dominantBaseline="central">
                {value}
              </text>
            </g>
          ))}
          <text className="bt-caption bt-caption--small" x={ROW_X0} y={ROW_Y + ROW_H / 2 + 18}>
            1번째 행
          </text>
          <text className="bt-caption bt-caption--small" x={W - ROW_X0} y={ROW_Y + ROW_H / 2 + 18} textAnchor="end">
            27번째 행
          </text>
        </svg>
      </div>

      <div className="viz-panel bt-panel" aria-live={stepper.playing ? 'off' : 'polite'}>
        <dl className="viz-readout">
          <div>
            <dt>지금까지 읽은 횟수</dt>
            <dd>{frame.reads}</dd>
          </div>
          <div>
            <dt>훑기는 모두</dt>
            <dd>{scan.at(-1)!.reads}번</dd>
          </div>
          <div>
            <dt>인덱스는 모두</dt>
            <dd>{index.at(-1)!.reads}번</dd>
          </div>
        </dl>
        <p className="viz-step__body bt-note">{frame.note}</p>
      </div>

      <StepControls stepper={stepper} variant="slider" />
    </div>
  );
}
