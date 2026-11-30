import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';
import { OG_HEIGHT, OG_WIDTH, SITE_TAGLINE } from './seo';

/**
 * 링크 미리보기 그림(1200x630 PNG)을 빌드할 때 그린다.
 * satori 가 글자를 전부 도형(path)으로 바꿔 SVG 를 만들고, resvg 가 그것을 PNG 로 굽는다.
 * 글꼴은 npm 패키지 pretendard 에 든 OTF 파일을 직접 읽어 쓰므로,
 * 한글 글꼴이 없는 빌드 서버(GitHub Actions ubuntu)에서도 한글이 깨지지 않는다.
 */

// 색은 src/styles/global.css 의 라이트 테마 토큰과 같은 값이다. 그쪽을 바꾸면 여기도 함께 바꾼다.
const C = {
  page: '#f9f9f7',
  surface: '#fcfcfb',
  ink: '#0b0b0b',
  ink2: '#52514e',
  ink3: '#898781',
  line: '#e1e0d9',
  dot: '#dddcd5',
  accent: '#2a78d6',
  accentInk: '#1c5cab',
  accentWash: '#e6f0fc',
  orange: '#eb6834',
};

// public/favicon.svg 와 같은 그림. 로고를 고치면 여기도 함께 고친다.
const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7.5" fill="${C.accent}"/><path d="M23.5 8 H12 a4 4 0 0 0 -4 4 V20 a4 4 0 0 0 4 4 H23.5" fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M16.5 11.5 V18 a2.6 2.6 0 0 0 2.6 2.6 H20.5" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M13 14.2 H20.5" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round"/><circle cx="24.6" cy="16" r="2.4" fill="${C.orange}"/></svg>`;
const LOGO_SRC = `data:image/svg+xml;base64,${Buffer.from(LOGO_SVG).toString('base64')}`;

const PAD_X = 80;
const PAD_TOP = 64;
const PAD_BOTTOM = 60;

const FONT_DIR = path.join(process.cwd(), 'node_modules', 'pretendard', 'dist', 'public', 'static');
const FONT_FILES = [
  { file: 'Pretendard-Regular.otf', weight: 400 },
  { file: 'Pretendard-SemiBold.otf', weight: 600 },
  { file: 'Pretendard-ExtraBold.otf', weight: 800 },
] as const;

// 글꼴 파일은 한 벌이 1.5MB 쯤이라, 처음 한 번만 읽고 모든 그림이 나눠 쓴다.
let fontsPromise: Promise<{ name: string; data: Buffer; weight: 400 | 600 | 800; style: 'normal' }[]> | undefined;

function loadFonts() {
  fontsPromise ??= Promise.all(
    FONT_FILES.map(async ({ file, weight }) => ({
      name: 'Pretendard',
      data: await readFile(path.join(FONT_DIR, file)),
      weight,
      style: 'normal' as const,
    })),
  );
  return fontsPromise;
}

// satori 는 JSX 대신 { type, props } 모양의 객체도 받는다. 그 객체를 짧게 만드는 도우미.
type Node = { type: string; props: Record<string, unknown> };
type Child = Node | string | false | undefined;

function h(type: string, style: Record<string, unknown>, ...children: Child[]): Node {
  const kids = children.filter(Boolean);
  return { type, props: { style, children: kids.length === 1 ? kids[0] : kids } };
}

/** 제목이 길수록 글자를 줄여, 긴 제목도 네 줄 안에 들어오게 한다. */
function titleSize(title: string): number {
  const n = [...title].length;
  if (n <= 14) return 84;
  if (n <= 26) return 72;
  if (n <= 42) return 62;
  if (n <= 60) return 54;
  return 46;
}

export interface OgImageInput {
  /** 크게 보여 줄 제목 */
  title: string;
  /** 제목 위 꼬리표. 글이면 카테고리 이름 */
  label?: string;
}

export async function renderOgImage({ title, label }: OgImageInput): Promise<Uint8Array> {
  const fonts = await loadFonts();

  const tree = h(
    'div',
    {
      // satori 는 안쪽 여백을 크기에 더하므로(content-box), 여백을 뺀 크기를 적는다.
      width: OG_WIDTH - PAD_X * 2,
      height: OG_HEIGHT - PAD_TOP - PAD_BOTTOM,
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      padding: `${PAD_TOP}px ${PAD_X}px ${PAD_BOTTOM}px`,
      backgroundColor: C.page,
      // 사이트 배경과 같은 점 무늬
      backgroundImage: `radial-gradient(circle at center, ${C.dot} 9%, transparent 10%)`,
      backgroundSize: '32px 32px',
      fontFamily: 'Pretendard',
      color: C.ink,
    },
    // 위: 로고와 워드마크
    h(
      'div',
      { display: 'flex', alignItems: 'center' },
      { type: 'img', props: { src: LOGO_SRC, width: 60, height: 60 } },
      h(
        'div',
        { display: 'flex', marginLeft: 20, fontSize: 40, letterSpacing: '-0.02em' },
        h('span', { fontWeight: 400, color: C.ink2 }, 'tech'),
        h('span', { fontWeight: 800, color: C.ink }, 'Canvas'),
      ),
    ),
    // 가운데: 카테고리와 제목
    h(
      'div',
      { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', width: '100%' },
      label &&
        h(
          'div',
          {
            display: 'flex',
            padding: '10px 24px',
            marginBottom: 28,
            borderRadius: 999,
            backgroundColor: C.accentWash,
            color: C.accentInk,
            fontSize: 30,
            fontWeight: 600,
          },
          label,
        ),
      h(
        'div',
        {
          display: 'block',
          width: '100%',
          fontSize: titleSize(title),
          fontWeight: 800,
          lineHeight: 1.28,
          letterSpacing: '-0.025em',
          // 한글은 어절 단위로 줄을 바꾸고, 그래도 넘치는 긴 낱말만 중간에서 끊는다.
          wordBreak: 'keep-all',
          overflowWrap: 'anywhere',
          lineClamp: 4,
        },
        title,
      ),
    ),
    // 아래: 한 줄 소개와 강조색 막대
    h(
      'div',
      { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
      h('div', { display: 'flex', fontSize: 28, fontWeight: 400, color: C.ink3 }, SITE_TAGLINE),
      h(
        'div',
        { display: 'flex', alignItems: 'center' },
        h('div', { width: 96, height: 10, borderRadius: 5, backgroundColor: C.accent }),
        h('div', { width: 10, height: 10, marginLeft: 10, borderRadius: 5, backgroundColor: C.orange }),
      ),
    ),
  );

  const svg = await satori(tree as unknown as Parameters<typeof satori>[0], {
    width: OG_WIDTH,
    height: OG_HEIGHT,
    fonts,
  });

  // 글자는 이미 도형이 되어 있으므로 시스템 글꼴을 찾아볼 필요가 없다.
  const png = new Resvg(svg, {
    fitTo: { mode: 'width', value: OG_WIDTH },
    font: { loadSystemFonts: false },
  })
    .render()
    .asPng();
  return new Uint8Array(png);
}

export function pngResponse(png: Uint8Array): Response {
  return new Response(png as unknown as BodyInit, {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' },
  });
}
