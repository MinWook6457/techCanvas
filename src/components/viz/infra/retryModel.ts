/**
 * 클라이언트 여럿이 서버 하나를 부를 때 재시도 전략에 따라 서버가 받는 요청량과 회복 시각이 어떻게 달라지는지 흉내 낸다.
 * 화면과 무관한 순수 함수만 둔다.
 *
 * 단순화:
 *  - 시간을 DT 단위로 나눠 그 칸 안의 요청을 한꺼번에 처리한다.
 *  - 서버는 대기열(FIFO)에 쌓고 초당 capacity 건을 처리한다. 대기열이 차면 바로 거절(503)한다.
 *  - 클라이언트는 timeout 안에 응답이 없으면 실패로 보고 떠나지만 서버는 그 요청을 끝까지 처리한다(헛일).
 *  - 서킷 브레이커는 클라이언트 전체가 하나를 같이 쓴다고 본다. 실제로는 클라이언트마다 따로 둔다.
 */

export type Strategy = 'none' | 'immediate' | 'backoff' | 'breaker';
export type BreakerState = 'closed' | 'open' | 'half';

export interface Params {
  duration: number;
  dt: number;
  /** 원래 요청(재시도 아님)이 초당 몇 건 오는가 */
  rate: number;
  capacity: number;
  outageFrom: number;
  outageTo: number;
  outageCapacity: number;
  timeout: number;
  queueMax: number;
  /** 거절(503)도 서버 일을 조금 쓴다. 처리 한 건을 1로 본 값 */
  rejectCost: number;
  maxRetries: number;
  backoffBase: number;
  backoffCap: number;
  /** 사용자 요청 하나를 위해 기다려 줄 수 있는 전체 시간. 재시도도 이 안에서 끝나야 한다 */
  deadline: number;
  /** 서킷 브레이커: 최근 window 초 안의 결과로 실패율을 잰다 */
  cbWindow: number;
  cbMinCalls: number;
  cbThreshold: number;
  cbWait: number;
  cbHalfOpenCalls: number;
  seed: number;
}

export const PARAMS: Params = {
  duration: 30,
  dt: 0.1,
  rate: 100,
  capacity: 200,
  outageFrom: 8,
  outageTo: 13,
  outageCapacity: 20,
  timeout: 1,
  queueMax: 200,
  rejectCost: 0.5,
  maxRetries: 3,
  backoffBase: 1,
  backoffCap: 8,
  deadline: 3,
  cbWindow: 2,
  cbMinCalls: 20,
  cbThreshold: 0.5,
  cbWait: 3,
  cbHalfOpenCalls: 10,
  seed: 20261201,
};

export const FRAMES = Math.round(PARAMS.duration / PARAMS.dt) + 1;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Attempt {
  origin: number; // 원래 요청 번호
  born: number; // 원래 요청을 보낸 칸 번호
  n: number; // 0이면 원래 요청, 1부터 재시도
  sent: number; // 보낸 칸 번호
  probe: boolean; // 반열림 상태에서 시험으로 보낸 호출
  timedOut: boolean;
}

export interface Tick {
  t: number;
  capacity: number;
  /** 서버에 도착한 요청(거절된 것 포함) */
  arrivedOrig: number;
  arrivedRetry: number;
  /** 제때 성공한 응답 */
  ok: number;
  /** 클라이언트가 이미 떠난 요청을 처리한 수 */
  wasted: number;
  /** 실패: 타임아웃, 503, 브레이커 차단 */
  timeouts: number;
  rejected: number;
  blocked: number;
  queue: number;
  breaker: BreakerState;
}

export interface Result {
  ticks: Tick[];
  originals: number;
  /** 원래 요청 중 (재시도를 거쳐서라도) 결국 성공한 수 */
  succeeded: number;
  arrivedTotal: number;
  wastedTotal: number;
  /** 장애가 끝난 뒤 실패가 원래 요청량의 5% 아래로 내려가 그대로 유지되기 시작한 시각. 끝까지 안 되면 null */
  recoveredAt: number | null;
  /** 브레이커 상태가 바뀐 시각 */
  transitions: { t: number; to: BreakerState }[];
}

export function capacityAt(t: number, p: Params = PARAMS): number {
  return t >= p.outageFrom && t < p.outageTo ? p.outageCapacity : p.capacity;
}

