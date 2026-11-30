/**
 * 목표 추적 방식 오토스케일러를 흉내 낸 작은 시뮬레이션. 화면과 무관한 순수 계산만 둔다.
 *
 * 실제 서비스의 숫자를 옮긴 것이 아니라 모양만 남긴 것이다:
 *  - 서버 한 대는 CPU 100% 에서 초당 100건을 처리한다. CPU 는 들어오는 양에 비례한다.
 *  - 감당하는 양을 넘은 요청은 실패하고, CPU 가 85% 를 넘으면 처리되는 요청도 느려진다.
 *  - 지표는 1분에 한 번, 그 1분의 평균으로 모인다. 오토스케일러는 그때만 판단한다.
 *  - 늘릴 때는 바로 주문한다. 다만 새 서버는 켜지는 시간이 지나야 요청을 받는다.
 *  - 줄일 때는 최근 5분 동안 계산한 "필요한 대수" 가운데 가장 큰 값까지만 줄인다.
 *    (낮은 상태가 5분 내내 이어져야 줄어든다)
 */

export interface Params {
  /** 초당 들어오는 요청 수 (급증 버튼을 누르기 전의 값) */
  load: number;
  /** 목표 CPU 사용률(%) */
  target: number;
  /** 새 서버가 켜져서 요청을 받기까지 걸리는 시간(초) */
  boot: number;
  /** 최소 대수 */
  min: number;
  /** 최대 대수 */
  max: number;
}

export const DEFAULTS: Params = { load: 100, target: 60, boot: 120, min: 2, max: 10 };

/** 서버 한 대가 CPU 100% 에서 처리하는 초당 요청 수 */
export const PER_SERVER = 100;
/** 시뮬레이션 한 칸의 시간(초) */
export const DT = 5;
/** 지표가 모이는 주기(초) */
export const METRIC_PERIOD = 60;
/** 줄이기 전에 지켜보는 시간(초) */
export const SCALE_IN_WINDOW = 300;
/** 반납할 서버가 처리 중인 요청을 마치는 시간(초) */
export const DRAIN_TIME = 30;
/** CPU 가 이 값을 넘으면 응답이 느려진다고 본다(%) */
export const SLOW_AT = 85;
/** 급증 버튼: 몇 배로, 몇 초 동안 */
export const SPIKE_FACTOR = 4;
export const SPIKE_DURATION = 180;
/** 시간 그래프에 남기는 길이(초) */
export const HISTORY_SPAN = 900;

const WINDOW_SIZE = SCALE_IN_WINDOW / METRIC_PERIOD;
const EPS = 1e-9;

export type ServerState = 'running' | 'booting' | 'draining';

export interface Server {
  id: number;
  state: ServerState;
  /** 부팅 또는 반납이 끝나기까지 남은 시간(초) */
  left: number;
  total: number;
}

export interface Point {
  t: number;
  /** 그 순간 들어온 양(초당) */
  load: number;
  /** 그 순간 처리할 수 있던 양(초당) */
  cap: number;
}

/** 오토스케일러가 마지막으로 내린 판단 */
export interface Decision {
  at: number;
  /** out: 늘림, in: 줄임, wait: 줄여도 되지만 지켜보는 중, hold: 그대로 */
  kind: 'out' | 'in' | 'wait' | 'hold';
  /** 계산에 쓴 값들 */
  running: number;
  cpu: number;
  target: number;
  /** 공식이 내놓은 값 (최소·최대를 적용하기 전) */
  raw: number;
  /** 최소·최대를 적용한 값 */
  desired: number;
  /** 늘리거나 줄인 대수 */
  delta: number;
  /** 낮은 상태가 이어진 횟수(분) */
  lowStreak: number;
}

export interface Sim {
  time: number;
  nextId: number;
  servers: Server[];
  /** 급증이 끝나는 시각 */
  spikeUntil: number;
  /** 지금 수집 중인 1분의 "대수 × CPU" 합계와 표본 수 */
  workSum: number;
  workCount: number;
  /** 모니터링에 마지막으로 올라온 평균 CPU (아직 없으면 null) */
  metricCpu: number | null;
  /** 최근 판단들에서 나온 "필요한 대수" (줄일 때 참고) */
  recent: number[];
  decision: Decision | null;
  /** 지금 이 순간의 값 */
  load: number;
  cap: number;
  cpu: number;
  /** 누적: 정상 처리, 느리게 처리, 실패한 요청 수 */
  ok: number;
  slow: number;
  failed: number;
  /** 누적: 서버를 빌린 시간(대 × 초). 켜지는 중이거나 반납 중인 서버도 요금이 나간다. */
  serverSeconds: number;
  history: Point[];
}

export function count(servers: Server[], state: ServerState): number {
  return servers.filter((s) => s.state === state).length;
}

