/**
 * LLM 요청 하나의 응답 시간을 세 구간으로 나눠 계산한다. 화면과 무관한 순수 계산만 둔다.
 *
 *   대기 → 입력 읽기 → 출력 생성
 *
 * 숫자는 모두 감을 잡기 위한 예시다. 글 본문의 예(입력 1,200토큰, 첫 토큰 0.6초,
 * 초당 70토큰, 출력 350토큰이면 약 5.6초)가 그대로 나오도록 맞췄다.
 */

export interface Params {
  /** 입력 토큰 수 */
  input: number;
  /** 출력 토큰 수 */
  output: number;
  /** 출력이 나오는 속도(초당 토큰) */
  tps: number;
  /** 대기열에서 기다리는 시간(초) */
  queue: number;
  /** 스트리밍으로 받는가 */
  streaming: boolean;
  /** 입력 앞부분의 계산 결과를 재사용하는가 (프롬프트 캐싱) */
  cache: boolean;
}

export const DEFAULTS: Params = { input: 1200, output: 350, tps: 70, queue: 0.3, streaming: true, cache: false };

/** 입력은 한꺼번에 읽으므로 출력보다 훨씬 빠르다: 1초에 읽는 입력 토큰 수 */
export const READ_TPS = 4000;
/** 캐싱을 켰을 때, 입력 가운데 지난 요청과 똑같아서 재사용되는 앞부분의 비율 */
export const CACHED_SHARE = 0.8;
/** 재사용되는 부분을 불러오는 데 드는 시간은 새로 읽을 때의 몇 분의 일인가 */
export const CACHED_COST = 0.1;

export interface Timeline {
  /** 대기 */
  queue: number;
  /** 입력 읽기 */
  read: number;
  /** 출력 생성 */
  generate: number;
  /** 첫 토큰까지의 시간 = 대기 + 입력 읽기 */
  ttft: number;
  /** 전체 시간 = 첫 토큰까지의 시간 + 출력 토큰 수 ÷ 초당 토큰 수 */
  total: number;
  /** 사용자가 화면에서 첫 글자를 보는 때. 스트리밍이면 첫 토큰, 아니면 답 전체가 끝난 때. */
  firstSeen: number;
}

export function timeline(p: Params): Timeline {
  const share = p.cache ? CACHED_SHARE : 0;
  const read = (p.input * (1 - share) + p.input * share * CACHED_COST) / READ_TPS;
  const generate = p.output / p.tps;
  const ttft = p.queue + read;
  const total = ttft + generate;
  return { queue: p.queue, read, generate, ttft, total, firstSeen: p.streaming ? ttft : total };
}

/** 요청을 보낸 뒤 elapsed 초가 지났을 때 서버가 만들어 낸 출력 토큰 수 */
export function generatedTokens(p: Params, elapsed: number): number {
  const t = timeline(p);
  if (elapsed <= t.ttft) return 0;
  return Math.min(p.output, Math.floor((elapsed - t.ttft) * p.tps + 1e-9));
}

/** 같은 순간 사용자 화면에 보이는 토큰 수. 스트리밍이 아니면 끝날 때까지 0 이다. */
export function visibleTokens(p: Params, elapsed: number): number {
  if (p.streaming) return generatedTokens(p, elapsed);
  return elapsed >= timeline(p).total - 1e-9 ? p.output : 0;
}