export function simulate(strategy: Strategy, p: Params = PARAMS): Result {
  const rnd = mulberry32(p.seed);
  const steps = Math.round(p.duration / p.dt) + 1;
  const perTick = p.rate * p.dt;
  const timeoutTicks = Math.round(p.timeout / p.dt);
  const deadlineTicks = Math.round(p.deadline / p.dt);
  const retries = new Map<number, Attempt[]>();
  const queue: Attempt[] = [];
  let head = 0;
  let tp = 0; // 대기열에서 아직 타임아웃 검사를 안 한 첫 칸
  let budget = 0;
  let originals = 0;
  const succeededSet = new Set<number>();
  const ticks: Tick[] = [];
  const transitions: Result['transitions'] = [];

  // 서킷 브레이커
  let state = 'closed' as BreakerState; // 클로저 안에서 바뀌므로 좁혀지지 않게
  let openUntil = 0;
  let halfIssued = 0;
  let halfOk = 0;
  let halfFail = 0;
  const window: { k: number; fail: boolean }[] = [];
  const winTicks = Math.round(p.cbWindow / p.dt);
  const useBreaker = strategy === 'breaker';

  const setState = (k: number, to: BreakerState) => {
    if (state === to) return;
    state = to;
    transitions.push({ t: Math.round(k * p.dt * 10) / 10, to });
    window.length = 0;
    if (to === 'open') openUntil = k + Math.round(p.cbWait / p.dt);
    if (to === 'half') {
      halfIssued = 0;
      halfOk = 0;
      halfFail = 0;
    }
  };

  const record = (k: number, a: Attempt, fail: boolean) => {
    if (!useBreaker) return;
    if (state === 'half') {
      if (!a.probe) return;
      if (fail) halfFail++;
      else halfOk++;
      if (halfOk + halfFail >= p.cbHalfOpenCalls) {
        setState(k, halfFail / (halfOk + halfFail) >= p.cbThreshold ? 'open' : 'closed');
      }
      return;
    }
    if (state !== 'closed') return;
    window.push({ k, fail });
    while (window.length && window[0]!.k <= k - winTicks) window.shift();
    if (window.length >= p.cbMinCalls) {
      const fails = window.filter((w) => w.fail).length;
      if (fails / window.length >= p.cbThreshold) setState(k, 'open');
    }
  };

  const retryLater = (k: number, a: Attempt) => {
    if (strategy === 'none' || a.n >= p.maxRetries) return;
    let delay = 0;
    if (strategy === 'backoff' || strategy === 'breaker') {
      const ceiling = Math.min(p.backoffCap, p.backoffBase * 2 ** a.n);
      delay = rnd() * ceiling;
    }
    const at = Math.max(k + 1, k + Math.round(delay / p.dt));
    // 사용자 요청 전체 마감 안에 끝날 수 없는 재시도는 보내지 않는다
    if (at + timeoutTicks > a.born + deadlineTicks) return;
    const list = retries.get(at) ?? [];
    list.push({ origin: a.origin, born: a.born, n: a.n + 1, sent: at, probe: false, timedOut: false });
    retries.set(at, list);
  };

  for (let k = 0; k < steps; k++) {
    const t = Math.round(k * p.dt * 10) / 10;
    const cap = capacityAt(t, p);
    const tick: Tick = {
      t,
      capacity: cap,
      arrivedOrig: 0,
      arrivedRetry: 0,
      ok: 0,
      wasted: 0,
      timeouts: 0,
      rejected: 0,
      blocked: 0,
      queue: 0,
      breaker: state,
    };

    if (useBreaker && state === 'open' && k >= openUntil) setState(k, 'half');

    // 1) 이번 칸에 보낼 요청: 원래 요청 + 재시도
    let rejectWork = 0;
    const sends: Attempt[] = [];
    for (let i = 0; i < perTick; i++) sends.push({ origin: originals++, born: k, n: 0, sent: k, probe: false, timedOut: false });
    sends.push(...(retries.get(k) ?? []));
    retries.delete(k);

    for (const a of sends) {
      if (useBreaker) {
        if (state === 'open' || (state === 'half' && halfIssued >= p.cbHalfOpenCalls)) {
          tick.blocked++;
          continue; // 바로 실패를 돌려준다. 재시도하지 않는다.
        }
        if (state === 'half') {
          a.probe = true;
          halfIssued++;
        }
      }
      if (a.n === 0) tick.arrivedOrig++;
      else tick.arrivedRetry++;
      if (queue.length - head >= p.queueMax) {
        tick.rejected++;
        rejectWork += p.rejectCost;
        record(k, a, true);
        retryLater(k, a);
        continue;
      }
      queue.push(a);
    }

    // 2) 서버 처리. 거절에 쓴 일만큼 덜 처리한다.
    budget = Math.max(-cap * p.dt, budget + cap * p.dt - rejectWork);
    while (budget >= 1 && head < queue.length) {
      const a = queue[head++]!;
      budget -= 1;
      if (a.timedOut) {
        tick.wasted++;
        continue;
      }
      tick.ok++;
      succeededSet.add(a.origin);
      record(k, a, false);
    }
    if (head >= queue.length) budget = Math.min(budget, 1);
    tp = Math.max(tp, head);

    // 3) 타임아웃: 이 칸이 끝나는 시각까지 응답을 못 받은 것은 클라이언트가 포기한다 (대기열 앞쪽부터)
    while (tp < queue.length && queue[tp]!.sent + timeoutTicks <= k + 1) {
      const a = queue[tp++]!;
      a.timedOut = true;
      tick.timeouts++;
      record(k, a, true);
      retryLater(k, a);
    }

    if (head > 4096) {
      queue.splice(0, head);
      tp -= head;
      head = 0;
    }
    tick.queue = queue.length - head;
    tick.breaker = state;
    ticks.push(tick);
  }

  // 회복 시각
  const winN = Math.round(1 / p.dt);
  const failAt = ticks.map((x) => x.timeouts + x.rejected + x.blocked);
  const limit = p.rate * 0.05;
  let recoveredAt: number | null = null;
  const start = Math.round(p.outageTo / p.dt);
  for (let k = steps - 1; k >= start; k--) {
    let sum = 0;
    for (let j = k; j > k - winN && j >= 0; j--) sum += failAt[j]!;
    if (sum > limit) {
      recoveredAt = k === steps - 1 ? null : Math.round((k + 1) * p.dt * 10) / 10;
      break;
    }
    if (k === start) recoveredAt = p.outageTo;
  }

  return {
    ticks,
    originals,
    succeeded: succeededSet.size,
    arrivedTotal: ticks.reduce((s, x) => s + x.arrivedOrig + x.arrivedRetry, 0),
    wastedTotal: ticks.reduce((s, x) => s + x.wasted, 0),
    recoveredAt,
    transitions,
  };
}
