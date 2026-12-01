/**
 * 나머지 연산(hash mod N)과 일관된 해싱(해시 링)으로 키를 서버에 나누는 계산. 화면과 무관한 순수 함수만 둔다.
 *
 * 해시는 FNV-1a 에 MurmurHash3 의 마무리 섞기(fmix32)를 덧붙인 32비트 값이다.
 * 고정한 시드로 섞으므로 같은 이름은 언제나 같은 자리에 놓인다.
 */

export type Mode = 'mod' | 'ring';

/** 해시 시드. 바꾸면 키와 서버의 자리가 모두 달라진다. */
export const SEED = 0x5eed;
/** 링 한 바퀴의 크기 (32비트) */
export const RING_SIZE = 2 ** 32;
/** 그림에 올리는 키 개수 */
export const KEY_COUNT = 300;
/** 슬라이더로 고르는 서버당 가상 노드 수 */
export const VNODE_STEPS = [1, 2, 5, 10, 20, 50, 100, 200] as const;
export const INITIAL_SERVERS = ['S1', 'S2', 'S3', 'S4'];
export const MIN_SERVERS = 2;
export const MAX_SERVERS = 8;

export function hash32(text: string, seed: number = SEED): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** 키 이름 key-0, key-1, … 의 해시값 */
export function keyHashes(count: number = KEY_COUNT): number[] {
  return Array.from({ length: count }, (_, i) => hash32(`key-${i}`));
}

export interface RingPoint {
  pos: number;
  server: string;
}

/** 서버마다 가상 노드 vnodes 개를 링에 올리고 위치 순으로 정렬한다 */
export function buildRing(servers: string[], vnodes: number): RingPoint[] {
  const points: RingPoint[] = [];
  for (const server of servers) {
    for (let v = 0; v < vnodes; v++) points.push({ pos: hash32(`${server}#${v}`), server });
  }
  return points.sort((a, b) => a.pos - b.pos);
}

/** 링에서 h 이상인 첫 점(시계 방향으로 처음 만나는 서버). 끝을 넘으면 맨 앞으로 돌아간다. */
export function ownerOnRing(ring: RingPoint[], h: number): string {
  let lo = 0;
  let hi = ring.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ring[mid]!.pos < h) lo = mid + 1;
    else hi = mid;
  }
  return ring[lo === ring.length ? 0 : lo]!.server;
}

export function assign(hashes: number[], servers: string[], mode: Mode, vnodes: number): string[] {
  if (mode === 'mod') return hashes.map((h) => servers[h % servers.length]!);
  const ring = buildRing(servers, vnodes);
  return hashes.map((h) => ownerOnRing(ring, h));
}

export interface Placement {
  owners: string[];
  /** 직전 변경 때 서버가 바뀐 키 (변경이 없었으면 모두 false) */
  moved: boolean[];
  movedCount: number;
  /** 서버별 키 개수 */
  counts: Map<string, number>;
  /** 서버별로 이번 변경 때 새로 넘겨받은 키 개수 */
  movedIn: Map<string, number>;
}

export function place(
  hashes: number[],
  servers: string[],
  before: string[] | null,
  mode: Mode,
  vnodes: number,
): Placement {
  const owners = assign(hashes, servers, mode, vnodes);
  const prev = before ? assign(hashes, before, mode, vnodes) : owners;
  const moved = owners.map((o, i) => o !== prev[i]);
  const counts = new Map(servers.map((s) => [s, 0]));
  const movedIn = new Map(servers.map((s) => [s, 0]));
  owners.forEach((o, i) => {
    counts.set(o, counts.get(o)! + 1);
    if (moved[i]) movedIn.set(o, movedIn.get(o)! + 1);
  });
  return { owners, moved, movedCount: moved.filter(Boolean).length, counts, movedIn };
}

/** 가장 많이 맡은 서버가 평균의 몇 배인지 */
export function peakToMean(counts: Map<string, number>): number {
  const values = [...counts.values()];
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.max(...values) / mean;
}

/** 링에서 서버가 맡은 구간들. [시작, 끝) 위치 쌍 */
export function arcsOf(ring: RingPoint[], server: string): [number, number][] {
  const arcs: [number, number][] = [];
  ring.forEach((p, i) => {
    if (p.server !== server) return;
    const prev = ring[(i - 1 + ring.length) % ring.length]!.pos;
    arcs.push([prev, p.pos]);
  });
  return arcs;
}
