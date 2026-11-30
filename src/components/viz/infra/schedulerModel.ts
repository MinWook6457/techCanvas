/**
 * 쿠버네티스 스케줄러를 작게 줄인 모형.
 * 파드 하나를 놓을 때 (1) 들어갈 수 없는 노드를 걸러 내고 (2) 남은 노드에 점수를 매겨 가장 높은 곳에 놓는다.
 * 계산에 쓰는 것은 파드가 "요청한" 양이지 실제로 쓰는 양이 아니다.
 */

export const NODE_CPU = 4;
export const NODE_MEM = 8;
export const NODES = 3;

export type SizeId = 'small' | 'medium' | 'large' | 'memory';
export const SIZES: Record<SizeId, { name: string; cpu: number; mem: number }> = {
  small: { name: '작은', cpu: 0.5, mem: 1 },
  medium: { name: '보통', cpu: 1, mem: 2 },
  large: { name: '큰', cpu: 2, mem: 4 },
  memory: { name: '메모리 큰', cpu: 0.5, mem: 5 },
};

/** spread: 여유가 많은 노드로 (고르게 펴기), pack: 이미 많이 찬 노드로 (몰아 담기) */
export type Strategy = 'spread' | 'pack';

export interface Pod {
  id: number;
  size: SizeId;
  /** 놓인 노드. 놓을 곳이 없으면 null (대기) */
  node: number | null;
}

export interface Decision {
  podId: number;
  size: SizeId;
  /** 노드마다: 들어갈 수 있는지, 왜 안 되는지, 점수 */
  nodes: { fits: boolean; reason: string; score: number }[];
  chosen: number | null;
}

export interface Sim {
  nextId: number;
  pods: Pod[];
  last: Decision | null;
}

export const createSim = (): Sim => ({ nextId: 1, pods: [], last: null });

export function usage(pods: Pod[], node: number) {
  const mine = pods.filter((p) => p.node === node);
  return {
    cpu: mine.reduce((n, p) => n + SIZES[p.size].cpu, 0),
    mem: mine.reduce((n, p) => n + SIZES[p.size].mem, 0),
  };
}

function decide(pods: Pod[], podId: number, size: SizeId, strategy: Strategy): Decision {
  const want = SIZES[size];
  const nodes = Array.from({ length: NODES }, (_, node) => {
    const used = usage(pods, node);
    const cpuLeft = NODE_CPU - used.cpu - want.cpu;
    const memLeft = NODE_MEM - used.mem - want.mem;
    if (cpuLeft < 0 || memLeft < 0) {
      const reason = cpuLeft < 0 && memLeft < 0 ? 'CPU와 메모리 부족' : cpuLeft < 0 ? 'CPU 부족' : '메모리 부족';
      return { fits: false, reason, score: 0 };
    }
    // 놓은 뒤에 남는 비율(0~100)의 평균. 몰아 담기는 반대로 찬 비율을 본다.
    const free = ((cpuLeft / NODE_CPU + memLeft / NODE_MEM) / 2) * 100;
    return { fits: true, reason: '', score: Math.round(strategy === 'spread' ? free : 100 - free) };
  });
  let chosen: number | null = null;
  nodes.forEach((n, i) => {
    if (n.fits && (chosen === null || n.score > nodes[chosen]!.score)) chosen = i;
  });
  return { podId, size, nodes, chosen };
}

export function addPod(sim: Sim, size: SizeId, strategy: Strategy): Sim {
  const decision = decide(sim.pods, sim.nextId, size, strategy);
  return {
    nextId: sim.nextId + 1,
    pods: [...sim.pods, { id: sim.nextId, size, node: decision.chosen }],
    last: decision,
  };
}

/** 파드를 지우고, 자리가 났으니 대기하던 파드를 순서대로 다시 놓아 본다 */
export function removePod(sim: Sim, id: number, strategy: Strategy): Sim {
  let pods = sim.pods.filter((p) => p.id !== id);
  let last = sim.last;
  for (const waiting of pods.filter((p) => p.node === null)) {
    const decision = decide(pods, waiting.id, waiting.size, strategy);
    if (decision.chosen !== null) {
      pods = pods.map((p) => (p.id === waiting.id ? { ...p, node: decision.chosen } : p));
      last = decision;
    }
  }
  return { ...sim, pods, last };
}

export function fill(count: number, size: SizeId, strategy: Strategy): Sim {
  let sim = createSim();
  for (let i = 0; i < count; i++) sim = addPod(sim, size, strategy);
  return sim;
}

/** 클러스터 전체에 남은 양 (요청 기준) */
export function totalFree(pods: Pod[]) {
  let cpu = 0;
  let mem = 0;
  for (let node = 0; node < NODES; node++) {
    const used = usage(pods, node);
    cpu += NODE_CPU - used.cpu;
    mem += NODE_MEM - used.mem;
  }
  return { cpu, mem };
}
