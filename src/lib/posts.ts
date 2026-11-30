import { getCollection, type CollectionEntry } from 'astro:content';
import { CATEGORIES, type CategoryId } from './categories';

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
