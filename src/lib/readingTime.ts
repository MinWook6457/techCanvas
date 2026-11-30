/** 한글 본문을 읽는 속도 (공백을 뺀 글자 수 / 분) */
const CHARS_PER_MINUTE = 600;
/** 그림 하나를 만져 보는 데 드는 시간(분) */
const MINUTES_PER_FIGURE = 1;

/** MDX 원문으로 어림한 읽는 시간(분). 최소 1분. */
export function readingMinutes(body: string | undefined): number {
  const source = body ?? '';
  const figures = (source.match(/<Figure\b/g) ?? []).length;
  const chars = source
    .replace(/^(import|export)\s.*$/gm, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, '').length;
  return Math.max(1, Math.round(chars / CHARS_PER_MINUTE) + figures * MINUTES_PER_FIGURE);
}
