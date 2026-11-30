/**
 * Tomcat 커넥터가 연결과 스레드를 짝짓는 두 방식을 흉내 낸 작은 시뮬레이션. 화면과 무관한 순수 계산만 둔다.
 *
 * 실제 기본값(연결 8192, 작업 스레드 200)을 비율 그대로 약 25분의 1로 줄였다. 연결 328개, 작업 스레드 8개.
 * 8192 ÷ 200 ≈ 41 이라서 연결을 한 줄에 41개씩 놓으면 "한 줄이 작업 스레드 하나의 몫"이 된다.
 *
 *  - 연결은 대부분 조용하다. 응답을 받으면 평균 idle 초를 쉬었다가 다음 요청을 보낸다(쉬는 시간은 지수분포).
 *  - perConn (옛 방식): 연결마다 스레드가 하나씩 붙어 있다. 요청이 오면 그 스레드가 바로 처리한다.
 *  - nio: 조용한 연결은 Poller 스레드 하나가 지켜본다. 요청이 온 연결만 작업 스레드를 하나 받고,
 *    응답을 보내면 다시 Poller 에게 돌아간다. 작업 스레드가 다 차 있으면 먼저 온 순서대로 기다린다.
 *
 * 단순하게 만든 부분: 연결은 끊기지 않는다(유지 시간 초과와 요청 수 한도는 흉내 내지 않는다).
 * 처리 시간은 모든 요청이 같다. 요청을 읽고 쓰는 데 드는 시간은 처리 시간에 들어 있다고 본다.
 *
 * 파일 이름에 Sim 을 붙인 까닭: NioConnector.tsx 와 대소문자만 다른 이름(nioConnector.ts)을 쓰면
 * Windows 처럼 대소문자를 가리지 않는 파일 시스템에서 './nioConnector' 가 컴포넌트 파일로 풀릴 수 있다.
 */

export type Mode = 'perConn' | 'nio';
export type Phase = 'idle' | 'ready' | 'busy';

export interface Params {
  mode: Mode;
  /** 맺어 둔 연결 수 */
  connections: number;
  /** 연결 하나가 응답을 받은 뒤 다음 요청을 보내기까지 쉬는 평균 시간(초) */
  idle: number;
  /** 요청 하나를 처리하는 데 걸리는 시간(초) */
  service: number;
}

/** 실제 Tomcat 의 기본값 */
export const REAL = { connections: 8192, threads: 200 } as const;
/** 화면에 그리는 작업 스레드 수 (200 ÷ 25) */
export const WORKERS = 8;
/** 한 줄에 놓는 연결 수 (8192 ÷ 200 ≈ 41) */
export const ROW = 41;
export const MAX_ROWS = 8;
/** 화면에 그리는 최대 연결 수 (8192 ÷ 25 ≈ 328) */
export const MAX_CONNECTIONS = ROW * MAX_ROWS;
/** 시뮬레이션 한 칸의 시간(초) */
export const DT = 0.1;

export const DEFAULTS: Params = { mode: 'nio', connections: MAX_CONNECTIONS, idle: 60, service: 0.5 };

export interface Conn {
  /** 이 연결만의 난수 상태. 연결마다 따로 굴려야 방식을 바꿔도 같은 연결이 같은 때에 요청을 보낸다. */
  rng: number;
  /** idle: 조용함, ready: 요청이 도착했지만 아직 스레드를 못 받음, busy: 처리 중 */
  phase: Phase;
  /** 다음 요청까지 남은 양. 평균 1 인 지수분포 값에서 시작해 한 칸마다 DT ÷ idle 만큼 줄어든다. */
  wait: number;
  /** 지금 요청이 도착한 시각 */
  arrived: number;
  total: number;
  left: number;
  /** NIO 에서 이 요청을 맡은 작업 스레드 번호. 없으면 -1 */
  slot: number;
  /** 이 연결로 주고받은 요청 수 */
  served: number;
}

