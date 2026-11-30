/**
 * 요청 스레드 풀과 DB 커넥션 풀, 두 겹의 풀을 흉내 낸 작은 시뮬레이션.
 * 화면과 무관한 순수 계산만 둔다.
 *
 * 실제 기본값(Tomcat 스레드 200, HikariCP 커넥션 10, 커넥션 대기 제한 30초)은
 * 화면에 그리기에 너무 커서 스레드 12개, 커넥션 3개, 대기 제한 3초로 줄였다.
 * 일어나는 일의 모양은 같다:
 *  - 요청이 오면 쉬는 스레드가 하나 맡는다. 쉬는 스레드가 없으면 대기 자리에서 기다린다.
 *  - 스레드는 일하다가 커넥션이 필요해지면 풀에서 빌린다.
 *  - 빈 커넥션이 없으면 스레드는 그 자리에 멈춰 기다린다. 먼저 기다린 스레드가 먼저 받는다.
 *  - 대기 제한을 넘기면 그 요청은 실패하고 스레드는 풀려난다.
 *  - 쿼리가 끝나면 커넥션을 돌려준다. 다만 "트랜잭션 안에서 외부 API 호출"이 켜져 있으면
 *    외부 API의 대답을 기다리는 동안에도 커넥션을 쥐고 있다.
 *
 * 모든 요청은 같은 일을 한다: 요청 처리(PRE_TIME) → 쿼리(hold) → 외부 API 호출(API_TIME).
 * 토글이 바꾸는 것은 외부 API를 기다리는 동안 커넥션을 쥐고 있느냐 하나뿐이다.
 *
 * 시간은 정수 틱으로 센다(1틱 = DT초). 소수 덧셈의 오차가 결과를 흔들지 않게 하기 위해서다.
 */

export interface Params {
  /** 초당 들어오는 요청 수 */
  rate: number;
  /** 커넥션 풀 크기 */
  pool: number;
  /** 쿼리에 걸리는 시간(초). 이 시간 동안은 반드시 커넥션을 쥔다 */
  hold: number;
  /** 외부 API 호출을 트랜잭션 안에서 하는지. 켜면 그 시간만큼 커넥션을 더 쥔다 */
  apiInTx: boolean;
  /** 커넥션 누수: 일부 요청이 커넥션을 돌려주지 않는다 */
  leak: boolean;
}

export const DEFAULTS: Params = { rate: 4, pool: 3, hold: 0.3, apiInTx: false, leak: false };

/** 요청 스레드 수 (실제 Tomcat 기본값 200을 줄인 값) */
export const THREADS = 12;
/** 스레드를 기다리는 대기 자리 수 */
export const QUEUE_SIZE = 12;
/** 커넥션을 기다리는 시간 제한(초). 실제 HikariCP 기본값 30초를 줄인 값 */
export const TIMEOUT = 3;
/** 커넥션이 필요해지기 전에 스레드가 하는 일의 시간(초) */
export const PRE_TIME = 0.2;
/** 외부 API가 대답하는 데 걸리는 시간(초) */
export const API_TIME = 1;
/** 누수를 켰을 때 몇 건 중 한 건이 커넥션을 돌려주지 않는지 */
export const LEAK_EVERY = 15;
/** 시뮬레이션 한 틱의 시간(초) */
export const DT = 0.1;

const TICKS_PER_SECOND = Math.round(1 / DT);
const toTicks = (seconds: number) => Math.max(1, Math.round(seconds / DT));
const TIMEOUT_TICKS = toTicks(TIMEOUT);
const PRE_TICKS = toTicks(PRE_TIME);
const API_TICKS = toTicks(API_TIME);

/**
 * 스레드가 지금 하는 일.
 *  - pre:  커넥션 없이 요청을 처리하는 중
 *  - wait: 커넥션을 기다리며 멈춰 있음
 *  - db:   커넥션을 쥐고 쿼리를 실행하는 중
 *  - api:  외부 API의 대답을 기다리는 중 (conn 이 null 이 아니면 커넥션을 쥔 채로)
 */
export type Phase = 'pre' | 'wait' | 'db' | 'api';

export interface Job {
  id: number;
  /** 도착한 틱 */
  arrived: number;
  phase: Phase;
  /** 지금 단계의 전체 길이(틱). wait 단계에서는 대기 제한 */
  total: number;
  /** 지금 단계에서 남은 틱. wait 단계에서는 시간 초과까지 남은 틱 */
  left: number;
  /** 커넥션을 기다리기 시작한 틱 */
  waitFrom: number;
  /** 쥐고 있는 커넥션 번호 (없으면 null) */
  conn: number | null;
  /** 커넥션을 돌려주지 않는 요청인지 */
  leaky: boolean;
}