/** 이 부하를 목표 CPU 로 받으려면 결국 몇 대가 필요한가 (공식을 되풀이해 도달하는 값) */
export function neededFor(load: number, target: number): number {
  return Math.max(1, Math.ceil(load / ((PER_SERVER * target) / 100) - EPS));
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function cpuOf(load: number, running: number): number {
  if (running === 0) return 100;
  return Math.min(100, (load / (running * PER_SERVER)) * 100);
}

export function createSim(params: Params): Sim {
  const servers: Server[] = Array.from({ length: params.min }, (_, id) => ({ id, state: 'running', left: 0, total: 0 }));
  const cap = params.min * PER_SERVER;
  return {
    time: 0,
    nextId: params.min,
    servers,
    spikeUntil: -Infinity,
    workSum: 0,
    workCount: 0,
    metricCpu: null,
    recent: [],
    decision: null,
    load: params.load,
    cap,
    cpu: cpuOf(params.load, params.min),
    ok: 0,
    slow: 0,
    failed: 0,
    serverSeconds: 0,
    history: [{ t: 0, load: params.load, cap }],
  };
}

/** 급증 버튼: 지금부터 SPIKE_DURATION 초 동안 들어오는 양이 SPIKE_FACTOR 배가 된다 */
export function spike(sim: Sim): Sim {
  return { ...sim, spikeUntil: sim.time + SPIKE_DURATION };
}

export function isSpiking(sim: Sim): boolean {
  return sim.time < sim.spikeUntil - EPS;
}

/** 시간을 DT 만큼 진행시킨 새 상태를 돌려준다 */
export function step(prev: Sim, params: Params): Sim {
  const time = prev.time + DT;
  let nextId = prev.nextId;
  let servers = [...prev.servers];

  const launch = (n: number) => {
    for (let i = 0; i < n; i++) servers.push({ id: nextId++, state: 'booting', left: params.boot, total: params.boot });
  };
  // 줄일 때는 아직 켜지지도 않은 서버부터 취소하고, 그다음 일하는 서버를 뒤에서부터 반납한다
  const remove = (n: number) => {
    for (let i = servers.length - 1; i >= 0 && n > 0; i--) {
      if (servers[i]!.state === 'booting') {
        servers.splice(i, 1);
        n--;
      }
    }
    for (let i = servers.length - 1; i >= 0 && n > 0; i--) {
      if (servers[i]!.state === 'running') {
        servers[i] = { ...servers[i]!, state: 'draining', left: DRAIN_TIME, total: DRAIN_TIME };
        n--;
      }
    }
  };
  const active = () => count(servers, 'running') + count(servers, 'booting');

  // 1. 이번 칸에 들어온 요청을 지금 일하는 서버들이 처리한다
  const running = count(servers, 'running');
  const load = params.load * (time <= prev.spikeUntil + EPS ? SPIKE_FACTOR : 1);
  const cap = running * PER_SERVER;
  const cpu = cpuOf(load, running);
  const served = Math.min(load, cap);
  let { ok, slow, failed } = prev;
  failed += (load - served) * DT;
  if (cpu > SLOW_AT) slow += served * DT;
  else ok += served * DT;
  const paid = servers.length;

  // 2. 켜지는 중인 서버와 반납 중인 서버를 진행시킨다. 다 켜진 서버는 다음 칸부터 요청을 받는다.
  servers = servers.flatMap((s): Server[] => {
    if (s.state === 'running') return [s];
    const left = s.left - DT;
    if (left > EPS) return [{ ...s, left }];
    return s.state === 'booting' ? [{ ...s, state: 'running', left: 0 }] : [];
  });

  // 3. 지표를 모으고, 1분이 찼으면 오토스케일러가 판단한다.
  //    대수가 바뀌는 도중의 값이 섞여도 틀어지지 않게 "대수 × CPU"(서버 몇 대 분량의 일인가)로 모은다.
  let workSum = prev.workSum + running * cpu;
  let workCount = prev.workCount + 1;
  let { metricCpu, decision } = prev;
  let recent = prev.recent;

  if (Math.round(time) % METRIC_PERIOD === 0) {
    const work = workSum / workCount;
    workSum = 0;
    workCount = 0;
    metricCpu = running === 0 ? 100 : Math.min(100, work / running);

    const raw = Math.max(1, Math.ceil(work / params.target - EPS));
    const desired = clamp(raw, params.min, params.max);
    recent = [...recent, desired].slice(-WINDOW_SIZE);
    const total = active();

    let lowStreak = 0;
    for (let i = recent.length - 1; i >= 0 && recent[i]! < total; i--) lowStreak++;

    const base = { at: time, running, cpu: metricCpu, target: params.target, raw, desired, lowStreak };
    if (desired > total) {
      launch(desired - total);
      decision = { ...base, kind: 'out', delta: desired - total };
    } else if (desired < total) {
      // 최근 5분의 판단이 모두 "지금보다 적어도 된다"였을 때만, 그중 가장 큰 값까지 줄인다
      const floor = Math.max(...recent);
      if (recent.length >= WINDOW_SIZE && floor < total) {
        remove(total - floor);
        decision = { ...base, kind: 'in', delta: total - floor };
      } else {
        decision = { ...base, kind: 'wait', delta: 0 };
      }
    } else {
      decision = { ...base, kind: 'hold', delta: 0 };
    }
  }

  // 4. 최소·최대 대수는 지표를 기다리지 않고 바로 맞춘다 (미리 늘려 두기가 이것이다)
  if (active() < params.min) launch(params.min - active());
  if (active() > params.max) remove(active() - params.max);

  const history = [...prev.history, { t: time, load, cap }];
  const keep = HISTORY_SPAN / DT + 1;
  if (history.length > keep) history.splice(0, history.length - keep);

  const runningNow = count(servers, 'running');
  return {
    time,
    nextId,
    servers,
    spikeUntil: prev.spikeUntil,
    workSum,
    workCount,
    metricCpu,
    recent,
    decision,
    load,
    cap: runningNow * PER_SERVER,
    cpu: cpuOf(load, runningNow),
    ok,
    slow,
    failed,
    serverSeconds: prev.serverSeconds + paid * DT,
    history,
  };
}
