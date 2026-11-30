/**
 * 인덱스 그림의 데이터와 탐색 과정. 화면과 무관한 순수 계산만 둔다.
 *
 * 값 27개를 한 노드에 최대 3개씩 담는 작은 B+트리로 만든다(실제 DB 는 한 노드에 수백 개).
 * 테이블은 정렬되지 않은 채 "들어온 순서대로" 저장되어 있다고 가정한다.
 */

export const KEYS = [
  3, 7, 12, 15, 19, 24, 28, 31, 36, 41, 45, 48, 52, 57, 60, 63, 68, 72, 75, 79, 84, 88, 91, 93, 95, 97, 99,
];

const FANOUT = 3;

export interface TreeNode {
  id: string;
  /** 0 = 루트, 1 = 중간, 2 = 잎 */
  level: 0 | 1 | 2;
  /** 잎에서는 실제 값, 그 위에서는 "여기부터는 오른쪽 가지" 라는 경계값 */
  keys: number[];
  children: string[];
  /** 이 노드 아래에 있는 가장 작은 값 */
  min: number;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function build() {
  const leaves: TreeNode[] = chunk(KEYS, FANOUT).map((keys, i) => ({
    id: `leaf-${i}`,
    level: 2,
    keys,
    children: [],
    min: keys[0]!,
  }));
  const inner: TreeNode[] = chunk(leaves, FANOUT).map((group, i) => ({
    id: `inner-${i}`,
    level: 1,
    keys: group.slice(1).map((n) => n.min),
    children: group.map((n) => n.id),
    min: group[0]!.min,
  }));
  const root: TreeNode = {
    id: 'root',
    level: 0,
    keys: inner.slice(1).map((n) => n.min),
    children: inner.map((n) => n.id),
    min: inner[0]!.min,
  };
  return { root, inner, leaves };
}

export const TREE = build();
export const NODES = new Map<string, TreeNode>(
  [TREE.root, ...TREE.inner, ...TREE.leaves].map((n) => [n.id, n]),
);

/** 테이블에 저장된 순서 (정렬되어 있지 않다). 같은 seed 면 항상 같은 순서. */
function shuffle(values: number[], seed: number): number[] {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...values];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export const ROWS = shuffle(KEYS, 2024);
/** 처음 보여 줄 찾는 값: 테이블의 뒤쪽에 있어서 훑기가 오래 걸리는 값 */
export const DEFAULT_TARGET = ROWS[20]!;

export interface Frame {
  /** 지금 읽고 있는 트리 노드 */
  node: string | null;
  /** 지금 읽고 있는 테이블 행의 위치 */
  row: number | null;
  /** 이미 읽은 것들 */
  seenNodes: string[];
  seenRows: number[];
  /** 지금까지 읽은 블록 수 (노드 하나, 행 하나를 각각 한 번으로 센다) */
  reads: number;
  found: boolean;
  note: string;
}

/** 인덱스 없이: 첫 행부터 하나씩 읽으며 비교한다 */
export function scanFrames(target: number): Frame[] {
  const frames: Frame[] = [
    { node: null, row: null, seenNodes: [], seenRows: [], reads: 0, found: false, note: '첫 행부터 차례로 읽습니다.' },
  ];
  for (let i = 0; i < ROWS.length; i++) {
    const found = ROWS[i] === target;
    frames.push({
      node: null,
      row: i,
      seenNodes: [],
      seenRows: Array.from({ length: i }, (_, k) => k),
      reads: i + 1,
      found,
      note: found ? `${i + 1}번째 행: ${ROWS[i]}. 찾았습니다.` : `${i + 1}번째 행: ${ROWS[i]}. 아닙니다.`,
    });
    if (found) break;
  }
  return frames;
}

/** 경계값 [a, b] 를 보고 몇 번째 가지로 내려갈지 정한다 */
function branch(keys: number[], target: number): { index: number; why: string } {
  const [a, b] = keys as [number, number];
  if (target < a) return { index: 0, why: `${target} < ${a} 이므로 왼쪽 가지로 내려갑니다.` };
  if (target < b) return { index: 1, why: `${a} ≤ ${target} < ${b} 이므로 가운데 가지로 내려갑니다.` };
  return { index: 2, why: `${target} ≥ ${b} 이므로 오른쪽 가지로 내려갑니다.` };
}

/** 인덱스 사용: 루트에서 잎까지 한 층에 노드 하나씩만 읽고, 마지막에 행을 바로 읽는다 */
export function indexFrames(target: number): Frame[] {
  const frames: Frame[] = [
    { node: null, row: null, seenNodes: [], seenRows: [], reads: 0, found: false, note: '트리의 꼭대기(루트)에서 시작합니다.' },
  ];
  const seen: string[] = [];
  let node = TREE.root;
  let reads = 0;

  while (node.level < 2) {
    reads++;
    const { index, why } = branch(node.keys, target);
    frames.push({
      node: node.id,
      row: null,
      seenNodes: [...seen],
      seenRows: [],
      reads,
      found: false,
      note: `${node.level === 0 ? '루트' : '중간 노드'}: ${why}`,
    });
    seen.push(node.id);
    node = NODES.get(node.children[index]!)!;
  }

  reads++;
  frames.push({
    node: node.id,
    row: null,
    seenNodes: [...seen],
    seenRows: [],
    reads,
    found: false,
    note: `잎 노드에서 찾았습니다: ${target}. 잎에는 그 행이 테이블의 몇 번째에 있는지가 적혀 있습니다.`,
  });
  seen.push(node.id);

  reads++;
  frames.push({
    node: null,
    row: ROWS.indexOf(target),
    seenNodes: [...seen],
    seenRows: [],
    reads,
    found: true,
    note: `적힌 위치(${ROWS.indexOf(target) + 1}번째 행)로 곧장 가서 읽습니다. 다른 행은 건드리지 않았습니다.`,
  });
  return frames;
}
