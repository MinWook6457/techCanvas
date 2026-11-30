/**
 * 서버리스 함수의 콜드 스타트 시뮬레이션.
 * 한 걸음이 "요청 한 묶음이 도착하는 순간"이고, 그 사이의 시간은 건너뛴다.
 * 난수는 씨앗이 고정돼 있어 매번 같은 결과가 나온다. 숫자는 모두 예시다.
 */

/** 요청 하나를 처리하는 시간(초) */
export const EXEC = 0.2;
/** 쓰이지 않는 인스턴스를 치우기까지의 시간(초) */
export const KEEP_ALIVE = 300;
/** 요청 간격 슬라이더의 눈금(초) */
export const INTERVALS = [1, 10, 60, 180, 300, 420, 600, 1800];
export const MAX_SHOWN = 8;
export const HISTORY = 36;

export interface Params {
  /** INTERVALS 의 몇 번째 값인지 */
  intervalIndex: number;
  /** 콜드 스타트에 걸리는 시간(초) */
  coldTime: number;
  /** 다섯 번에 한 번은 요청이 세 건씩 한꺼번에 온다 */
  bursts: boolean;
  /** 늘 켜 두는 인스턴스 수 */
  provisioned: number;
}

export const DEFAULTS: Params = { intervalIndex: 2, coldTime: 1.5, bursts: false, provisioned: 0 };

export interface Instance {
  id: number;
  /** 마지막으로 요청을 처리한 시각(초) */
  lastUsed: number;
  /** 늘 켜 두는 인스턴스인지 */
  pinned: boolean;
  /** 방금 도착한 묶음을 처리했는지, 그때 새로 켜졌는지 */
  justUsed: boolean;
  justBorn: boolean;
}

export interface Sim {
  time: number;
  seed: number;
  nextId: number;
  instances: Instance[];
  /** 최근 요청들이 콜드였는지 (오래된 것부터) */
  history: boolean[];
  requests: number;
  cold: number;
  /** 응답 시간의 합과 최댓값(초) */
  latencySum: number;
  latencyMax: number;
  /** 늘 켜 둔 인스턴스가 켜져 있던 시간의 합(초) */
  pinnedSeconds: number;
}

export const createSim = (): Sim => ({
  time: 0,
  seed: 7,
  nextId: 1,
  instances: [],
  history: [],
  requests: 0,
  cold: 0,
  latencySum: 0,
  latencyMax: 0,
  pinnedSeconds: 0,
});

export function step(sim: Sim, params: Params): Sim {
  let seed = sim.seed;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // 간격은 평균의 0.4배에서 1.6배 사이로 흔들린다
  const gap = INTERVALS[params.intervalIndex]! * (0.4 + 1.2 * rand());
  const burst = params.bursts && rand() < 0.2 ? 3 : 1;
  const time = sim.time + gap;

  let nextId = sim.nextId;
  // 늘 켜 두는 수를 맞추고, 나머지 중 오래 쉰 것은 치운다
  let instances = sim.instances
    .map((x, i) => ({ ...x, pinned: i < params.provisioned, justUsed: false, justBorn: false }))
    .filter((x) => x.pinned || time - x.lastUsed <= KEEP_ALIVE);
  while (instances.length < params.provisioned) {
    instances.push({ id: nextId++, lastUsed: time, pinned: true, justUsed: false, justBorn: false });
  }

  // 가장 최근에 쓴 인스턴스부터 다시 쓴다. 모자라면 새로 켠다(콜드 스타트).
  const order = instances.map((_, i) => i).sort((a, b) => instances[b]!.lastUsed - instances[a]!.lastUsed);
  const history = [...sim.history];
  let cold = 0;
  for (let k = 0; k < burst; k++) {
    const idx = order[k];
    if (idx !== undefined) {
      instances[idx] = { ...instances[idx]!, lastUsed: time, justUsed: true };
      history.push(false);
    } else {
      instances.push({ id: nextId++, lastUsed: time, pinned: false, justUsed: true, justBorn: true });
      history.push(true);
      cold++;
    }
  }

  return {
    time,
    seed,
    nextId,
    instances,
    history: history.slice(-HISTORY),
    requests: sim.requests + burst,
    cold: sim.cold + cold,
    latencySum: sim.latencySum + burst * EXEC + cold * params.coldTime,
    latencyMax: Math.max(sim.latencyMax, cold > 0 ? EXEC + params.coldTime : EXEC),
    pinnedSeconds: sim.pinnedSeconds + params.provisioned * gap,
  };
}

/** 요금이 붙는 시간(초): 요청을 처리한 시간 + 늘 켜 둔 인스턴스가 켜져 있던 시간 */
export const billedSeconds = (sim: Sim) => sim.requests * EXEC + sim.pinnedSeconds;
