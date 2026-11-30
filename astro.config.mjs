import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';

export default defineConfig({
  // GitHub Pages 배포 설정
  site: 'https://minwook6457.github.io',
  base: '/techCanvas',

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
    shikiConfig: {
      // 라이트/다크 두 벌을 함께 내보내고, global.css 에서 data-theme 에 맞춰 고른다.
      themes: { light: 'github-light', dark: 'github-dark' },
    },
  },
});
