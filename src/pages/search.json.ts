import type { APIRoute } from 'astro';
import { categoryOf } from '../lib/categories';
import { formatDate } from '../lib/format';
import { getPosts } from '../lib/posts';
import { withBase } from '../lib/url';

/**
 * 검색용 색인. 빌드할 때 한 번 만들어지고, 검색창을 처음 열 때 브라우저가 받아 간다.
 * 글이 수백 편으로 늘어 파일이 무거워지면 그때 Pagefind 같은 도구로 바꾸면 된다.
 */
export interface SearchEntry {
  url: string;
  title: string;
  description: string;
  category: string;
  /** 글 머리말의 태그 이름 */
  tags: string[];
  date: string;
  /** 마크다운 문법과 컴포넌트 태그를 걷어 낸 본문 */
  body: string;
}

const stripTags = (s: string) => s.replace(/<\/?[A-Za-z][^>]*>/g, ' ');

/** MDX 원문에서 사람이 읽는 글자만 남긴다. 코드 안의 `<`, `>` 는 건드리지 않는다. */
export function toPlainText(mdx: string): string {
  return mdx
    .split(/^```.*$/m)
    .map((part, i) => {
      if (i % 2 === 1) return part; // 코드 블록 안쪽
      return part
        .replace(/^(import|export)\s.*$/gm, '')
        .replace(/<Figure[^>]*?caption="([^"]*)"[^>]*>/g, ' $1 ')
        .split(/(`[^`\n]+`)/)
        .map((seg, j) => (j % 2 === 1 ? seg.slice(1, -1) : stripTags(seg)))
        .join('')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, ' ') // 표의 구분선
        .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
        .replace(/\*\*/g, '')
        .replace(/\|/g, ' ');
    })
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const GET: APIRoute = async () => {
  const posts = await getPosts();
  const entries: SearchEntry[] = posts.map((post) => ({
    url: withBase(`/posts/${post.id}/`),
    title: post.data.title,
    description: post.data.description,
    category: categoryOf(post.data.category).name,
    tags: post.data.tags,
    date: formatDate(post.data.date),
    body: toPlainText(post.body ?? ''),
  }));
  return new Response(JSON.stringify(entries), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
