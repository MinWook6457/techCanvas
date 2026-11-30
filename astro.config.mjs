import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';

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

export default defineConfig({
  // GitHub Pages 배포 설정
  site: 'https://minwook6457.github.io',
  base: BASE,

  integrations: [mdx(), react()],

  // 화면 아래 떠 있는 개발 도구 막대가 그림을 가려서 꺼 둔다.
  devToolbar: { enabled: false },

  vite: {
    build: {
      // three.js 묶음(약 1MB)은 3D 그림이 화면에 들어올 때만 따로 내려받으므로 경고 기준을 올려 둔다.
      chunkSizeWarningLimit: 1100,
    },
  },

  markdown: {
    rehypePlugins: [rehypeBaseLinks],
    shikiConfig: {
      // 라이트/다크 두 벌을 함께 내보내고, global.css 에서 data-theme 에 맞춰 고른다.
      themes: { light: 'github-light', dark: 'github-dark' },
    },
  },
});
