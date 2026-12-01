import type { Post } from './posts';
import { withBase } from './url';

/**
 * 태그 이름 → 주소에 쓰는 영문 슬러그 (/tag/<slug>/).
 * 글 머리말의 `tags` 에는 왼쪽의 이름을 그대로 쓴다 (예: tags: [GPU, 배포]).
 * 새 태그를 만들면 여기에 한 줄 추가한다. 태그는 되도록 있는 것을 다시 쓴다.
 */
const TAG_SLUGS: Record<string, string> = {
  // 웹·네트워크
  네트워크: 'network',
  HTTP: 'http',
  DNS: 'dns',
  보안: 'security',
  캐시: 'cache',
  // 인프라·도구
  배포: 'deploy',
  클라우드: 'cloud',
  컨테이너: 'container',
  쿠버네티스: 'kubernetes',
  하드웨어: 'hardware',
  Git: 'git',
  '버전 관리': 'version-control',
  // AI
  GPU: 'gpu',
  LLM: 'llm',
  에이전트: 'agent',
  머신러닝: 'machine-learning',
  벡터: 'vector',
  // Spring·Tomcat
  Spring: 'spring',
  Tomcat: 'tomcat',
  스레드: 'thread',
  '의존성 주입': 'dependency-injection',
  // 데이터베이스·알고리즘
  트랜잭션: 'transaction',
  SQL: 'sql',
  인덱스: 'index',
  알고리즘: 'algorithm',
  자료구조: 'data-structure',
  정렬: 'sorting',
  탐색: 'search',
  그래프: 'graph',
  해시: 'hash',
  동시성: 'concurrency',
  성능: 'performance',
  분산: 'distributed',
};

/**
 * 태그의 슬러그. 위 표에 없는 태그도 빌드가 깨지지 않도록 임시 슬러그를 만들어 준다:
 * 영문·숫자는 그대로 쓰고, 그 밖의 글자는 코드 값으로 바꾼다. (예: '락' → 'tag-b77d')
 * 이 경우 경고를 남기니, 보이면 TAG_SLUGS 에 제대로 된 슬러그를 추가한다.
 */
const warned = new Set<string>();
export function tagSlug(tag: string): string {
  const known = TAG_SLUGS[tag];
  if (known) return known;

  const ascii = tag
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const isAscii = /^[\x20-\x7e]+$/.test(tag) && ascii.length > 0;
  const slug = isAscii
    ? ascii
    : `tag-${Array.from(tag.replace(/\s+/g, ''), (ch) => ch.codePointAt(0)!.toString(16)).join('-')}`;
  if (!warned.has(tag)) {
    warned.add(tag);
    console.warn(`[tags] '${tag}' 의 슬러그가 src/lib/tags.ts 에 없어 '${slug}' 를 임시로 씁니다.`);
  }
  return slug;
}

export const tagUrl = (tag: string) => withBase(`/tag/${tagSlug(tag)}/`);

export interface TagInfo {
  name: string;
  slug: string;
  count: number;
}

/** 글에 실제로 쓰인 태그와 글 수. 글이 많은 태그가 앞에 오고, 같으면 이름순이다. */
export function countByTag(posts: Post[]): TagInfo[] {
  const counts = new Map<string, number>();
  for (const post of posts) {
    for (const tag of new Set(post.data.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  const tags = [...counts].map(([name, count]) => ({ name, slug: tagSlug(name), count }));

  // 서로 다른 태그가 같은 주소를 쓰면 한쪽 페이지가 사라지므로 빌드를 멈춘다
  const bySlug = new Map<string, string>();
  for (const { name, slug } of tags) {
    const other = bySlug.get(slug);
    if (other) throw new Error(`[tags] '${other}' 와 '${name}' 의 슬러그가 '${slug}' 로 겹칩니다. src/lib/tags.ts 를 고쳐 주세요.`);
    bySlug.set(slug, name);
  }
  return tags.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko'));
}

/** 그 태그가 붙은 글만 고른다. */
export function postsWithTag(posts: Post[], tag: string): Post[] {
  return posts.filter((post) => post.data.tags.includes(tag));
}
