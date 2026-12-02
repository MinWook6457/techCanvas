import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';

// GitHub Pages 에서는 사이트가 https://minwook6457.github.io/techCanvas/ 아래에 놓인다.
const BASE = '/techCanvas';

/**
 * 글 본문 마크다운의 내부 링크 [글자](/posts/…) 앞에 BASE 를 붙인다.
 * 덕분에 글을 쓸 때는 배포 경로를 신경 쓰지 않고 '/posts/…' 로 적으면 된다.
 * (컴포넌트에서 만드는 링크는 src/lib/url.ts 의 withBase() 를 쓴다.)
 */
function rehypeBaseLinks() {
  return (tree) => {
    const visit = (node) => {
      if (node.type === 'element' && node.tagName === 'a') {
        const href = node.properties?.href;
        if (typeof href === 'string' && href.startsWith('/') && !href.startsWith('//') && !href.startsWith(`${BASE}/`)) {
          node.properties.href = BASE + href;
        }
      }
      node.children?.forEach(visit);
    };
    visit(tree);
  };
}

/**
 * 글 본문을 그림(<Figure>) 단위의 구간으로 묶는다. "나란히 보기"에서 글은 왼쪽, 그림은 오른쪽에 고정하려고 쓴다.
 *
 *   <div class="fig-sec">
 *     <div class="fig-sec__lead">첫 그림 앞의 도입부 (첫 구간에만)</div>
 *     <div class="fig-sec__fig"><Figure …/></div>
 *     <div class="fig-sec__text">다음 그림 전까지의 글</div>
 *   </div>
 *
 * 위아래 보기에서는 묶음 상자가 display: contents 라서 지금과 똑같이 보인다 (global.css).
 * 글 MDX 는 고치지 않는다. 그림이 없는 글은 손대지 않는다.
 */
function rehypeFigureSections() {
  const isFigure = (node) => node.type === 'mdxJsxFlowElement' && node.name === 'Figure';
  const isBlank = (node) => node.type === 'text' && !node.value.trim();
  const box = (className, children) => ({ type: 'element', tagName: 'div', properties: { className }, children });

  return (tree) => {
    const kids = tree.children;
    const first = kids.findIndex(isFigure);
    if (first < 0) return;

    // import 같은 ESM 노드는 맨 위에 그대로 둔다
    const head = kids.slice(0, first).filter((n) => n.type === 'mdxjsEsm');
    const segments = [];
    let lead = kids.slice(0, first).filter((n) => n.type !== 'mdxjsEsm');
    let i = first;
    while (i < kids.length) {
      const figure = kids[i++];
      const text = [];
      while (i < kids.length && !isFigure(kids[i])) text.push(kids[i++]);
      segments.push({ lead, figure, text });
      lead = [];
    }

    // 다음 그림 바로 앞의 소제목부터는 그 그림과 같은 구간에 둔다 (소제목과 그림이 떨어지지 않게).
    // 옮기고 나면 앞 구간의 글이 하나도 남지 않는 경우에는 옮기지 않는다.
    for (let k = 0; k + 1 < segments.length; k++) {
      const text = segments[k].text;
      const firstContent = text.findIndex((n) => !isBlank(n));
      let cut = -1;
      text.forEach((n, j) => {
        if (n.type === 'element' && /^h[23]$/.test(n.tagName)) cut = j;
      });
      if (cut > firstContent) segments[k + 1].lead = text.splice(cut);
    }

    const out = [...head];
    for (const s of segments) {
      const hasLead = s.lead.some((n) => !isBlank(n));
      const hasText = s.text.some((n) => !isBlank(n));
      const children = [];
      if (hasLead) children.push(box(['fig-sec__lead'], s.lead));
      children.push(box(['fig-sec__fig'], [s.figure]));
      if (hasText) children.push(box(['fig-sec__text'], s.text));
      out.push(box(hasLead || hasText ? ['fig-sec'] : ['fig-sec', 'fig-sec--solo'], children));
    }
    tree.children = out;
  };
}

export default defineConfig({
  // GitHub Pages 배포 설정
  site: 'https://minwook6457.github.io',
  base: BASE,

  // sitemap 은 빌드할 때 dist/sitemap-index.xml 을 만든다 (public/robots.txt 가 이 주소를 가리킨다).
  integrations: [mdx(), react(), sitemap()],

  // 화면 아래 떠 있는 개발 도구 막대가 그림을 가려서 꺼 둔다.
  devToolbar: { enabled: false },

  vite: {
    // 링크 미리보기 그림을 굽는 resvg 는 네이티브 모듈(.node)이라 묶지 않고 그대로 불러 쓴다.
    ssr: { external: ['@resvg/resvg-js'] },
    optimizeDeps: { exclude: ['@resvg/resvg-js'] },
    build: {
      // three.js 묶음(약 1MB)은 3D 그림이 화면에 들어올 때만 따로 내려받으므로 경고 기준을 올려 둔다.
      chunkSizeWarningLimit: 1100,
    },
  },

  markdown: {
    rehypePlugins: [rehypeBaseLinks, rehypeFigureSections],
    shikiConfig: {
      // 라이트/다크 두 벌을 함께 내보내고, global.css 에서 data-theme 에 맞춰 고른다.
      themes: { light: 'github-light', dark: 'github-dark' },
    },
  },
});
