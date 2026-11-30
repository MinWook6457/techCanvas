/**
 * 손으로 만든 아주 작은 "언어 모델".
 * 진짜 LLM 이 아니라, 다음 토큰을 확률로 고른다는 원리를 보여 주기 위한 확률표다.
 * 상태(지금까지의 문맥)마다 후보 토큰과 점수(logit)가 있고, 고른 토큰에 따라 다음 상태로 간다.
 */

export interface Candidate {
  token: string;
  /** 모델이 매긴 점수. 클수록 그럴듯하다고 본 것 */
  logit: number;
  next: string;
}

export const PROMPT = ['오늘', '점심은'];
export const START = 'start';
export const DONE = 'done';

const c = (token: string, logit: number, next: string): Candidate => ({ token, logit, next });

export const MODEL: Record<string, Candidate[]> = {
  start: [
    c('김치찌개를', 2.4, 'food'),
    c('뭘', 1.8, 'what'),
    c('회사', 1.2, 'office'),
    c('간단하게', 1.0, 'simple'),
    c('달에서', -1.6, 'moon'),
  ],
  food: [
    c('먹었다', 2.6, 'end'),
    c('먹을까', 1.7, 'ask'),
    c('끓였다', 0.9, 'end'),
    c('추천합니다', 0.1, 'end'),
    c('연주했다', -2.2, 'end'),
  ],
  what: [
    c('먹지', 2.4, 'ask'),
    c('먹을까', 2.2, 'ask'),
    c('시킬까', 0.9, 'ask'),
    c('드셨나요', 0.6, 'ask'),
    c('발명할까', -2.2, 'ask'),
  ],
  office: [
    c('근처에서', 2.3, 'place'),
    c('식당에서', 2.0, 'place'),
    c('사람들과', 0.8, 'place'),
    c('옥상에서', 0.2, 'place'),
    c('금고에서', -2.0, 'place'),
  ],
  place: [
    c('먹었다', 2.5, 'end'),
    c('해결했다', 1.4, 'end'),
    c('먹을까', 1.1, 'ask'),
    c('때웠다', 0.7, 'end'),
    c('춤췄다', -2.0, 'end'),
  ],
  simple: [
    c('먹었다', 2.3, 'end'),
    c('때웠다', 2.0, 'end'),
    c('해결했다', 1.1, 'end'),
    c('먹을까', 0.7, 'ask'),
    c('증발했다', -2.2, 'end'),
  ],
  moon: [
    c('먹었다', 1.6, 'end'),
    c('배달시켰다', 1.2, 'end'),
    c('구했다', 0.6, 'end'),
    c('기다린다', 0.3, 'end'),
    c('노래했다', -0.8, 'end'),
  ],
  end: [c('.', 3.5, DONE), c('!', 0.8, DONE), c('…', 0.2, DONE)],
  ask: [c('?', 3.5, DONE), c('…', 0.4, DONE), c('.', -0.5, DONE)],
};

/**
 * 점수를 확률로 바꾼다 (softmax). 온도가 낮을수록 1등에 몰리고, 높을수록 고르게 퍼진다.
 * 온도 0 은 "항상 1등만" 이다.
 */
export function distribution(candidates: Candidate[], temperature: number): number[] {
  if (temperature < 0.05) {
    const best = candidates.reduce((bi, cand, i) => (cand.logit > candidates[bi]!.logit ? i : bi), 0);
    return candidates.map((_, i) => (i === best ? 1 : 0));
  }
  const scaled = candidates.map((cand) => cand.logit / temperature);
  const max = Math.max(...scaled);
  const weights = scaled.map((v) => Math.exp(v - max));
  const sum = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / sum);
}

/* ------------------------------------------------------------------ */
/* 어텐션 예시                                                          */
/* ------------------------------------------------------------------ */

export type Ending = 'tired' | 'wide';

export const ENDINGS: Record<Ending, { word: string; label: string; refersTo: string }> = {
  tired: { word: '피곤했기', label: '…너무 피곤했기 때문이다', refersTo: '동물은' },
  wide: { word: '넓었기', label: '…너무 넓었기 때문이다', refersTo: '길을' },
};

/** 바뀌는 단어의 자리 */
export const SWAP_INDEX = 6;

export function sentence(ending: Ending): string[] {
  return ['동물은', '길을', '건너지', '않았다', '.', '너무', ENDINGS[ending].word, '때문이다'];
}

/**
 * 토큰 i 가 토큰 j 를 얼마나 참고하는지의 비율 (행마다 합이 1).
 * 가까운 토큰일수록 조금 더 보고, 의미상 연결된 쌍에는 가산점을 준 "예시 값"이다.
 * 실제 LLM 처럼 자기보다 뒤에 오는 토큰은 볼 수 없다.
 */
export function attention(ending: Ending): number[][] {
  const n = sentence(ending).length;
  const boosts: Record<string, number> = {
    '2>1': 1.6, // 건너지 → 길을
    '2>0': 1.4, // 건너지 → 동물은
    '3>2': 1.2, // 않았다 → 건너지
    '7>3': 2.0, // 때문이다 → 않았다 (이유와 결과)
    '7>6': 1.0,
    // 핵심: 같은 자리의 단어가 바뀌면 가리키는 대상이 바뀐다
    '6>0': ending === 'tired' ? 4.2 : 0.8,
    '6>1': ending === 'tired' ? 0.8 : 4.2,
  };

  return Array.from({ length: n }, (_, i) => {
    const scores = Array.from({ length: n }, (_, j) => {
      if (j > i) return -Infinity;
      let s = -0.55 * (i - j);
      if (i === j) s += 0.3;
      if (j === 4) s -= 1.5; // 마침표는 별로 참고하지 않는다
      return s + (boosts[`${i}>${j}`] ?? 0);
    });
    const weights = scores.map((s) => Math.exp(s));
    const sum = weights.reduce((a, b) => a + b, 0);
    return weights.map((w) => w / sum);
  });
}
