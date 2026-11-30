import FlowDiagram, { type FlowLink, type FlowNode, type FlowStep } from '../shared/FlowDiagram';

/**
 * RAG 의 전체 흐름. 그림 코드는 공용 FlowDiagram 이 맡고, 여기에는 내용만 있다.
 * 새로운 흐름도 글을 쓸 때 이 파일을 복사해 고치면 된다.
 */

const NODES: FlowNode[] = [
  { id: 'docs', x: 96, y: 84, label: '문서', sub: '사내 규정집' },
  { id: 'chunks', x: 270, y: 84, label: '조각', sub: '문단 크기로 자름' },
  { id: 'embed', x: 452, y: 152, label: '임베딩 모델', sub: '글 → 벡터' },
  { id: 'db', x: 652, y: 152, label: '벡터 DB', sub: '비어 있음' },
  { id: 'question', x: 112, y: 226, w: 176, label: '질문', sub: '"휴가 며칠 쓸 수 있어?"' },
  { id: 'prompt', x: 612, y: 346, w: 152, label: '프롬프트', sub: '아직 비어 있음' },
  { id: 'llm', x: 386, y: 346, label: 'LLM', sub: '자료를 읽고 답한다' },
  { id: 'answer', x: 138, y: 346, w: 228, label: '답변', sub: '…' },
];

const LINKS: FlowLink[] = [
  { from: 'docs', to: 'chunks' },
  { from: 'chunks', to: 'embed' },
  { from: 'embed', to: 'db' },
  { from: 'question', to: 'embed' },
  { from: 'db', to: 'prompt' },
  { from: 'question', to: 'prompt' },
  { from: 'prompt', to: 'llm' },
  { from: 'llm', to: 'answer' },
];

const PHASES = [
  { id: 'index', label: '준비(색인)' },
  { id: 'retrieve', label: '검색' },
  { id: 'generate', label: '생성' },
];

const STEPS: FlowStep[] = [
  {
    phase: 'index',
    title: '문서를 조각낸다',
    body: 'LLM에게 규정집을 통째로 줄 수는 없습니다. 너무 길고, 대부분은 질문과 상관없는 내용이기 때문입니다. 그래서 먼저 문서를 문단 정도 크기의 조각으로 자릅니다.',
    moves: [{ from: 'docs', to: 'chunks', label: '규정집 전체' }],
    notes: { chunks: '조각 12개' },
  },
  {
    phase: 'index',
    title: '조각마다 좌표를 매겨 저장한다',
    body: '조각 하나하나를 임베딩 모델에 넣어 벡터로 바꾸고, 원문과 함께 벡터 DB에 넣어 둡니다. 여기까지는 질문이 오기 전에 미리 한 번만 해 두면 됩니다.',
    moves: [
      { from: 'chunks', to: 'embed', label: '조각 12개' },
      { from: 'embed', to: 'db', label: '벡터 12개' },
    ],
    notes: { db: '조각 12개 저장됨' },
  },
  {
    phase: 'retrieve',
    title: '질문이 들어온다',
    body: '사용자가 묻습니다. "휴가 며칠 쓸 수 있어?" 규정집에는 휴가라는 단어 대신 연차라고 적혀 있다는 점을 기억해 두세요.',
    focus: ['question'],
  },
  {
    phase: 'retrieve',
    title: '질문도 똑같이 좌표로 바꾼다',
    body: '질문을 조각 때와 같은 임베딩 모델에 넣습니다. 같은 모델을 써야 질문과 조각이 같은 공간의 좌표가 되어 서로 거리를 잴 수 있습니다.',
    moves: [
      { from: 'question', to: 'embed', label: '질문' },
      { from: 'embed', to: 'db', label: '질문 벡터' },
    ],
  },
  {
    phase: 'retrieve',
    title: '가까운 조각을 꺼낸다',
    body: '벡터 DB가 질문 벡터와 가장 가까운 조각 몇 개를 찾아 돌려줍니다. 글자가 아니라 뜻으로 찾기 때문에 휴가라고 물어도 연차 조각이 나옵니다.',
    moves: [{ from: 'db', to: 'prompt', label: '가까운 조각 3개' }],
    notes: { prompt: '조각 3개' },
  },
  {
    phase: 'generate',
    title: '질문과 조각을 한데 묶는다',
    body: '꺼낸 조각과 원래 질문을 하나의 프롬프트로 합칩니다. "아래 자료만 근거로 답하라. [조각 1] [조각 2] [조각 3] 질문: …" 같은 모양입니다.',
    moves: [{ from: 'question', to: 'prompt', label: '원래 질문' }],
    notes: { prompt: '질문 + 조각 3개' },
  },
  {
    phase: 'generate',
    title: 'LLM이 자료를 읽고 답한다',
    body: 'LLM 자체는 아무것도 달라지지 않았습니다. 다만 이번에는 기억에 기대지 않고 눈앞에 놓인 자료를 읽고 답합니다. 오픈북 시험을 보는 셈입니다.',
    moves: [{ from: 'prompt', to: 'llm', label: '질문 + 조각 3개' }],
  },
  {
    phase: 'generate',
    title: '근거가 달린 답',
    body: '답과 함께 어느 조각을 근거로 삼았는지도 보여 줄 수 있습니다. 사용자가 원문을 직접 확인할 수 있다는 것이 RAG의 큰 장점입니다.',
    moves: [{ from: 'llm', to: 'answer', label: '답변' }],
    notes: { answer: '"입사 1년 후 15일" · 출처: 휴가 규정' },
  },
];

const ANNOTATIONS = [
  { x: 32, y: 34, text: '미리 한 번 해 두는 일' },
  { x: 32, y: 180, text: '질문이 올 때마다' },
];

interface Props {
  autoPlay?: boolean;
}

export default function RagPipeline({ autoPlay = true }: Props) {
  return (
    <FlowDiagram
      nodes={NODES}
      links={LINKS}
      phases={PHASES}
      steps={STEPS}
      size={[760, 410]}
      annotations={ANNOTATIONS}
      autoPlay={autoPlay}
      ariaLabel="문서가 조각나 벡터 DB에 저장되고, 질문이 들어오면 가까운 조각을 찾아 LLM에 함께 전달하는 흐름"
    />
  );
}
