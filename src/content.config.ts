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
      .enum(['network', 'bars', 'surface', 'layers', 'tokens', 'vectors', 'agent', 'tree', 'graph', 'git', 'boot', 'nested', 'threads', 'pipeline', 'dispatch', 'proxy', 'pool', 'nio', 'beans', 'isolation'])
      .optional(),
    draft: z.boolean().default(false),
  }),
});

export const collections = { posts };
