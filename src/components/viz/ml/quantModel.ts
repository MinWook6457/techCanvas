/**
 * 양자화 장난감. 가중치 64개를 정해진 비트 수의 눈금에 맞춰 반올림하고,
 * 원래 값과 얼마나 달라지는지 잰다. 가중치는 씨앗이 고정된 난수라 매번 같다.
 */

export const COUNT = 64;
/** 비트 수 슬라이더의 눈금. 32는 줄이기 전의 원래 값으로 친다. */
export const BITS = [32, 16, 8, 6, 4, 3, 2];
/** 크기를 계산할 때 예로 드는 모델의 가중치 개수 (70억) */
export const PARAMS = 7e9;
const OUTLIER = 1.9;

function lcg(seed: number) {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 0 근처에 몰려 있는 종 모양 분포의 가중치. 실제 신경망의 가중치도 대개 이런 모양이다. */
export function weights(outlier: boolean): number[] {
  const rand = lcg(42);
  const out = Array.from({ length: COUNT }, () => (rand() + rand() + rand() - 1.5) * 0.42);
  if (outlier) out[COUNT - 1] = OUTLIER;
  return out;
}

export interface Result {
  bits: number;
  /** 눈금 한 칸의 크기. 원래 값(32비트)일 때는 0 */
  stepSize: number;
  /** 쓸 수 있는 눈금의 수 */
  levels: number;
  original: number[];
  quantized: number[];
  /** 가장 큰 절댓값 (눈금이 덮어야 하는 범위) */
  range: number;
  /** 평균 오차: 눈금 범위에 대한 백분율 */
  meanError: number;
  /** 실제로 쓰인 서로 다른 값의 수 */
  used: number;
  /** 평균 오차: 원래 가중치의 평균 크기에 대한 백분율 */
  relError: number;
  /** 반올림하다 0이 되어 버린 가중치의 수 */
  zeros: number;
  /** 크기(GB): 가중치 70억 개짜리 모델을 이 비트 수로 저장할 때 */
  sizeGb: number;
}

export function quantize(bits: number, outlier: boolean): Result {
  const original = weights(outlier);
  const range = Math.max(...original.map(Math.abs));
  const sizeGb = (PARAMS * bits) / 8 / 1e9;
  if (bits >= 32) {
    return {
      bits,
      stepSize: 0,
      levels: 2 ** 32,
      original,
      quantized: original,
      range,
      meanError: 0,
      used: new Set(original).size,
      relError: 0,
      zeros: 0,
      sizeGb,
    };
  }
  // 0을 가운데 둔 대칭 눈금: -최댓값에서 +최댓값까지를 (2^(비트-1) - 1)칸씩으로 나눈다
  const half = 2 ** (bits - 1) - 1;
  const stepSize = range / half;
  const quantized = original.map((v) => Math.round(v / stepSize) * stepSize);
  const meanError = (original.reduce((sum, v, i) => sum + Math.abs(v - quantized[i]!), 0) / COUNT / range) * 100;
  return {
    bits,
    stepSize,
    levels: 2 * half + 1,
    original,
    quantized,
    range,
    meanError,
    used: new Set(quantized.map((v) => Math.round(v / stepSize))).size,
    relError: (meanError * range) / (original.reduce((sum, v) => sum + Math.abs(v), 0) / COUNT),
    zeros: quantized.filter((v) => v === 0).length,
    sizeGb,
  };
}
