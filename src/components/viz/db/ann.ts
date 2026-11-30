/**
 * 벡터 검색 그림의 데이터와 탐색 알고리즘. 화면과 무관한 순수 계산만 둔다.
 *
 * 실제 벡터는 수백~수천 차원이지만, 여기서는 눈으로 볼 수 있게 2차원 점으로 둔다.
 * 그래프 탐색은 HNSW 의 핵심만 남긴 단순한 형태다:
 *  - 아래층: 모든 점이 가까운 이웃 몇 개와 이어져 있다.
 *  - 위층: 듬성듬성 뽑은 점들끼리 길게 이어져 있다(고속도로).
 *  - 탐색: 지금 선 점의 이웃 중 질문에 더 가까운 점이 있으면 그리로 옮겨 가고, 없으면 멈춘다.
 * 진짜 HNSW 는 후보를 여러 개 들고 다녀서(ef) 놓치는 일을 줄인다.
 */

export interface Point {
  id: number;
  x: number;
  y: number;
}

export interface Vec {
  x: number;
  y: number;
}

/** 점의 개수 */
export const COUNT = 80;
/** 아래층에서 점 하나가 잇는 이웃 수 */
const NEIGHBORS = 5;
/** 위층에 올리는 점의 수와, 위층에서 잇는 이웃 수 */
const UPPER_COUNT = 10;
const UPPER_NEIGHBORS = 3;

function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

/** 서로 너무 붙지 않게 흩뿌린 점들 */
function scatter(): Point[] {
  const next = random(7);
  const points: Point[] = [];
  let gap = 0.085;
  let misses = 0;
  while (points.length < COUNT) {
    const candidate = { x: 0.04 + next() * 0.92, y: 0.06 + next() * 0.88 };
    if (points.every((p) => distance(p, candidate) >= gap)) {
      points.push({ id: points.length, ...candidate });
      misses = 0;
    } else if (++misses > 400) {
      gap *= 0.95; // 자리가 모자라면 간격 기준을 조금 푼다
      misses = 0;
    }
  }
  return points;
}

export const POINTS = scatter();

/** 각 점을 가장 가까운 k 개와 잇는다. 한쪽에서만 골랐어도 길은 양방향이다. */
function connect(ids: number[], k: number): Map<number, number[]> {
  const links = new Map<number, Set<number>>(ids.map((id) => [id, new Set<number>()]));
  for (const id of ids) {
    const nearest = ids
      .filter((other) => other !== id)
      .sort((a, b) => distance(POINTS[id]!, POINTS[a]!) - distance(POINTS[id]!, POINTS[b]!))
      .slice(0, k);
    for (const other of nearest) {
      links.get(id)!.add(other);
      links.get(other)!.add(id);
    }
  }
  return new Map([...links].map(([id, set]) => [id, [...set]]));
}

/** 위층에 올릴 점: 이미 고른 점들에서 가장 먼 점을 차례로 골라 고르게 퍼뜨린다 */
function spread(count: number): number[] {
  const corner = { x: 0, y: 1 };
  const first = POINTS.reduce((a, b) => (distance(a, corner) < distance(b, corner) ? a : b)).id;
  const chosen = [first];
  while (chosen.length < count) {
    let best = -1;
    let bestGap = -1;
    for (const p of POINTS) {
      if (chosen.includes(p.id)) continue;
      const gap = Math.min(...chosen.map((c) => distance(p, POINTS[c]!)));
      if (gap > bestGap) {
        bestGap = gap;
        best = p.id;
      }
    }
    chosen.push(best);
  }
  return chosen;
}

export const BASE = connect(
  POINTS.map((p) => p.id),
  NEIGHBORS,
);
export const UPPER_IDS = spread(UPPER_COUNT);
export const UPPER = connect(UPPER_IDS, UPPER_NEIGHBORS);
/** 탐색을 시작하는 점. 왼쪽 아래 구석의 위층 점. */
export const ENTRY = UPPER_IDS[0]!;

