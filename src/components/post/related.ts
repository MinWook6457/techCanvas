import type { Post } from '../../lib/posts';
import { SERIES } from '../../lib/series';

/** 점수 기준. 본문에서 직접 가리키는 글을 가장 높게 친다. */
const SCORE = {
  linksTo: 4, // 이 글이 본문에서 링크한 글
  linkedFrom: 3, // 이 글을 링크한 글
  sharedTag: 2, // 겹치는 태그 하나당
  sameCategory: 1,
  /** 같은 시리즈의 글은 위쪽 시리즈 상자에 이미 다 나오므로 뒤로 미룬다 */
  sameSeries: -4,
};

/** 본문 원문(MDX)에서 `/posts/<slug>/` 꼴의 내부 링크가 가리키는 글 id 를 모은다. */
export function linkedSlugs(body: string | undefined): Set<string> {
  const found = new Set<string>();
  for (const m of (body ?? '').matchAll(/\/posts\/([a-z0-9][a-z0-9-]*)/g)) found.add(m[1]);
  return found;
}

const normalizeTag = (tag: string) => tag.trim().toLowerCase();

/**
 * 관련 글을 고른다. 링크 → 역링크 → 태그 → 카테고리 순으로 점수를 주고,
 * 점수가 같으면 최신 글을 앞에 둔다. `exclude` 에는 이미 이전/다음 글로 보여 준 글의 id 를 넣는다.
 * 점수가 0인 글도 뒤에 붙으므로 글이 충분하면 항상 `limit` 개가 나온다.
 */
export function relatedPosts(post: Post, all: readonly Post[], exclude: readonly string[] = [], limit = 3): Post[] {
  const skip = new Set([post.id, ...exclude]);
  const outgoing = linkedSlugs(post.body);
  const tags = new Set(post.data.tags.map(normalizeTag));
  const series = SERIES.find((s) => s.slugs.includes(post.id));

  return all
    .filter((other) => !skip.has(other.id))
    .map((other) => {
      let score = 0;
      if (outgoing.has(other.id)) score += SCORE.linksTo;
      if (linkedSlugs(other.body).has(post.id)) score += SCORE.linkedFrom;
      score += other.data.tags.filter((t) => tags.has(normalizeTag(t))).length * SCORE.sharedTag;
      if (other.data.category === post.data.category) score += SCORE.sameCategory;
      if (series?.slugs.includes(other.id)) score += SCORE.sameSeries;
      return { other, score };
    })
    .sort((a, b) => b.score - a.score || b.other.data.date.valueOf() - a.other.data.date.valueOf())
    .slice(0, limit)
    .map(({ other }) => other);
}