export interface Conn {
  /** 이 커넥션을 쥔 스레드 번호 (비어 있으면 null) */
  holder: number | null;
  /** 반납되지 않고 새어 버린 커넥션. 다시는 빌려줄 수 없다 */
  leaked: boolean;
}

export interface Sim {
  /** 지금까지 흐른 틱 */
  tick: number;
  nextId: number;
  /** 다음 요청이 도착하기까지 쌓이는 값. TICKS_PER_SECOND 가 되면 한 건이 도착한다 */
  credit: number;
  /** 스레드를 기다리는 요청 */
  queue: Job[];
  /** 스레드마다 지금 맡은 요청 (쉬는 중이면 null) */
  threads: (Job | null)[];
  conns: Conn[];
  /** 정상적으로 끝난 요청 수 */
  done: number;
  /** 커넥션을 기다리다 시간 초과로 실패한 요청 수 */
  timeouts: number;
  /** 대기 자리가 없어 돌려보낸 요청 수 */
  rejected: number;
  /** 최근에 정상적으로 끝난 요청들의 응답 시간(초) */
  latencies: number[];
  /** 마지막으로 시간 초과가 난 틱 */
  timeoutAt: number;
  /** 스레드별로 마지막 시간 초과가 난 틱 */
  threadTimeoutAt: number[];
  /** 마지막으로 요청을 돌려보낸 틱 */
  rejectedAt: number;
}

export function createSim(pool: number): Sim {
  return {
    tick: 0,
    nextId: 0,
    credit: 0,
    queue: [],
    threads: Array.from({ length: THREADS }, () => null),
    conns: Array.from({ length: pool }, () => ({ holder: null, leaked: false })),
    done: 0,
    timeouts: 0,
    rejected: 0,
    latencies: [],
    timeoutAt: -Infinity,
    threadTimeoutAt: Array.from({ length: THREADS }, () => -Infinity),
    rejectedAt: -Infinity,
  };
}

/** 틱을 초로 */
export function seconds(ticks: number): number {
  return ticks / TICKS_PER_SECOND;
}

/** 요청 하나가 커넥션을 쥐고 있는 시간(초) */
export function holdTime({ hold, apiInTx }: Params): number {
  return hold + (apiInTx ? API_TIME : 0);
}

/** 평균적으로 동시에 필요한 커넥션 수 = 초당 요청 수 × 쥐고 있는 시간 */
export function demand(params: Params): number {
  return params.rate * holdTime(params);
}

/** 이 풀이 초당 감당할 수 있는 요청 수 = 풀 크기 ÷ 쥐고 있는 시간 */
export function poolThroughput(params: Params): number {
  return params.pool / holdTime(params);
}

/** 기다림이 없을 때 요청 하나가 스레드를 차지하는 시간(초). 응답 시간과 같다 */
export function threadTime({ hold }: Params): number {
  return PRE_TIME + hold + API_TIME;
}

/** 평균적으로 동시에 필요한 스레드 수 */
export function threadDemand(params: Params): number {
  return params.rate * threadTime(params);
}

export function averageLatency(sim: Sim): number | null {
  if (sim.latencies.length === 0) return null;
  return sim.latencies.reduce((a, b) => a + b, 0) / sim.latencies.length;
}

/** 요청을 맡아 일하는(기다리는 것 포함) 스레드 수 */
export function busyThreads(sim: Sim): number {
  return sim.threads.filter(Boolean).length;
}

/** 커넥션을 기다리며 멈춰 있는 스레드 수 */
export function waitingThreads(sim: Sim): number {
  return sim.threads.filter((job) => job?.phase === 'wait').length;
}

/** 빌려 나간 커넥션 수 (새어 버린 것 포함) */
export function connsInUse(sim: Sim): number {
  return sim.conns.filter((conn) => conn.holder !== null || conn.leaked).length;
}

/** 새어 버린 커넥션 수 */
export function leakedConns(sim: Sim): number {
  return sim.conns.filter((conn) => conn.leaked).length;
}

/**
 * 풀 크기 설정에 맞춘 커넥션 목록을 돌려준다.
 * 늘릴 때는 빈 커넥션을 더하고, 줄일 때는 뒤쪽의 빈 커넥션만 없앤다.
 * 빌려 나간 커넥션은 돌아올 때까지 남겨 둔다(pool 번째 이후는 새로 빌려주지 않는다).
 */
