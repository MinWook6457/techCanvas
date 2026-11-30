/**
 * 임베딩 공간 그림의 데이터.
 *
 * 주의: 여기 좌표는 실제 임베딩 모델이 계산한 값이 아니다. "뜻이 가까우면 방향이 가깝다"는
 * 성질을 3차원에서 볼 수 있도록 손으로 배치한 예시다. 실제 임베딩은 수백~수천 차원이다.
 * 대신 유사도(코사인)와 상위 3개 검색은 이 좌표로 진짜 계산한다.
 */

export type Vec3 = [number, number, number];
export type TopicId = 'leave' | 'device' | 'expense';

export const normalize = (v: Vec3): Vec3 => {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
};

const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** 두 벡터가 이루는 각의 코사인. 길이를 1 로 맞춰 두었으므로 내적과 같다. */
export const cosine = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const TOPICS: Record<TopicId, { name: string; center: Vec3 }> = {
  leave: { name: '휴가·근태', center: normalize([0.9, 0.35, 0.25]) },
  device: { name: '장비·보안', center: normalize([-0.45, 0.5, 0.75]) },
  expense: { name: '비용·경비', center: normalize([-0.35, 0.45, -0.82]) },
};

/**
 * 주제 중심 근처의 작은 "동네 지도" 위 좌표 (u, v) 를 구면 위의 방향으로 옮긴다.
 * 동네 지도에서 가까이 둔 것끼리 유사도가 높게 나온다.
 */
function place(topic: TopicId, u: number, v: number): Vec3 {
  const c = TOPICS[topic].center;
  const e1 = normalize(cross([0, 1, 0], c));
  const e2 = cross(c, e1);
  return normalize([c[0] + u * e1[0] + v * e2[0], c[1] + u * e1[1] + v * e2[1], c[2] + u * e1[2] + v * e2[2]]);
}

export interface Chunk {
  id: string;
  topic: TopicId;
  text: string;
  v: Vec3;
}

export interface Query {
  id: string;
  text: string;
  v: Vec3;
  /** 이 질문에서 눈여겨볼 점 */
  note: string;
}

const chunk = (id: string, topic: TopicId, text: string, u: number, v: number): Chunk => ({
  id,
  topic,
  text,
  v: place(topic, u, v),
});

export const CHUNKS: Chunk[] = [
  chunk('L1', 'leave', '연차는 입사 1년 후 15일이 주어진다', 0.0, 0.25),
  chunk('L2', 'leave', '반차는 4시간 단위로 쓸 수 있다', 0.3, 0.1),
  chunk('L3', 'leave', '병가는 진단서를 제출해야 한다', 0.25, -0.4),
  chunk('L4', 'leave', '재택근무는 주 2회까지 가능하다', -0.5, -0.25),
  chunk('D1', 'device', '노트북은 3년마다 교체한다', 0.3, 0.2),
  chunk('D2', 'device', '모니터는 1인당 2대까지 지원한다', 0.4, -0.15),
  chunk('D3', 'device', 'VPN은 사내망 접속에 필요하다', -0.35, 0.25),
  chunk('D4', 'device', '비밀번호는 90일마다 바꾼다', -0.4, -0.2),
  chunk('E1', 'expense', '식대는 하루 1만 원까지 지원한다', 0.3, 0.2),
  chunk('E2', 'expense', '법인카드는 팀장 승인 후 쓴다', -0.3, 0.25),
  chunk('E3', 'expense', '출장비는 영수증을 첨부해 청구한다', -0.25, -0.3),
  chunk('E4', 'expense', '교육비는 연 100만 원 한도다', 0.35, -0.3),
];

export const QUERIES: Query[] = [
  {
    id: 'q-leave',
    text: '휴가 며칠 쓸 수 있어?',
    v: place('leave', 0.1, 0.42),
    note: '질문에는 "연차"라는 단어가 없습니다. 그런데도 뜻이 가까운 연차 조각이 1등으로 잡힙니다. 글자가 일치해야 찾는 검색과 다른 점입니다.',
  },
  {
    id: 'q-device',
    text: '노트북이 느린데 바꿀 수 있나?',
    v: place('device', 0.42, 0.48),
    note: '같은 장비·보안 주제 안에서도 순서가 갈립니다. 노트북, 모니터처럼 기기를 다루는 조각이 VPN처럼 보안을 다루는 조각보다 질문에 더 가깝습니다.',
  },
  {
    id: 'q-expense',
    text: '점심값 지원돼?',
    v: place('expense', 0.52, 0.3),
    note: '"점심값"과 "식대"는 겹치는 글자가 하나도 없지만 같은 것을 가리킵니다. 임베딩 공간에서는 둘이 거의 같은 방향입니다.',
  },
  {
    id: 'q-weather',
    text: '오늘 날씨 어때?',
    v: normalize([0.2, -0.95, 0.15]),
    note: '규정집에 답이 없는 질문입니다. 그래도 "가장 가까운 3개"는 항상 나옵니다. 유사도가 이렇게 낮으면 버리도록 기준선을 두지 않으면 엉뚱한 조각이 LLM에게 전달됩니다.',
  },
];

export interface Match {
  chunk: Chunk;
  similarity: number;
}

/** 벡터 검색: 질문과의 코사인 유사도가 높은 순으로 k 개 */
export function search(query: Query, k = 3): Match[] {
  return CHUNKS.map((c) => ({ chunk: c, similarity: cosine(query.v, c.v) }))
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, k);
}
