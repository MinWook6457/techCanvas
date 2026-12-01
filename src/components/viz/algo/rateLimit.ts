/**
 * 레이트 리미터 세 가지(고정 윈도우, 슬라이딩 윈도우, 토큰 버킷)를 같은 요청 흐름에 적용해 보는 계산.
 * 화면과 무관한 순수 함수만 둔다.
 *
 * 허용량은 셋 모두 "1초에 5건"으로 맞췄다. 토큰 버킷은 초당 5개씩 채우고, 버킷 크기는 따로 고른다.
 */

export type Algo = 'fixed' | 'sliding' | 'bucket';

/** 창 하나에 통과시키는 요청 수 */
export const LIMIT = 5;
/** 창 길이(초) */
export const WINDOW = 1;
/** 토큰 버킷이 1초에 채우는 토큰 수 (창 방식과 평균 속도를 맞춘 값) */
export const RATE = LIMIT / WINDOW;
export const DEFAULT_BURST = 5;
export const MAX_BURST = 10;
/** 그림이 보여 주는 시간(초) */
export const DURATION = 10;
/** 재생 한 칸의 시간(초) */
export const DT = 0.05;
export const FRAMES = Math.round(DURATION / DT) + 1;
export const SEED = 20261201;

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

/** [from, to) 구간에 초당 rate 건을 고르게 놓고 간격의 jitter 비율만큼 흔든다 */
function spread(rnd: () => number, from: number, to: number, rate: number, jitter: number): number[] {
  const n = Math.round((to - from) * rate);
  const gap = (to - from) / n;
  return Array.from({ length: n }, (_, i) => from + (i + 0.5) * gap + (rnd() - 0.5) * jitter * gap);
}

/**
 * 몰렸다 끊겼다 하는 요청 흐름. 시드가 고정이라 언제 만들어도 같다.
 *  - 0.2~1.8초: 초당 3건 (여유)
 *  - 2.72~3.28초: 1초 경계를 사이에 두고 6건씩 몰림
 *  - 5~7초: 초당 9건이 2초 동안 (허용량 초과)
 *  - 8.2~9.8초: 초당 4건 (여유)
 */
export function makeTrace(seed: number = SEED): number[] {
  const rnd = mulberry32(seed);
  const times = [
    ...spread(rnd, 0.2, 1.8, 3, 0.6),
    ...spread(rnd, 2.72, 2.98, 6 / 0.26, 0.3),
    ...spread(rnd, 3.02, 3.28, 6 / 0.26, 0.3),
    ...spread(rnd, 5, 7, 9, 0.6),
    ...spread(rnd, 8.2, 9.8, 4, 0.6),
  ];
  return times.map((t) => Math.round(t * 1000) / 1000).sort((a, b) => a - b);
}

/** 고정 윈도우: 0~1초, 1~2초 … 창마다 통과 수를 세고 LIMIT 에 닿으면 거절 */
export function fixedWindow(times: number[], limit = LIMIT, win = WINDOW): boolean[] {
  const used = new Map<number, number>();
  return times.map((t) => {
    const w = Math.floor(t / win);
    const n = used.get(w) ?? 0;
    if (n >= limit) return false;
    used.set(w, n + 1);
    return true;
  });
}

/** 슬라이딩 윈도우(로그 방식): 지금부터 거꾸로 win 초 안에 통과한 요청 수를 센다 */
export function slidingLog(times: number[], limit = LIMIT, win = WINDOW): boolean[] {
  const passed: number[] = [];
  return times.map((t) => {
    const recent = passed.filter((p) => p > t - win).length;
    if (recent >= limit) return false;
    passed.push(t);
    return true;
  });
}

/**
 * 슬라이딩 윈도우(카운터 방식): 직전 창의 통과 수를 지금 창과 겹치는 비율만큼만 더해 어림한다.
 * 창마다 숫자 두 개만 들고 있으면 된다.
 */
export function slidingCounter(times: number[], limit = LIMIT, win = WINDOW): boolean[] {
  const used = new Map<number, number>();
  return times.map((t) => {
    const w = Math.floor(t / win);
    const cur = used.get(w) ?? 0;
    const prev = used.get(w - 1) ?? 0;
    const elapsed = (t - w * win) / win;
    if (prev * (1 - elapsed) + cur >= limit) return false;
    used.set(w, cur + 1);
    return true;
  });
}

/** 토큰 버킷: 가득 찬 채로 시작해 초당 rate 개씩 채우고, 요청 하나가 토큰 하나를 쓴다 */
export function tokenBucket(times: number[], rate = RATE, burst = DEFAULT_BURST): boolean[] {
  let tokens = burst;
  let last = 0;
  return times.map((t) => {
    tokens = Math.min(burst, tokens + (t - last) * rate);
    last = t;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  });
}

export function decide(algo: Algo, times: number[], burst: number): boolean[] {
  if (algo === 'fixed') return fixedWindow(times);
  if (algo === 'sliding') return slidingLog(times);
  return tokenBucket(times, RATE, burst);
}

/** 시각 t 에 더 받을 수 있는 요청 수. 창 방식은 남은 자리, 토큰 버킷은 남은 토큰(소수 포함). */
export function remainingAt(algo: Algo, times: number[], ok: boolean[], t: number, burst: number): number {
  if (algo === 'bucket') {
    let tokens = burst;
    let last = 0;
    for (let i = 0; i < times.length && times[i]! <= t; i++) {
      tokens = Math.min(burst, tokens + (times[i]! - last) * RATE);
      last = times[i]!;
      if (ok[i]) tokens -= 1;
    }
    return Math.min(burst, tokens + (t - last) * RATE);
  }
  let used = 0;
  const w = Math.floor(t / WINDOW);
  times.forEach((x, i) => {
    if (!ok[i] || x > t) return;
    if (algo === 'fixed' ? Math.floor(x / WINDOW) === w : x > t - WINDOW) used++;
  });
  return LIMIT - used;
}

/** 통과한 요청만 놓고 봤을 때, 길이 win 인 아무 구간에 가장 많이 들어간 수 */
export function maxPassedInWindow(times: number[], ok: boolean[], win = WINDOW, until = Infinity): number {
  const passed = times.filter((t, i) => ok[i] && t <= until);
  let best = 0;
  let j = 0;
  for (let i = 0; i < passed.length; i++) {
    while (j < passed.length && passed[j]! < passed[i]! + win) j++;
    best = Math.max(best, j - i);
  }
  return best;
}

/** 가까운 점끼리 겹치지 않게 줄 번호를 매긴다. xs 는 오름차순. */
export function stackRows(xs: number[], minGap: number): number[] {
  const lastX: number[] = [];
  return xs.map((x) => {
    let row = lastX.findIndex((l) => x - l >= minGap);
    if (row === -1) row = lastX.length;
    lastX[row] = x;
    return row;
  });
}
