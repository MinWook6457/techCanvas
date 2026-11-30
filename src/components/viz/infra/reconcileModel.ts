/**
 * 쿠버네티스의 조정 루프를 작게 줄인 시뮬레이션.
 * 컨트롤러는 매 틱마다 "원하는 수"와 "있다고 알고 있는 수"를 비교해 한 번에 하나씩 고친다.
 * 한 틱을 1초로 표시한다. 시간은 모두 예시다.
 */

export const NODES = 3;
/** 파드를 만들기 시작해서 요청을 받을 수 있게 되기까지 (틱) */
export const STARTUP = 3;
/** 노드가 꺼진 뒤 컨트롤러가 그 사실을 받아들이기까지 (틱) */
export const NODE_GRACE = 8;
export const MAX_REPLICAS = 6;
const LOG_LINES = 5;

export interface Pod {
  id: number;
  node: number;
  /** creating: 만드는 중, running: 요청을 받는 중 */
  state: 'creating' | 'running';
  age: number;
}

export interface Sim {
  tick: number;
  desired: number;
  nextId: number;
  pods: Pod[];
  /** 노드마다: 켜져 있으면 null, 꺼졌으면 컨트롤러가 알아채기까지 남은 틱 (0 이하면 이미 알아챔) */
  down: (number | null)[];
  log: string[];
}

export const createSim = (): Sim => ({
  tick: 0,
  desired: 3,
  nextId: 4,
  pods: [
    { id: 1, node: 0, state: 'running', age: STARTUP },
    { id: 2, node: 1, state: 'running', age: STARTUP },
    { id: 3, node: 2, state: 'running', age: STARTUP },
  ],
  down: Array(NODES).fill(null),
  log: ['원하는 수 3, 실제 3. 할 일이 없습니다.'],
});

const say = (sim: Sim, line: string): string[] => [...sim.log, line].slice(-LOG_LINES);

/** 실제로 요청에 답하고 있는 파드: 켜진 노드 위에서 실행 중인 것 */
export const serving = (sim: Sim) => sim.pods.filter((p) => p.state === 'running' && sim.down[p.node] === null).length;

/** 컨트롤러가 "있다"고 알고 있는 파드. 꺼진 노드 위의 파드도 알아채기 전까지는 여기에 들어간다. */
export const believed = (sim: Sim) => sim.pods.length;

export function step(prev: Sim): Sim {
  let sim: Sim = { ...prev, tick: prev.tick + 1 };

  // 1. 만드는 중인 파드가 준비된다 (꺼진 노드 위에서는 진행되지 않는다)
  sim.pods = sim.pods.map((p) => {
    if (p.state !== 'creating' || sim.down[p.node] !== null) return p;
    const age = p.age + 1;
    return { ...p, age, state: age >= STARTUP ? 'running' : 'creating' };
  });

  // 2. 꺼진 노드를 알아챈다
  sim.down = sim.down.map((left) => (left === null ? null : left - 1));
  sim.down.forEach((left, node) => {
    if (left !== 0) return;
    const lost = sim.pods.filter((p) => p.node === node).length;
    sim.pods = sim.pods.filter((p) => p.node !== node);
    sim.log = say(sim, `노드 ${node + 1}이 ${NODE_GRACE}초째 응답이 없습니다. 그 위의 파드 ${lost}개를 잃은 것으로 칩니다.`);
  });

  // 3. 원하는 수와 비교해 하나만 고친다
  const have = believed(sim);
  if (have < sim.desired) {
    const alive = sim.down.map((left, node) => (left === null ? node : -1)).filter((node) => node >= 0);
    if (alive.length === 0) {
      if (!sim.log.at(-1)?.startsWith('놓을')) sim.log = say(sim, `놓을 노드가 없습니다. 파드 ${sim.desired - have}개가 대기합니다.`);
    } else {
      const load = (node: number) => sim.pods.filter((p) => p.node === node).length;
      const node = alive.reduce((best, n) => (load(n) < load(best) ? n : best), alive[0]!);
      sim.pods = [...sim.pods, { id: sim.nextId, node, state: 'creating', age: 0 }];
      sim.log = say(sim, `원하는 수 ${sim.desired}, 실제 ${have}. 노드 ${node + 1}에 파드 하나를 만듭니다.`);
      sim.nextId++;
    }
  } else if (have > sim.desired) {
    const victim = sim.pods.reduce((a, b) => (b.id > a.id ? b : a));
    sim.pods = sim.pods.filter((p) => p.id !== victim.id);
    sim.log = say(sim, `원하는 수 ${sim.desired}, 실제 ${have}. 파드 하나를 지웁니다.`);
  }
  return sim;
}

export function killPod(sim: Sim, id: number): Sim {
  if (!sim.pods.some((p) => p.id === id)) return sim;
  return { ...sim, pods: sim.pods.filter((p) => p.id !== id), log: say(sim, `누군가 파드 하나를 지웠습니다.`) };
}

export function toggleNode(sim: Sim, node: number): Sim {
  const down = [...sim.down];
  const wasUp = down[node] === null;
  down[node] = wasUp ? NODE_GRACE : null;
  return {
    ...sim,
    down,
    log: say(sim, wasUp ? `노드 ${node + 1}의 전원이 나갔습니다. 컨트롤러는 아직 모릅니다.` : `노드 ${node + 1}이 다시 켜졌습니다.`),
  };
}

export const setDesired = (sim: Sim, desired: number): Sim =>
  desired === sim.desired ? sim : { ...sim, desired, log: say(sim, `원하는 수를 ${desired}으로 바꿨습니다.`) };
