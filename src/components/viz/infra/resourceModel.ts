/**
 * 쿠버네티스 requests와 limits를 노드 하나, 컨테이너 둘(api와 batch)로 흉내 내는 계산.
 * 화면과 무관한 순수 함수만 둔다.
 *
 * - api: 조작하는 컨테이너. 5초부터 15초까지 요청이 몰린다.
 * - batch: 옆자리 컨테이너. 9초부터 19초까지 CPU를 많이 쓴다. CPU limit은 없다.
 * - CPU와 메모리는 따로 계산한다(메모리 재시작이 CPU 그래프에 끼어들지 않게).
 * - 단순화: CPU 경합은 requests 비율로 나누고, 메모리는 limit에 닿는 순간 OOM kill로 본다.
 */

export const DURATION = 24;
export const DT = 0.1;
export const FRAMES = Math.round(DURATION / DT) + 1;
export const SEED = 20261201;

/** 노드에서 파드가 쓸 수 있는 몫 */
export const NODE_CPU = 2000; // m
export const NODE_MEM = 4096; // Mi

/** 옆 컨테이너(batch)의 설정 */
export const B_CPU_REQ = 500;
export const B_MEM_REQ = 2048;
export const B_MEM_LIMIT = 2048;

/** api 컨테이너가 고를 수 있는 값. null은 limit 없음 */
export const CPU_REQ_OPTIONS = [250, 500, 1000, 2000] as const;
export const CPU_LIMIT_OPTIONS = [500, 1000, 1500, null] as const;
export const MEM_REQ_OPTIONS = [256, 512, 1024] as const;
export const MEM_LIMIT_OPTIONS = [512, 1024, 2048, null] as const;

/** CFS 주기(ms). kubelet cpuCFSQuotaPeriod 기본값, 커널 cpu.cfs_period_us 기본값 */
export const CFS_PERIOD = 100;
/** kubelet 기본 하드 축출 기준 memory.available<100Mi (리눅스) */
export const EVICT_AVAILABLE = 100;
/** 그림에서 쓰는 예시 값 */
export const BASE_LATENCY = 40; // ms, CPU를 넉넉히 받을 때 요청 하나 처리 시간
export const RESTART_DELAY = 1; // s, OOM kill 뒤 다시 뜨기까지 (실제로는 반복될수록 길어진다)
export const MEM_BASE = 300; // Mi, 막 뜬 api의 메모리
export const MEM_GROWTH = 40; // Mi/s, 평소 부하에서 메모리가 느는 속도
export const SURGE_FROM = 5;
export const SURGE_TO = 15;
export const SURGE_LOAD = 4.5;
export const BATCH_FROM = 9;
export const BATCH_TO = 19;

export type Limit = number | null;

export interface Settings {
  cpuReq: number;
  cpuLimit: Limit;
  memReq: number;
  memLimit: Limit;
}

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

/** -1..1 사이에서 천천히 흔들리는 잡음 */
function wobble(rnd: () => number, n: number): number[] {
  let v = 0;
  return Array.from({ length: n }, () => {
    v = 0.75 * v + 0.25 * (rnd() * 2 - 1) * 2;
    return Math.max(-1, Math.min(1, v));
  });
}

const RND = mulberry32(SEED);
const NOISE_A = wobble(RND, FRAMES);
const NOISE_B = wobble(RND, FRAMES);
const NOISE_M = wobble(RND, FRAMES);

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** from 에서 0.6초 동안 올라 to 직전 0.6초 동안 내려오는 0..1 */
function bump(t: number, from: number, to: number, ramp = 0.6): number {
  return clamp01((t - from) / ramp) * clamp01((to - t) / ramp);
}

/** api가 받는 요청량. 평소 1, 몰릴 때 SURGE_LOAD */
export function load(t: number): number {
  return 1 + (SURGE_LOAD - 1) * bump(t, SURGE_FROM, SURGE_TO);
}

export const frameTime = (f: number) => Math.round(f * DT * 10) / 10;

/** 노드 CPU를 두 컨테이너에 나눈다. 모자라면 requests 비율(가중치)로, 한쪽이 덜 쓰면 남는 몫은 다른 쪽에. */
export function shareCpu(wantA: number, wantB: number, reqA: number, reqB: number, cap = NODE_CPU): [number, number] {
  if (wantA + wantB <= cap) return [wantA, wantB];
  const fairA = (cap * reqA) / (reqA + reqB);
  if (wantA <= fairA) return [wantA, cap - wantA];
  if (wantB <= cap - fairA) return [cap - wantB, wantB];
  return [fairA, cap - fairA];
}

