/**
 * 로드 밸런서 시뮬레이션. 똑같은 요청 흐름을 세 가지 방식으로 동시에 나눠 보고
 * 서버마다 일이 얼마나 쌓이는지 비교한다. 난수는 씨앗이 고정돼 있어 매번 같은 결과가 나온다.
 */

export const SERVERS = 4;
export const CLIENTS = 12;
/** 보통 요청과 느린 요청이 서버를 붙잡는 시간(틱) */
export const FAST = 4;
export const SLOW = 24;
/** 한 틱이 뜻하는 시간(초). 화면 표시용 */
export const DT = 0.1;

export type Algo = 'rr' | 'least' | 'hash';
export const ALGOS: Algo[] = ['rr', 'least', 'hash'];

export interface Job {
  left: number;
  slow: boolean;
}

export interface Pool {
  /** 서버마다 지금 처리 중인 요청 */
  servers: Job[][];
  /** 서버마다 지금까지 받은 요청 수 */
  handled: number[];
  /** 한 서버에 동시에 가장 많이 쌓였던 수 */
  peak: number;
  /** 서버가 꺼지면서 끊긴 요청 수 */
  dropped: number;
  /** 라운드 로빈의 다음 차례 */
  next: number;
}

export interface Params {
  /** 네 건 중 한 건은 여섯 배 오래 걸린다 */
  slowMix: boolean;
  /** 사용자 한 명이 전체 요청의 절반 가까이를 보낸다 */
  heavyClient: boolean;
  /** 3번 서버가 꺼져 있다 */
  down: boolean;
}

export interface Sim {
  tick: number;
  seed: number;
  pools: Record<Algo, Pool>;
}

export const DEFAULTS: Params = { slowMix: false, heavyClient: false, down: false };
const DOWN_INDEX = 2;

const newPool = (): Pool => ({
  servers: Array.from({ length: SERVERS }, () => []),
  handled: Array(SERVERS).fill(0),
  peak: 0,
  dropped: 0,
  next: 0,
});

export const createSim = (): Sim => ({ tick: 0, seed: 20261201, pools: { rr: newPool(), least: newPool(), hash: newPool() } });

/** 사용자 번호를 고르게 흩는 해시 */
export const hashOf = (client: number) => Math.imul(client + 1, 2654435761) >>> 0;

function pick(algo: Algo, pool: Pool, alive: number[], client: number): number {
  if (algo === 'rr') return alive[pool.next % alive.length]!;
  if (algo === 'hash') return alive[hashOf(client) % alive.length]!;
  return alive.reduce((best, i) => (pool.servers[i]!.length < pool.servers[best]!.length ? i : best), alive[0]!);
}

export function step(sim: Sim, params: Params): Sim {
  // 씨앗 하나에서 난수 세 개를 뽑는다 (선형 합동 생성기)
  let seed = sim.seed;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const r1 = rand();
  const r2 = rand();
  const r3 = rand();
  const client = params.heavyClient && r1 < 0.45 ? 0 : Math.floor(r2 * CLIENTS);
  const slow = params.slowMix && r3 < 0.25;
  const alive = Array.from({ length: SERVERS }, (_, i) => i).filter((i) => !(params.down && i === DOWN_INDEX));

  const pools = {} as Record<Algo, Pool>;
  for (const algo of ALGOS) {
    const prev = sim.pools[algo];
    let dropped = prev.dropped;
    const servers = prev.servers.map((jobs, i) => {
      if (params.down && i === DOWN_INDEX) {
        dropped += jobs.length;
        return [];
      }
      return jobs.map((j) => ({ ...j, left: j.left - 1 })).filter((j) => j.left > 0);
    });
    const pool: Pool = { servers, handled: [...prev.handled], peak: prev.peak, dropped, next: prev.next };
    const target = pick(algo, pool, alive, client);
    pool.servers[target]!.push({ left: slow ? SLOW : FAST, slow });
    pool.handled[target]!++;
    pool.next = prev.next + 1;
    pool.peak = Math.max(pool.peak, ...pool.servers.map((s) => s.length));
    pools[algo] = pool;
  }
  return { tick: sim.tick + 1, seed, pools };
}

/** 지금 가장 바쁜 서버와 가장 한가한 서버(켜져 있는 것만)의 차이 */
export function spread(pool: Pool, params: Params): number {
  const loads = pool.servers.filter((_, i) => !(params.down && i === DOWN_INDEX)).map((s) => s.length);
  return Math.max(...loads) - Math.min(...loads);
}