export interface Sim {
  /** 난수 시드. 같은 시드면 같은 연결이 같은 때에 요청을 보낸다. */
  seed: number;
  time: number;
  conns: Conn[];
  /** 작업 스레드마다 지금 맡은 연결 번호 (쉬는 중이면 -1) */
  workers: number[];
  /** 스레드를 기다리는 연결 번호. 먼저 온 순서. */
  queue: number[];
  done: number;
  /** 최근에 끝난 요청들의 응답 시간(도착부터 완료까지) */
  latencies: number[];
  /** 아래 넷은 검산용 통계. 동시에 처리 중이던 요청 수의 최댓값 */
  peakBusy: number;
  /** 스레드를 기다리던 요청 수의 최댓값 */
  peakWaiting: number;
  /** 평균을 내기 위한 값: 칸마다 처리 중이던 요청 수를 더한 것과 칸 수 */
  busySum: number;
  ticks: number;
}

/**
 * 기본 시드. 25분의 1로 줄인 탓에 요청이 우연히 몰리는 일이 실제보다 도드라진다
 * (기본 설정에서 시드 101개를 돌리면 5분에 평균 3.5번, 합쳐서 0.6초쯤 여덟 칸이 다 찬다).
 * 처음 몇 분 동안은 그런 쏠림이 없는 시드를 골랐다.
 */
export const SEED = 1123;

/** 시드가 있는 난수(mulberry32). 상태를 받아 [0~1 값, 다음 상태]를 돌려준다. */
function nextRandom(state: number): [number, number] {
  const next = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(next ^ (next >>> 15), 1 | next);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next];
}

/** 평균이 1 인 지수분포 값 */
function exponential(u: number): number {
  return -Math.log(1 - u);
}

function newConn(index: number, seed: number): Conn {
  const [u, rng] = nextRandom(Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(seed, 0x85ebca6b));
  return { rng, phase: 'idle', wait: exponential(u), arrived: 0, total: 0, left: 0, slot: -1, served: 0 };
}

export function createSim(params: Params, seed: number = SEED): Sim {
  return {
    seed,
    time: 0,
    conns: Array.from({ length: params.connections }, (_, i) => newConn(i, seed)),
    workers: Array.from({ length: WORKERS }, () => -1),
    queue: [],
    done: 0,
    latencies: [],
    peakBusy: 0,
    peakWaiting: 0,
    busySum: 0,
    ticks: 0,
  };
}

export function busyCount(sim: Sim): number {
  let n = 0;
  for (const c of sim.conns) if (c.phase === 'busy') n++;
  return n;
}

/** 연결 수를 맞춘다. 늘어난 연결은 조용한 상태로 들어오고, 줄어든 연결은 하던 일과 함께 사라진다. */
export function resize(sim: Sim, connections: number): Sim {
  const count = Math.max(0, Math.round(connections));
  if (count === sim.conns.length) return sim;
  const conns = sim.conns.slice(0, count);
  for (let i = sim.conns.length; i < count; i++) conns.push(newConn(i, sim.seed));
  return {
    ...sim,
    conns,
    workers: sim.workers.map((i) => (i >= count ? -1 : i)),
    queue: sim.queue.filter((i) => i < count),
  };
}

