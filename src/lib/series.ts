/**
 * 시리즈(연재). 글 머리말에 적지 않고 여기서 한꺼번에 관리한다.
 * `slugs` 에 글 파일 이름(확장자 제외)을 읽는 순서대로 적는다.
 * 글 하나는 시리즈 하나에만 넣는다. 어디에도 없는 글은 시리즈 없이 나온다.
 */
export interface Series {
  id: string;
  title: string;
  slugs: readonly string[];
}

export const SERIES: readonly Series[] = [
  {
    id: 'kubernetes',
    title: '쿠버네티스',
    slugs: ['kubernetes-reconcile-loop', 'kubernetes-scheduler', 'kubernetes-service-ingress'],
  },
  {
    id: 'spring-tomcat',
    title: 'Spring·Tomcat',
    slugs: [
      'spring-boot-embedded-tomcat',
      'tomcat-request-path',
      'tomcat-thread-pool',
      'filter-vs-interceptor',
      'dispatcher-servlet-internals',
      'spring-transactional-proxy',
      'connection-pool-exhaustion',
      'tomcat-nio-connector',
      'spring-bean-lifecycle',
    ],
  },
  {
    id: 'network',
    title: '네트워크',
    slugs: [
      'what-happens-when-you-type-a-url',
      'how-dns-resolves',
      'tls-handshake',
      'how-cdn-works',
      'building-network',
      'vpc-and-subnets',
    ],
  },
  {
    id: 'deploy-ops',
    title: '배포와 운영',
    slugs: ['jenkins-ci-cd-pipeline', 'zero-downtime-deployment', 'load-balancer-algorithms', 'cloud-autoscaling', 'serverless-cold-start'],
  },
  {
    id: 'ai',
    title: 'AI가 일하는 방식',
    slugs: [
      'gradient-descent-in-3d',
      'how-llms-generate-text',
      'tokenization-bpe',
      'context-window',
      'rag-and-embeddings',
      'how-ai-agents-use-tools',
      'why-gpus-for-ai',
      'model-quantization',
      'llm-inference-serving',
    ],
  },
  {
    id: 'index-search',
    title: '인덱스와 검색',
    slugs: ['why-indexes-make-queries-fast', 'how-vector-search-works'],
  },
];

export interface SeriesPlace<T> {
  series: Series;
  /** 시리즈의 글 전체, 읽는 순서대로 */
  parts: T[];
  /** 지금 글의 자리 (0부터) */
  index: number;
  prev?: T;
  next?: T;
}

/**
 * 글이 속한 시리즈와 그 안의 자리를 찾는다. 시리즈에 없으면 undefined.
 * 목록에 적혀 있어도 실제로 없는 글(초안, 오타)은 빼고 센다.
 * 남은 글이 하나뿐이면 시리즈로 치지 않는다.
 */
export function seriesPlaceOf<T extends { id: string }>(slug: string, posts: readonly T[]): SeriesPlace<T> | undefined {
  const series = SERIES.find((s) => s.slugs.includes(slug));
  if (!series) return undefined;

  const byId = new Map(posts.map((p) => [p.id, p]));
  const parts = series.slugs.map((s) => byId.get(s)).filter((p): p is T => p !== undefined);
  const index = parts.findIndex((p) => p.id === slug);
  if (index < 0 || parts.length < 2) return undefined;

  return { series, parts, index, prev: parts[index - 1], next: parts[index + 1] };
}