export function fitPool(conns: Conn[], pool: number): Conn[] {
  const next = conns.map((conn) => ({ ...conn }));
  while (next.length < pool) next.push({ holder: null, leaked: false });
  while (next.length > pool) {
    const last = next.at(-1)!;
    if (last.holder !== null || last.leaked) break;
    next.pop();
  }
  return next;
}

/** 시간을 한 틱(DT초) 진행시킨 새 상태를 돌려준다 */
export function step(prev: Sim, params: Params): Sim {
  const tick = prev.tick + 1;
  const sim: Sim = {
    ...prev,
    tick,
    queue: [...prev.queue],
    threads: prev.threads.map((job) => (job ? { ...job } : null)),
    conns: fitPool(prev.conns, params.pool),
    latencies: [...prev.latencies],
    threadTimeoutAt: [...prev.threadTimeoutAt],
  };

  const release = (job: Job) => {
    if (job.conn === null) return;
    const conn = sim.conns[job.conn]!;
    conn.holder = null;
    // 돌려주지 않는 요청: 스레드는 떠나지만 커넥션은 빌려 나간 채로 남는다
    if (job.leaky) conn.leaked = true;
    job.conn = null;
  };

  // 1. 일하는 스레드를 진행시킨다
  sim.threads.forEach((job, i) => {
    if (!job || job.phase === 'wait') return;
    job.left -= 1;
    if (job.left > 0) return;

    if (job.phase === 'pre') {
      // 커넥션이 필요해졌다
      job.phase = 'wait';
      job.waitFrom = tick;
      job.total = TIMEOUT_TICKS;
      job.left = TIMEOUT_TICKS;
    } else if (job.phase === 'db') {
      // 쿼리가 끝났다. 트랜잭션 밖에서 호출한다면 여기서 커넥션을 돌려준다
      if (!params.apiInTx) release(job);
      job.phase = 'api';
      job.total = API_TICKS;
      job.left = API_TICKS;
    } else {
      // 외부 API 까지 끝났다. 요청 완료
      release(job);
      sim.done++;
      sim.latencies.push(seconds(tick - job.arrived));
      if (sim.latencies.length > 30) sim.latencies.shift();
      sim.threads[i] = null;
    }
  });

  // 2. 새 요청이 도착한다
  sim.credit += params.rate;
  while (sim.credit >= TICKS_PER_SECOND) {
    sim.credit -= TICKS_PER_SECOND;
    const id = sim.nextId++;
    const job: Job = {
      id,
      arrived: tick,
      phase: 'pre',
      total: PRE_TICKS,
      left: PRE_TICKS,
      waitFrom: 0,
      conn: null,
      leaky: params.leak && id % LEAK_EVERY === LEAK_EVERY - 1,
    };
    if (sim.queue.length < QUEUE_SIZE) {
      sim.queue.push(job);
    } else {
      sim.rejected++;
      sim.rejectedAt = tick;
    }
  }

  // 3. 빈 커넥션을 가장 오래 기다린 스레드부터 나눠 준다
  const waiters: { job: Job; index: number }[] = [];
  sim.threads.forEach((job, index) => {
    if (job?.phase === 'wait') waiters.push({ job, index });
  });
  waiters.sort((a, b) => a.job.waitFrom - b.job.waitFrom || a.index - b.index);

  const holdTicks = toTicks(params.hold);
  for (let c = 0; c < Math.min(sim.conns.length, params.pool) && waiters.length > 0; c++) {
    const conn = sim.conns[c]!;
    if (conn.holder !== null || conn.leaked) continue;
    const { job, index } = waiters.shift()!;
    conn.holder = index;
    job.phase = 'db';
    job.conn = c;
    job.total = holdTicks;
    job.left = holdTicks;
  }

  // 4. 끝내 받지 못한 스레드: 대기 제한을 넘겼으면 그 요청은 실패한다
  for (const { job, index } of waiters) {
    job.left = TIMEOUT_TICKS - (tick - job.waitFrom);
    if (job.left > 0) continue;
    sim.timeouts++;
    sim.timeoutAt = tick;
    sim.threadTimeoutAt[index] = tick;
    sim.threads[index] = null;
  }

  // 5. 쉬는 스레드가 대기 중인 요청을 먼저 온 순서대로 가져간다
  for (let i = 0; i < sim.threads.length; i++) {
    if (sim.threads[i] === null && sim.queue.length > 0) sim.threads[i] = sim.queue.shift()!;
  }

  return sim;
}
