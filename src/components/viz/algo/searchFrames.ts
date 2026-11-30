/**
 * 같은 정렬된 배열에서 같은 값을 찾는 두 방법을 "비교 한 번 = 한 프레임"으로 풀어 둔다.
 *  - 순차 탐색: 앞에서부터 하나씩 같은지 본다.
 *  - 이분 탐색: 남은 구간의 가운데와 비교해서 절반을 버린다.
 */

/** 정렬된 값 16개 */
export const VALUES = [3, 7, 12, 18, 21, 26, 33, 38, 42, 47, 55, 61, 68, 74, 83, 91];
export const DEFAULT_TARGET = 74;
/** 배열에 없는 값의 예 */
export const MISSING_TARGET = 50;

/** 숫자 뒤에 붙는 조사 고르기: 읽었을 때 받침이 있는 끝자리는 0, 1, 3, 6, 7, 8 */
const hasBatchim = (n: number) => [0, 1, 3, 6, 7, 8].includes(Math.abs(n) % 10);
const topic = (n: number) => `${n}${hasBatchim(n) ? '은' : '는'}`;

export interface LinearFrame {
  /** 지금 비교하는 칸. 시작 전이나 끝난 뒤에는 null */
  index: number | null;
  /** 지금까지 비교를 마친 칸의 수 */
  comparisons: number;
  found: number | null;
  done: boolean;
  note: string;
}

export interface BinaryFrame {
  /** 아직 후보로 남은 구간 [low, high]. low > high 이면 후보가 없다. */
  low: number;
  high: number;
  mid: number | null;
  comparisons: number;
  found: number | null;
  done: boolean;
  note: string;
}

export function linearFrames(arr: readonly number[], target: number): LinearFrame[] {
  const frames: LinearFrame[] = [
    { index: null, comparisons: 0, found: null, done: false, note: '0번 칸부터 하나씩 비교합니다.' },
  ];
  for (let i = 0; i < arr.length; i += 1) {
    const hit = arr[i] === target;
    frames.push({
      index: i,
      comparisons: i + 1,
      found: hit ? i : null,
      done: hit || i === arr.length - 1,
      note: hit
        ? `${i}번 칸이 ${target}입니다. ${i + 1}번 비교해서 찾았습니다.`
        : i === arr.length - 1
          ? `끝까지 ${arr.length}번 비교했지만 ${topic(target)} 없습니다.`
          : `${i}번 칸은 ${arr[i]}. 아니므로 다음 칸으로 갑니다.`,
    });
    if (hit) break;
  }
  return frames;
}

export function binaryFrames(arr: readonly number[], target: number): BinaryFrame[] {
  let low = 0;
  let high = arr.length - 1;
  let comparisons = 0;
  const frames: BinaryFrame[] = [
    { low, high, mid: null, comparisons, found: null, done: false, note: `후보는 0번부터 ${high}번까지 ${arr.length}칸입니다.` },
  ];

  while (low <= high) {
    const mid = low + Math.floor((high - low) / 2);
    const value = arr[mid]!;
    comparisons += 1;
    if (value === target) {
      frames.push({
        low,
        high,
        mid,
        comparisons,
        found: mid,
        done: true,
        note: `가운데 ${mid}번 칸이 ${target}입니다. ${comparisons}번 비교해서 찾았습니다.`,
      });
      return frames;
    }
    const left = high - low + 1;
    if (value < target) {
      frames.push({
        low,
        high,
        mid,
        comparisons,
        found: null,
        done: false,
        note: `가운데 ${mid}번 칸은 ${value}. ${target}보다 작으므로 ${mid}번까지는 버립니다. low = ${mid + 1}. 후보 ${left}칸 → ${high - mid}칸.`,
      });
      low = mid + 1;
    } else {
      frames.push({
        low,
        high,
        mid,
        comparisons,
        found: null,
        done: false,
        note: `가운데 ${mid}번 칸은 ${value}. ${target}보다 크므로 ${mid}번부터는 버립니다. high = ${mid - 1}. 후보 ${left}칸 → ${mid - low}칸.`,
      });
      high = mid - 1;
    }
  }

  frames.push({
    low,
    high,
    mid: null,
    comparisons,
    found: null,
    done: true,
    note: `low(${low})가 high(${high})를 넘어섰습니다. 후보가 남지 않았으므로 ${topic(target)} 없습니다. ${comparisons}번 비교했습니다.`,
  });
  return frames;
}

/** 길이 n 인 배열에서 이분 탐색이 가장 많이 비교하는 횟수: ⌊log₂ n⌋ + 1 */
export function worstCase(n: number): number {
  let steps = 0;
  for (let left = n; left > 0; left = Math.floor(left / 2)) steps += 1;
  return steps;
}