const edgeList = (graph: Map<number, number[]>) =>
  [...graph].flatMap(([a, list]) => list.filter((b) => a < b).map((b) => [a, b] as [number, number]));
export const BASE_EDGES = edgeList(BASE);
export const UPPER_EDGES = edgeList(UPPER);

export type Method = 'brute' | 'graph' | 'layered';

export interface Frame {
  /** 지금 서 있는 점 (전부 비교에서는 없음) */
  current: number | null;
  /** 이번에 새로 거리를 잰 점들 */
  checking: number[];
  /** 지금까지 거리를 잰 모든 점 */
  seen: number[];
  /** 지나온 점들 */
  path: number[];
  /** 지금까지 본 것 중 질문에 가장 가까운 점 */
  best: number | null;
  /** 거리 계산 횟수 */
  comparisons: number;
  layer: 'upper' | 'base' | null;
  note: string;
}

export interface SearchResult {
  frames: Frame[];
  result: number;
  comparisons: number;
}

/** 정답: 정말로 가장 가까운 점 */
export function nearest(query: Vec): number {
  return POINTS.reduce((a, b) => (distance(a, query) < distance(b, query) ? a : b)).id;
}

function bruteForce(query: Vec): SearchResult {
  const frames: Frame[] = [
    { current: null, checking: [], seen: [], path: [], best: null, comparisons: 0, layer: null, note: '모든 점과의 거리를 하나씩 잽니다.' },
  ];
  let best = 0;
  POINTS.forEach((p, i) => {
    if (distance(p, query) < distance(POINTS[best]!, query)) best = p.id;
    frames.push({
      current: null,
      checking: [p.id],
      seen: POINTS.slice(0, i + 1).map((q) => q.id),
      path: [],
      best,
      comparisons: i + 1,
      layer: null,
      note: i + 1 < COUNT ? `${i + 1}번째 점까지 확인했습니다.` : `${COUNT}개를 모두 확인했습니다. 가장 가까운 점이 확실합니다.`,
    });
  });
  return { frames, result: best, comparisons: COUNT };
}

function graphSearch(query: Vec, layered: boolean): SearchResult {
  const d = (id: number) => distance(POINTS[id]!, query);
  const seen = new Set<number>([ENTRY]);
  const path = [ENTRY];
  const frames: Frame[] = [];
  let current = ENTRY;
  let comparisons = 1;

  const push = (layer: 'upper' | 'base', checking: number[], note: string) =>
    frames.push({ current, checking, seen: [...seen], path: [...path], best: current, comparisons, layer, note });

  const walk = (graph: Map<number, number[]>, layer: 'upper' | 'base') => {
    for (;;) {
      const neighbors = graph.get(current) ?? [];
      const fresh = neighbors.filter((n) => !seen.has(n));
      fresh.forEach((n) => seen.add(n));
      comparisons += fresh.length;
      if (fresh.length > 0) push(layer, fresh, `이웃 ${fresh.length}개까지의 거리를 잽니다.`);

      const closest = neighbors.reduce((a, b) => (d(a) <= d(b) ? a : b), current);
      if (d(closest) >= d(current)) {
        push(layer, [], layer === 'upper' ? '위층에서는 더 가까운 이웃이 없습니다.' : '이웃 가운데 더 가까운 점이 없습니다. 여기서 멈춥니다.');
        return;
      }
      current = closest;
      path.push(current);
      push(layer, [], '질문에 더 가까운 이웃으로 옮깁니다.');
    }
  };

  if (layered) {
    push('upper', [], '듬성듬성한 위층에서 시작합니다.');
    walk(UPPER, 'upper');
    push('base', [], '같은 자리에서 아래층으로 내려가 촘촘한 길로 마저 찾습니다.');
    walk(BASE, 'base');
  } else {
    push('base', [], '정해진 출발점에서 시작합니다.');
    walk(BASE, 'base');
  }

  return { frames, result: current, comparisons };
}

export function search(method: Method, query: Vec): SearchResult {
  if (method === 'brute') return bruteForce(query);
  return graphSearch(query, method === 'layered');
}
