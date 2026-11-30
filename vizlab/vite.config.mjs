// 그림 컴포넌트 하나만 띄워 보는 미리보기 서버. `npm run viz` 로 실행한다.
// 사이트(astro dev)와 별개로 돌아서, 다른 글이 깨져 있어도 영향을 받지 않는다.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const here = fileURLToPath(new URL('.', import.meta.url));
const project = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig({
  root: here,
  plugins: [react()],
  resolve: { alias: { '@': `${project}src` } },
  // astro 가 쓰는 node_modules/.vite 와 겹치지 않게 따로 둔다.
  cacheDir: `${project}node_modules/.vite-vizlab`,
  server: {
    port: 4399,
    // 이미 누가 띄워 두었으면 새로 띄우지 않고 실패한다. 그때는 떠 있는 서버를 그대로 쓴다.
    strictPort: true,
    fs: { allow: [project] },
  },
});
