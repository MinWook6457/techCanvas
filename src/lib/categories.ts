import { withBase } from './url';

/**
 * 글의 카테고리. 여기 적힌 순서대로 홈의 카테고리 탭에 나온다.
 * 글 머리말의 `category` 에는 id 를 쓴다 (예: category: ai).
 * 새 카테고리가 필요하면 이 목록에 한 줄만 추가하면 된다.
 */
export const CATEGORIES = [
  { id: 'ai', name: 'AI·머신러닝', description: '언어 모델과 학습 알고리즘이 안에서 실제로 하는 일.' },
  { id: 'spring', name: 'Spring·Tomcat', description: 'Java 웹 애플리케이션이 요청을 받아 처리하기까지, 그 안쪽의 구조.' },
  { id: 'database', name: '데이터베이스', description: '많은 데이터 속에서 원하는 것을 빨리 찾아내는 방법.' },
  { id: 'web', name: '웹·네트워크', description: '브라우저와 서버 사이에서 오가는 것들.' },
  { id: 'algorithm', name: '알고리즘', description: '같은 문제를 푸는 여러 방법과 그 차이.' },
  { id: 'infra', name: '인프라', description: '서비스가 올라가는 바닥이 어떻게 생겼는지.' },
  { id: 'devtools', name: '개발 도구', description: '매일 쓰지만 속은 잘 들여다보지 않는 도구들.' },
  { id: 'runtime', name: '언어·런타임', description: '내가 쓴 코드가 컴파일되고 실행되기까지 그 사이에서 일어나는 일.' },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]['id'];

export const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as [CategoryId, ...CategoryId[]];

export function categoryOf(id: CategoryId) {
  return CATEGORIES.find((c) => c.id === id)!;
}

export const categoryUrl = (id: CategoryId) => withBase(`/category/${id}/`);
