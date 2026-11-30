/**
 * 정렬 알고리즘을 "한 번의 비교 / 한 번의 교환" 단위의 프레임 목록으로 풀어낸다.
 * 화면은 이 프레임을 순서대로 보여 주기만 하므로, 앞뒤로 자유롭게 훑을 수 있다.
 */

export type AlgorithmId = 'bubble' | 'selection' | 'insertion' | 'quick';

export interface Frame {
  /** 이 시점의 배열 */
  arr: number[];
  /** 지금 비교(또는 교환)하고 있는 두 자리 */
  pair: [number, number] | null;
  /** 방금 교환이 일어났는지 */
  swapped: boolean;
  /** 퀵 정렬의 기준값(피벗)이 있는 자리 */
  pivot: number | null;
  /** 더는 움직이지 않을, 자리가 확정된 칸 */
  fixed: boolean[];
  comparisons: number;
  swaps: number;
  note: string;
}

export const ALGORITHMS: Record<AlgorithmId, { name: string; summary: string }> = {
  bubble: { name: '버블 정렬', summary: '이웃한 둘을 비교해 큰 쪽을 뒤로 민다' },
  selection: { name: '선택 정렬', summary: '남은 것 중 가장 작은 값을 골라 앞에 둔다' },
  insertion: { name: '삽입 정렬', summary: '하나씩 꺼내 앞쪽의 제자리에 끼워 넣는다' },
  quick: { name: '퀵 정렬', summary: '기준값보다 작은 쪽과 큰 쪽으로 나누기를 반복한다' },
};

class Recorder {
  readonly a: number[];
  readonly frames: Frame[] = [];
  readonly fixed: boolean[];
  comparisons = 0;
  swaps = 0;

  constructor(input: number[]) {
    this.a = [...input];
    this.fixed = input.map(() => false);
    this.push(null, false, null, '시작');
  }

  private push(pair: [number, number] | null, swapped: boolean, pivot: number | null, note: string) {
    this.frames.push({
      arr: [...this.a],
      pair,
      swapped,
      pivot,
      fixed: [...this.fixed],
      comparisons: this.comparisons,
      swaps: this.swaps,
      note,
    });
  }

  compare(i: number, j: number, pivot: number | null = null) {
    this.comparisons++;
    this.push([i, j], false, pivot, `비교  ${this.a[i]} : ${this.a[j]}`);
  }

  swap(i: number, j: number, pivot: number | null = null) {
    const { a } = this;
    [a[i], a[j]] = [a[j]!, a[i]!];
    this.swaps++;
    this.push([i, j], true, pivot, `교환  ${a[j]} ↔ ${a[i]}`);
  }

  fix(...indices: number[]) {
    for (const i of indices) this.fixed[i] = true;
  }

  finish(): Frame[] {
    this.fixed.fill(true);
    this.push(null, false, null, '정렬 완료');
    return this.frames;
  }
}

function bubble(r: Recorder) {
  const { a } = r;
  for (let end = a.length - 1; end > 0; end--) {
    let moved = false;
    for (let j = 0; j < end; j++) {
      r.compare(j, j + 1);
      if (a[j]! > a[j + 1]!) {
        r.swap(j, j + 1);
        moved = true;
      }
    }
    r.fix(end);
    if (!moved) break; // 한 바퀴 도는 동안 교환이 없었다면 이미 정렬된 것
  }
}

function selection(r: Recorder) {
  const { a } = r;
  for (let i = 0; i < a.length - 1; i++) {
    let min = i;
    for (let j = i + 1; j < a.length; j++) {
      r.compare(min, j);
      if (a[j]! < a[min]!) min = j;
    }
    if (min !== i) r.swap(i, min);
    r.fix(i);
  }
}

function insertion(r: Recorder) {
  const { a } = r;
  for (let i = 1; i < a.length; i++) {
    for (let j = i; j > 0; j--) {
      r.compare(j - 1, j);
      if (a[j - 1]! <= a[j]!) break;
      r.swap(j - 1, j);
    }
  }
}

function quick(r: Recorder, lo = 0, hi = r.a.length - 1) {
  const { a } = r;
  if (lo > hi) return;
  if (lo === hi) {
    r.fix(lo);
    return;
  }
  // 구간의 마지막 값을 피벗으로 삼는다 (Lomuto 분할)
  const pivot = a[hi]!;
  let boundary = lo;
  for (let j = lo; j < hi; j++) {
    r.compare(j, hi, hi);
    if (a[j]! < pivot) {
      if (boundary !== j) r.swap(boundary, j, hi);
      boundary++;
    }
  }
  if (boundary !== hi) r.swap(boundary, hi, boundary);
  r.fix(boundary);
  quick(r, lo, boundary - 1);
  quick(r, boundary + 1, hi);
}

const RUN: Record<AlgorithmId, (r: Recorder) => void> = { bubble, selection, insertion, quick };

export function buildFrames(algorithm: AlgorithmId, input: number[]): Frame[] {
  const recorder = new Recorder(input);
  RUN[algorithm](recorder);
  return recorder.finish();
}

/** 같은 seed 면 서버와 브라우저에서 똑같은 배열이 나온다 (hydration 불일치 방지) */
export function shuffled(size: number, seed: number): number[] {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const arr = Array.from({ length: size }, (_, i) => i + 1);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  return arr;
}
