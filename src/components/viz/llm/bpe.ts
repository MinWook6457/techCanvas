/**
 * 장난감 BPE(바이트 쌍 인코딩). 글자에서 시작해 "가장 자주 붙어 나오는 두 조각"을
 * 하나로 합치는 일을 되풀이한다. 실제 토크나이저의 학습도 같은 원리다.
 */

/** 단어의 시작을 나타내는 표시. 띄어쓰기를 조각 안에 담아 두는 용도다. */
export const WORD_START = '▁';

export interface Frame {
  /** 단어마다의 조각 목록 */
  words: string[][];
  /** 이 단계에서 합친 쌍. 첫 프레임(글자 상태)에는 없다. */
  merged?: { left: string; right: string; count: number };
  /** 지금까지 만들어진 조각의 종류 수 */
  vocab: number;
  /** 글 전체의 조각 수 */
  tokens: number;
}

export const DEFAULT_TEXT = 'low low low lower lower lowest newer newer newest wider';
export const MAX_MERGES = 24;

function snapshot(words: string[][], seen: Set<string>, merged?: Frame['merged']): Frame {
  for (const w of words) for (const t of w) seen.add(t);
  return {
    words: words.map((w) => [...w]),
    merged,
    vocab: seen.size,
    tokens: words.reduce((n, w) => n + w.length, 0),
  };
}

/** 가장 자주 나오는 이웃 쌍. 횟수가 같으면 글에서 먼저 나온 쌍을 고른다. */
function bestPair(words: string[][]): { left: string; right: string; count: number } | null {
  const counts = new Map<string, { left: string; right: string; count: number }>();
  for (const w of words) {
    for (let i = 0; i + 1 < w.length; i++) {
      const key = `${w[i]}\u0000${w[i + 1]}`;
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { left: w[i]!, right: w[i + 1]!, count: 1 });
    }
  }
  let best: { left: string; right: string; count: number } | null = null;
  for (const entry of counts.values()) if (!best || entry.count > best.count) best = entry;
  return best && best.count >= 2 ? best : null;
}

/** 글자 상태에서 시작해, 더 합칠 쌍이 없을 때까지(최대 MAX_MERGES 번) 합쳐 가는 과정 전체 */
export function buildFrames(text: string): Frame[] {
  let words = text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 16)
    .map((word) => [WORD_START + [...word][0]!, ...[...word].slice(1)]);

  const seen = new Set<string>();
  const frames: Frame[] = [snapshot(words, seen)];

  for (let step = 0; step < MAX_MERGES; step++) {
    const pair = bestPair(words);
    if (!pair) break;
    const joined = pair.left + pair.right;
    words = words.map((w) => {
      const out: string[] = [];
      for (let i = 0; i < w.length; i++) {
        if (i + 1 < w.length && w[i] === pair.left && w[i + 1] === pair.right) {
          out.push(joined);
          i++;
        } else {
          out.push(w[i]!);
        }
      }
      return out;
    });
    frames.push(snapshot(words, seen, pair));
  }
  return frames;
}
