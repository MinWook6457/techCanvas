import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';
import { CATEGORY_IDS } from './lib/categories';

const posts = defineCollection({
  loader: glob({ pattern: '**/*.mdx', base: './src/content/posts' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    date: z.coerce.date(),
    /** src/lib/categories.ts 에 정의된 카테고리 id */
    category: z.enum(CATEGORY_IDS),
    /** 글에 들어간 시각 자료의 종류. 목록 카드에 배지로 표시된다. */
    visuals: z.array(z.enum(['애니메이션', '인터랙티브', '3D'])).default([]),
    /** 목록 카드의 썸네일 그림. src/components/site/PostThumb.astro 참고. */
    thumb: z
      .enum(['network', 'bars', 'surface', 'layers', 'tokens', 'vectors', 'agent', 'tree', 'graph', 'git', 'boot', 'nested', 'threads', 'pipeline', 'dispatch', 'proxy', 'pool', 'nio', 'beans', 'isolation', 'building', 'handshake', 'dns', 'cdn', 'stages', 'bluegreen', 'autoscale', 'cores', 'stream', 'ring', 'bucket', 'limits', 'breaker', 'fit', 'sawtooth', 'podnet'])
      .optional(),
    /** 카테고리보다 잘게 나눈 주제어. 예: [GPU, 배포]. 목록과 태그 페이지에서 쓴다. */
    tags: z.array(z.string()).default([]),
    draft: z.boolean().default(false),
  }),
});

export const collections = { posts };