export interface CpuFrame {
  t: number;
  demandA: number;
  useA: number;
  demandB: number;
  useB: number;
  /** limit 때문에 멈춘 비율(한 주기 안에서). 0이면 스로틀링 없음 */
  throttle: number;
  /** 경합 때문에 원하는 만큼 못 받음 */
  contended: boolean;
  latency: number;
}

export function cpuFrames(s: Settings): CpuFrame[] {
  return Array.from({ length: FRAMES }, (_, f) => {
    const t = frameTime(f);
    const demandA = 320 * load(t) * (1 + 0.06 * NOISE_A[f]!);
    const demandB = (300 + 1000 * bump(t, BATCH_FROM, BATCH_TO)) * (1 + 0.06 * NOISE_B[f]!);
    const wantA = s.cpuLimit === null ? demandA : Math.min(demandA, s.cpuLimit);
    const [useA, useB] = shareCpu(wantA, demandB, s.cpuReq, B_CPU_REQ);
    const quotaHit = s.cpuLimit !== null && demandA > s.cpuLimit && useA >= s.cpuLimit - 1e-6;
    return {
      t,
      demandA,
      useA,
      demandB,
      useB,
      throttle: quotaHit ? 1 - s.cpuLimit! / demandA : 0,
      contended: useA < wantA - 1e-6,
      latency: (BASE_LATENCY * demandA) / useA,
    };
  });
}

/** 한 CFS 주기 안에서 api가 일하는 시간(ms)과 쿼터(ms) */
export function cfsPeriod(fr: CpuFrame, limit: Limit): { quota: number | null; run: number; stop: number } {
  const quota = limit === null ? null : (limit / 1000) * CFS_PERIOD;
  const run = Math.min(CFS_PERIOD, (CFS_PERIOD * fr.useA) / fr.demandA);
  return { quota, run, stop: fr.throttle > 0 ? CFS_PERIOD - run : 0 };
}

export type MemState = 'run' | 'restart' | 'evicted';

export interface MemFrame {
  t: number;
  memA: number;
  memB: number;
  state: MemState;
  restarts: number;
  event: 'oom' | 'evict' | null;
}

export function memFrames(s: Settings): MemFrame[] {
  let memA = MEM_BASE;
  let state: MemState = 'run';
  let restarts = 0;
  let upAt = 0;
  return Array.from({ length: FRAMES }, (_, f) => {
    const t = frameTime(f);
    const memB = 1700 + 40 * NOISE_M[f]!;
    let event: MemFrame['event'] = null;
    if (state === 'restart' && t >= upAt - 1e-9) {
      state = 'run';
      memA = MEM_BASE;
    } else if (state === 'run' && f > 0) {
      memA += MEM_GROWTH * load(t) * DT;
      if (s.memLimit !== null && memA >= s.memLimit) {
        memA = s.memLimit;
        event = 'oom';
      } else if (NODE_MEM - (memA + memB) < EVICT_AVAILABLE && memA > s.memReq) {
        event = 'evict';
      }
    }
    const frame: MemFrame = { t, memA: state === 'run' ? memA : 0, memB, state, restarts, event };
    if (event === 'oom') {
      restarts++;
      state = 'restart';
      upAt = t + RESTART_DELAY;
      memA = 0;
      frame.restarts = restarts;
    } else if (event === 'evict') {
      state = 'evicted';
      memA = 0;
    }
    return frame;
  });
}

/** 스케줄러 판단: 노드에 남은 requests 자리가 있는가 */
export function fits(s: Settings): { cpu: boolean; mem: boolean } {
  return { cpu: s.cpuReq + B_CPU_REQ <= NODE_CPU, mem: s.memReq + B_MEM_REQ <= NODE_MEM };
}

/** api 파드의 QoS 클래스 (컨테이너 하나짜리 파드라고 본다) */
export function qosClass(s: Settings): 'Guaranteed' | 'Burstable' {
  return s.cpuLimit === s.cpuReq && s.memLimit === s.memReq ? 'Guaranteed' : 'Burstable';
}

export function fmtCpu(m: number | null): string {
  if (m === null) return '없음';
  return m >= 1000 ? `${m / 1000}` : `${m}m`;
}

/** 오른쪽 막대용: 1784 → "1.78코어" */
export function fmtCores(m: number): string {
  return `${Math.round(m / 10) / 100}코어`;
}

export function fmtMem(mi: number | null): string {
  if (mi === null) return '없음';
  return mi >= 1024 && mi % 1024 === 0 ? `${mi / 1024}Gi` : `${mi}Mi`;
}
