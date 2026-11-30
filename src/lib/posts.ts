import { getCollection, type CollectionEntry } from 'astro:content';
import { CATEGORIES, categoryUrl, type CategoryId } from './categories';
import { tagUrl } from './tags';
import { withBase } from './url';

/** 목록 한 쪽에 보여 줄 글 수. 2열 카드 4줄. */
export const PAGE_SIZE = 8;

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / PAGE_SIZE));
}

/** 목록을 무엇으로 거르는지. 없으면 전체 글, 문자열이면 카테고리 id, { tag } 면 태그 이름이다. */
export type ListScope = CategoryId | { tag: string } | undefined;

/**
 * 글 목록의 주소. 1쪽은 홈(또는 카테고리·태그 첫 화면)이고 2쪽부터 /page/2/ 가 붙는다.
 * 홈 1쪽은 소개 영역을 건너뛰도록 #posts 로 보낸다.
 */
export function listUrl(scope?: ListScope, page = 1): string {
  if (!scope) return page === 1 ? withBase('/#posts') : withBase(`/page/${page}/`);
  const first = typeof scope === 'string' ? categoryUrl(scope) : tagUrl(scope.tag);
  return page === 1 ? first : `${first}page/${page}/`;
}

/** 2쪽부터의 쪽 번호. getStaticPaths 에서 쓴다 (1쪽은 따로 있는 페이지가 맡는다). */
export function laterPages(total: number): number[] {
  return Array.from({ length: pageCount(total) - 1 }, (_, i) => i + 2);
}

export type Post = CollectionEntry<'posts'>;

/** 공개된 글 전체. 최신 글이 앞에 온다. */
export async function getPosts(): Promise<Post[]> {
  const posts = await getCollection('posts', ({ data }) => !data.draft);
  return posts.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

/** 카테고리별 글 수. 글이 하나도 없는 카테고리는 탭에서 빼는 데 쓴다. */
export function countByCategory(posts: Post[]): Map<CategoryId, number> {
  const counts = new Map<CategoryId, number>(CATEGORIES.map((c) => [c.id, 0]));
  for (const post of posts) counts.set(post.data.category, (counts.get(post.data.category) ?? 0) + 1);
  return counts;
}
