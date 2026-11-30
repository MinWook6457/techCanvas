/**
 * 쿠버네티스 서비스를 작게 줄인 시뮬레이션.
 * 주문 파드가 1초에 한 번 결제 파드를 부른다. 결제 파드는 다시 뜰 때마다 주소가 바뀐다.
 * 주소를 직접 적어 두고 부르는 것과 서비스 이름으로 부르는 것을 비교한다. 시간은 예시다.
 */

export const PODS = 3;
/** 새 파드가 요청을 받을 준비가 되기까지 (틱) */
export const READY_AFTER = 3;
export const HISTORY = 30;
export const SERVICE_IP = '10.96.0.20';

export type Mode = 'direct' | 'service';

export interface Pod {
  slot: number;
  ip: string;
  age: number;
}

export interface Sim {
  tick: number;
  pods: Pod[];
  /** 지금까지 나눠 준 주소의 수. 새 주소를 만드는 데 쓴다 */
  issued: number;
  /** 주소를 직접 부를 때 주문 파드가 적어 둔 주소 */
  pinned: string;
  /** 서비스가 다음에 고를 차례 */
  next: number;
  sent: number;
  failed: number;
  /** 최근 요청이 성공했는지 (오래된 것부터) */
  history: boolean[];
  /** 방금 요청이 간 주소와 결과 */
  last: { target: string; ok: boolean } | null;
}

const ipOf = (n: number) => `10.1.${Math.floor(n / 3)}.${5 + ((n * 7) % 40)}`;

export function createSim(): Sim {
  const pods = Array.from({ length: PODS }, (_, slot) => ({ slot, ip: ipOf(slot), age: READY_AFTER }));
  return { tick: 0, pods, issued: PODS, pinned: pods[0]!.ip, next: 0, sent: 0, failed: 0, history: [], last: null };
}

export const isReady = (pod: Pod) => pod.age >= READY_AFTER;
/** 서비스가 요청을 보낼 수 있는 주소 목록: 준비된 파드만 */
export const endpoints = (sim: Sim) => sim.pods.filter(isReady).map((p) => p.ip);

export function step(prev: Sim, mode: Mode): Sim {
  const pods = prev.pods.map((p) => ({ ...p, age: p.age + 1 }));
  const ready = pods.filter(isReady).map((p) => p.ip);
  let target: string;
  let ok: boolean;
  let next = prev.next;
  if (mode === 'direct') {
    target = prev.pinned;
    ok = ready.includes(target);
  } else if (ready.length === 0) {
    target = SERVICE_IP;
    ok = false;
  } else {
    target = ready[next % ready.length]!;
    ok = true;
    next++;
  }
  return {
    ...prev,
    tick: prev.tick + 1,
    pods,
    next,
    sent: prev.sent + 1,
    failed: prev.failed + (ok ? 0 : 1),
    history: [...prev.history, ok].slice(-HISTORY),
    last: { target, ok },
  };
}

/** 파드를 다시 띄운다. 같은 자리에 새 주소를 가진 새 파드가 생긴다. */
export function restart(sim: Sim, slots: number[]): Sim {
  let issued = sim.issued;
  const pods = sim.pods.map((p) => (slots.includes(p.slot) ? { slot: p.slot, ip: ipOf(issued++), age: 0 } : p));
  return { ...sim, pods, issued };
}

/** 주문 파드가 지금 살아 있는 첫 파드의 주소를 다시 받아 적는다 */
export const repin = (sim: Sim): Sim => ({ ...sim, pinned: (sim.pods.find(isReady) ?? sim.pods[0]!).ip });
