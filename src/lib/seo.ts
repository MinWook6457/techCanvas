import { withBase } from './url';

/**
 * 검색 엔진과 링크 미리보기(카카오톡, 슬랙, X 등)에 쓰는 값들.
 * 이런 곳에서는 상대 주소를 못 읽으므로 전부 'https://…' 로 시작하는 절대 주소로 만든다.
 */
export const SITE_NAME = 'techCanvas';
export const SITE_TAGLINE = '눈으로 이해하는 기술';
export const SITE_DESCRIPTION = '기술 개념을 애니메이션, 인터랙티브 그림, 3D로 풀어 설명하는 블로그';

/** 링크 미리보기 그림의 크기. 대부분의 서비스가 권장하는 1200x630. */
export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

/** astro.config.mjs 의 site. 끝의 '/' 는 뗀다. */
const ORIGIN = (import.meta.env.SITE ?? 'http://localhost:4321').replace(/\/$/, '');

/** 배포 경로(base)가 이미 붙은 경로를 절대 주소로 바꾼다. 예: /techCanvas/posts/a/ */
export function absoluteFromPathname(pathname: string): string {
  return ORIGIN + (pathname.startsWith('/') ? pathname : `/${pathname}`);
}

/** 사이트 안쪽 경로('/posts/a/')에 배포 경로를 붙이고 절대 주소로 바꾼다. */
export function absoluteUrl(path: string): string {
  return absoluteFromPathname(withBase(path));
}

/**
 * 지금 화면의 대표 주소(canonical).
 * 쿼리와 해시는 버리고, 끝에 '/' 를 붙여 GitHub Pages 가 실제로 내주는 주소와 맞춘다.
 * 목록의 2쪽(/page/2/)도 자기 자신이 대표 주소다.
 */
export function canonicalUrl(pathname: string): string {
  const clean = pathname.replace(/index\.html$/, '');
  const lastPart = clean.slice(clean.lastIndexOf('/') + 1);
  const needsSlash = !clean.endsWith('/') && !lastPart.includes('.');
  return absoluteFromPathname(needsSlash ? `${clean}/` : clean);
}

/**
 * 주소가 글 화면(<base>/posts/<slug>/)이면 그 글의 id 를 돌려준다. 아니면 undefined.
 * 글 페이지 파일을 고치지 않고도 레이아웃이 글 화면인지 알아내려고 쓴다.
 */
export function postIdFromPathname(pathname: string): string | undefined {
  const prefix = withBase('/posts/');
  if (!pathname.startsWith(prefix)) return undefined;
  const rest = pathname
    .slice(prefix.length)
    .replace(/index\.html$/, '')
    .replace(/\/$/, '');
  if (!rest) return undefined;
  try {
    return decodeURIComponent(rest);
  } catch {
    return rest;
  }
}

/** 배포 경로를 뺀 홈 화면인지. */
export function isHomePathname(pathname: string): boolean {
  return pathname.replace(/index\.html$/, '').replace(/\/$/, '') === withBase('/').replace(/\/$/, '');
}

/** 글 하나의 링크 미리보기 그림 주소. src/pages/og/[...slug].png.ts 가 만든다. */
export function ogImageUrl(postId?: string): string {
  return absoluteUrl(postId ? `/og/${postId}.png` : '/og/default.png');
}

/** JSON-LD 를 <script> 안에 안전하게 넣을 수 있는 글자열로 바꾼다. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
