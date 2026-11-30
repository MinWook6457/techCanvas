/**
 * Tomcat 스레드 풀을 흉내 낸 작은 시뮬레이션. 화면과 무관한 순수 계산만 둔다.
 *
 * 실제 기본값(스레드 200, 연결 8192, 운영체제 대기열 100)은 화면에 그리기에 너무 커서
 * 스레드 2~12개, 대기 자리 12개로 줄였다. 일어나는 일의 모양은 같다:
 *  - 요청이 오면 쉬는 스레드가 하나 맡는다.
 *  - 쉬는 스레드가 없으면 대기 자리에서 기다린다. (Tomcat 이 연결은 받아 두었지만 아직 처리하지 못한 상태)
 *  - 대기 자리마저 없으면 돌려보낸다. (운영체제가 연결을 거부하거나 시간 초과)
 */

export interface Params {
  /** 초당 들어오는 요청 수 */
  rate: number;
  /** 요청 하나를 처리하는 데 걸리는 시간(초) */
  service: number;
  /** 작업 스레드 수 */
  threads: number;
  /** 느린 요청을 섞을지 */
  slowMix: boolean;
}

export const DEFAULTS: Params = { rate: 4, service: 1, threads: 6, slowMix: false };

/** 대기 자리 수 */
export const QUEUE_SIZE = 12;
/** 시뮬레이션 한 칸의 시간(초) */
export const DT = 0.1;
/** 느린 요청 섞기: 몇 개 중 하나가, 몇 배 오래 걸리는지 */
export const SLOW_EVERY = 5;
export const SLOW_FACTOR = 8;

export interface Job {
  id: number;
  arrived: number;
  total: number;
  left: number;
  slow: boolean;
}

export interface Sim {
  time: number;
  nextId: number;
  /** 다음 요청이 도착하기까지 쌓이는 값. 1 이 되면 한 건이 도착한다. */
  credit: number;
  queue: Job[];
  /** 스레드마다 지금 맡은 요청 (쉬는 중이면 null) */
  workers: (Job | null)[];
  done: number;
  rejected: number;
  /** 최근에 끝난 요청들의 응답 시간(도착부터 완료까지) */
  latencies: number[];
  /** 마지막으로 요청을 돌려보낸 시각 */
  rejectedAt: number;
}

export function createSim(threads: number): Sim {
  return {
    time: 0,
    nextId: 0,
    credit: 0,
    queue: [],
    workers: Array.from({ length: threads }, () => null),
    done: 0,
    rejected: 0,
    latencies: [],
    rejectedAt: -Infinity,
  };
}

/** 요청 하나의 평균 처리 시간 */
export function averageService({ service, slowMix }: Params): number {
  return slowMix ? (service * (SLOW_EVERY - 1 + SLOW_FACTOR)) / SLOW_EVERY : service;
}

/** 이 설정으로 초당 처리할 수 있는 최대 요청 수 */
export function capacity(params: Params): number {
  return params.threads / averageService(params);
}

export function averageLatency(sim: Sim): number | null {
  if (sim.latencies.length === 0) return null;
  return sim.latencies.reduce((a, b) => a + b, 0) / sim.latencies.length;
}

/** 시간을 DT 만큼 진행시킨 새 상태를 돌려준다 */
export function step(prev: Sim, params: Params): Sim {
  const sim: Sim = { ...prev, queue: [...prev.queue], workers: [...prev.workers], latencies: [...prev.latencies] };
  const time = prev.time + DT;

  // 스레드 수 설정이 바뀌었으면 맞춘다. 일하던 스레드는 하던 일을 마칠 때까지 남겨 둔다.
  while (sim.workers.length < params.threads) sim.workers.push(null);
  while (sim.workers.length > params.threads && sim.workers.at(-1) === null) sim.workers.pop();

  // 1. 일하는 스레드를 진행시키고, 끝난 요청을 내보낸다
  sim.workers = sim.workers.map((job) => {
    if (!job) return null;
    const left = job.left - DT;
    if (left > 1e-9) return { ...job, left };
    sim.done++;
    sim.latencies.push(time - job.arrived);
    if (sim.latencies.length > 30) sim.latencies.shift();
    return null;
  });

  // 2. 새 요청이 도착한다
  sim.credit += params.rate * DT;
  while (sim.credit >= 1) {
    sim.credit -= 1;
    const slow = params.slowMix && sim.nextId % SLOW_EVERY === SLOW_EVERY - 1;
    const total = params.service * (slow ? SLOW_FACTOR : 1);
    const job: Job = { id: sim.nextId++, arrived: time, total, left: total, slow };
    if (sim.queue.length < QUEUE_SIZE) {
      sim.queue.push(job);
    } else {
      sim.rejected++;
      sim.rejectedAt = time;
    }
  }

  // 3. 쉬는 스레드가 대기 중인 요청을 먼저 온 순서대로 가져간다
  for (let i = 0; i < Math.min(sim.workers.length, params.threads); i++) {
    if (sim.workers[i] === null && sim.queue.length > 0) sim.workers[i] = sim.queue.shift()!;
  }

  sim.time = time;
  return sim;
}
