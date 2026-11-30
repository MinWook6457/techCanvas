/**
 * 사이트 안쪽 주소에 배포 경로(astro.config.mjs 의 base, 예: /techCanvas)를 붙인다.
 * 컴포넌트에서 내부 링크를 만들 때는 '/posts/…' 를 그대로 쓰지 말고 이 함수를 거친다.
 * (글 본문 마크다운의 '/posts/…' 링크는 astro.config.mjs 의 rehype 플러그인이 대신 붙여 준다.)
 */
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

export function withBase(path: string): string {
  return BASE + (path.startsWith('/') ? path : `/${path}`);
}