/** 시간을 DT 만큼 진행시킨 새 상태를 돌려준다 */
export function step(prev: Sim, params: Params): Sim {
  const base = resize(prev, params.connections);
  const time = prev.time + DT;
  const conns = base.conns.map((c) => ({ ...c }));
  const workers = [...base.workers];
  const queue = [...base.queue];
  const latencies = [...base.latencies];
  let done = base.done;

  for (let i = 0; i < conns.length; i++) {
    const c = conns[i]!;
    if (c.phase === 'busy') {
      // 1. 처리 중인 요청을 진행시킨다. 끝나면 응답을 보내고 연결은 다시 조용해진다.
      c.left -= DT;
      if (c.left <= 1e-9) {
        done++;
        latencies.push(time - c.arrived);
        if (latencies.length > 40) latencies.shift();
        if (c.slot >= 0) workers[c.slot] = -1;
        const [u, rng] = nextRandom(c.rng);
        c.rng = rng;
        c.wait = exponential(u);
        c.phase = 'idle';
        c.slot = -1;
        c.served++;
      }
    } else if (c.phase === 'idle') {
      // 2. 조용한 연결은 쉬는 시간을 채워 간다. 다 채우면 요청이 도착한다.
      c.wait -= DT / params.idle;
      if (c.wait <= 0) {
        c.phase = 'ready';
        c.arrived = time;
        queue.push(i);
      }
    }
  }

  // 3. 요청이 온 연결에 스레드를 붙인다
  const waiting: number[] = [];
  for (const i of queue) {
    const c = conns[i]!;
    let slot = -1;
    if (params.mode === 'nio') {
      slot = workers.indexOf(-1);
      if (slot === -1) {
        waiting.push(i);
        continue;
      }
      workers[slot] = i;
    }
    c.phase = 'busy';
    c.total = params.service;
    c.left = params.service;
    c.slot = slot;
  }

  let busy = 0;
  for (const c of conns) if (c.phase === 'busy') busy++;

  return {
    seed: base.seed,
    time,
    conns,
    workers,
    queue: waiting,
    done,
    latencies,
    peakBusy: Math.max(base.peakBusy, busy),
    peakWaiting: Math.max(base.peakWaiting, waiting.length),
    busySum: base.busySum + busy,
    ticks: base.ticks + 1,
  };
}

/** 여러 칸을 한꺼번에 진행시킨다 (검산용) */
export function run(sim: Sim, params: Params, seconds: number): Sim {
  const steps = Math.round(seconds / DT);
  let s = sim;
  for (let i = 0; i < steps; i++) s = step(s, params);
  return s;
}

export function averageLatency(sim: Sim): number | null {
  if (sim.latencies.length === 0) return null;
  return sim.latencies.reduce((a, b) => a + b, 0) / sim.latencies.length;
}

export function averageBusy(sim: Sim): number | null {
  return sim.ticks === 0 ? null : sim.busySum / sim.ticks;
}

/**
 * 줄을 서지 않는다고 할 때 동시에 처리 중인 요청 수의 평균.
 * 연결 하나는 idle 초를 쉬고 service 초 동안 처리되기를 되풀이하므로, 전체 시간 중 service ÷ (idle + service) 만큼만 스레드가 필요하다.
 */
export function demand(connections: number, { idle, service }: Pick<Params, 'idle' | 'service'>): number {
  return (connections * service) / (idle + service);
}

export interface ThreadCount {
  acceptor: number;
  poller: number;
  /** 요청을 처리하려고 붙잡아 둔 스레드 수 */
  workers: number;
  /** 그중 지금 실제로 요청을 처리하는 스레드 수 */
  working: number;
  total: number;
}

/**
 * 이 연결들을 받는 데 지금 쓰는 스레드 수.
 * 옛 방식은 요청이 있든 없든 연결 수만큼 스레드를 붙잡고 있다.
 * NIO 는 Acceptor 와 Poller 에 더해, 처리 중인 요청 수만큼만(풀 크기까지) 작업 스레드를 쓴다.
 */
export function threadCount(mode: Mode, connections: number, busy: number): ThreadCount {
  if (mode === 'perConn') {
    return { acceptor: 1, poller: 0, workers: connections, working: Math.min(busy, connections), total: connections + 1 };
  }
  const workers = Math.min(busy, WORKERS);
  return { acceptor: 1, poller: 1, workers, working: workers, total: workers + 2 };
}

/** 화면의 연결 수를 실제 크기로 옮긴 값 (328 → 8192) */
export function realConnections(connections: number): number {
  return Math.round((connections * REAL.connections) / MAX_CONNECTIONS);
}

/** 같은 조건을 실제 크기로 옮겼을 때 동시에 처리 중인 요청 수의 평균 */
export function realDemand(params: Params): number {
  return demand(realConnections(params.connections), params);
}
