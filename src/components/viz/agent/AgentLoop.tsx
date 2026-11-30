import FlowDiagram, { type FlowLink, type FlowNode, type FlowStep } from '../shared/FlowDiagram';

/**
 * 에이전트가 도구를 써서 일을 끝내는 과정. 그림은 공용 FlowDiagram 이 그리고 여기에는 내용만 있다.
 * 예시: "내일 연차 써 줘" → 잔여 연차 조회 → (사용자 확인) → 연차 신청 → 답변
 */

const NODES: FlowNode[] = [
  { id: 'user', x: 96, y: 214, w: 148, label: '사용자', sub: '"내일 연차 써 줘"' },
  { id: 'app', x: 344, y: 214, w: 176, label: '에이전트 프로그램', sub: '도구를 대신 실행한다' },
  { id: 'llm', x: 344, y: 70, w: 176, label: 'LLM', sub: '다음에 할 일을 고른다' },
  { id: 'balance', x: 644, y: 134, w: 176, label: '연차 조회 도구', sub: 'get_leave_balance' },
  { id: 'request', x: 644, y: 300, w: 176, label: '연차 신청 도구', sub: 'request_leave' },
];

const LINKS: FlowLink[] = [
  { from: 'user', to: 'app' },
  { from: 'app', to: 'llm' },
  { from: 'app', to: 'balance' },
  { from: 'app', to: 'request' },
];

const PHASES = [
  { id: 'ask', label: '요청' },
  { id: 'look', label: '조회' },
  { id: 'act', label: '신청' },
  { id: 'answer', label: '답변' },
];

const STEPS: FlowStep[] = [
  {
    phase: 'ask',
    title: '사용자가 일을 맡긴다',
    body: '질문이 아니라 부탁입니다. 답을 말해 주는 것으로는 부족하고, 실제로 연차가 신청되어야 끝나는 일입니다. 그런데 LLM이 할 수 있는 일은 글을 만들어 내는 것뿐입니다.',
    moves: [{ from: 'user', to: 'app', label: '내일 연차 써 줘' }],
  },
  {
    phase: 'ask',
    title: '도구 설명서를 함께 건넨다',
    body: '프로그램은 사용자의 말에 쓸 수 있는 도구 목록을 붙여 LLM에 보냅니다. 도구마다 이름, 하는 일, 필요한 값이 적혀 있습니다. LLM은 이 설명서를 읽고서야 자신이 무엇을 시킬 수 있는지 압니다.',
    moves: [{ from: 'app', to: 'llm', label: '요청 + 도구 설명서' }],
  },
  {
    phase: 'look',
    title: 'LLM이 도구를 쓰겠다고 말한다',
    body: 'LLM은 답 대신 "이 도구를 불러 달라"는 글을 내놓습니다. LLM이 도구를 직접 실행하는 것이 아닙니다. 요청서를 써서 내밀 뿐입니다.',
    moves: [{ from: 'llm', to: 'app', label: 'get_leave_balance()' }],
    notes: { llm: '남은 연차부터 확인하자' },
  },
  {
    phase: 'look',
    title: '프로그램이 대신 실행한다',
    body: '요청서를 받은 프로그램이 실제 함수를 호출합니다. 회사 시스템에 접속하는 것도, 권한을 확인하는 것도 모두 프로그램 쪽의 일입니다.',
    moves: [{ from: 'app', to: 'balance', label: '실행' }],
  },
  {
    phase: 'look',
    title: '결과가 돌아온다',
    body: '도구는 평범한 함수입니다. 값을 받아 일을 하고 결과를 돌려줍니다. 자신을 부른 것이 사람인지 LLM인지는 알지 못합니다.',
    moves: [{ from: 'balance', to: 'app', label: '남은 연차 3일' }],
  },
  {
    phase: 'look',
    title: '결과를 LLM에게 보여 준다',
    body: '프로그램은 결과를 대화 끝에 덧붙여 LLM을 다시 부릅니다. LLM이 보기에는 대화가 한 줄 길어졌을 뿐입니다. 이 관찰을 바탕으로 다음 행동을 정합니다.',
    moves: [{ from: 'app', to: 'llm', label: '도구 결과: 3일' }],
  },
  {
    phase: 'act',
    title: '다음 행동을 스스로 고른다',
    body: '연차가 남아 있으니 이번에는 신청 도구를 부르겠다고 합니다. 먼저 조회하고 그다음 신청하라고 순서를 정해 준 사람은 없습니다. 순서는 LLM이 그때그때 정합니다. 정해진 절차만 도는 프로그램과 에이전트가 갈리는 지점입니다.',
    moves: [{ from: 'llm', to: 'app', label: 'request_leave(내일)' }],
    notes: { llm: '3일 남았으니 신청 가능' },
  },
  {
    phase: 'act',
    title: '되돌릴 수 없는 일은 먼저 묻는다',
    body: '조회는 몇 번을 해도 탈이 없지만 신청은 실제로 무언가를 바꿉니다. 그래서 이런 도구는 실행 전에 사용자의 확인을 받도록 만들어 둡니다. 이 안전장치는 LLM이 아니라 프로그램에 있습니다.',
    moves: [{ from: 'app', to: 'user', label: '신청할까요?' }],
  },
  {
    phase: 'act',
    title: '사용자가 승인한다',
    body: '사람이 고리 안에 남아 있는 구간입니다. 승인하지 않으면 프로그램은 도구를 실행하지 않고, 거절당했다는 사실을 결과로 LLM에 돌려줍니다.',
    moves: [{ from: 'user', to: 'app', label: '승인' }],
  },
  {
    phase: 'act',
    title: '신청을 실행한다',
    body: '승인을 받은 프로그램이 LLM이 적어 준 값 그대로 신청 도구를 호출합니다.',
    moves: [{ from: 'app', to: 'request', label: '실행' }],
  },
  {
    phase: 'act',
    title: '접수 결과가 돌아온다',
    body: '도구가 실패했다면 그 오류 메시지가 그대로 결과가 됩니다. LLM은 오류를 읽고 값을 고쳐 다시 시도하거나 다른 방법을 찾습니다.',
    moves: [{ from: 'request', to: 'app', label: '접수 완료' }],
    notes: { request: '내일 연차 접수됨' },
  },
  {
    phase: 'answer',
    title: '결과를 다시 LLM에게',
    body: '두 번째 관찰입니다. 대화에는 이제 사용자의 부탁, 조회 결과, 신청 결과가 차례로 쌓여 있습니다.',
    moves: [{ from: 'app', to: 'llm', label: '도구 결과: 접수 완료' }],
  },
  {
    phase: 'answer',
    title: '더 부를 도구가 없으면 끝난다',
    body: 'LLM이 도구 요청 없이 평범한 글로 답하면 반복이 끝나고, 프로그램은 그 글을 사용자에게 전합니다. 부탁 한 번을 처리하느라 LLM은 모두 세 번 불렸습니다.',
    moves: [
      { from: 'llm', to: 'app', label: '최종 답변' },
      { from: 'app', to: 'user', label: '신청 완료, 2일 남음' },
    ],
    notes: { llm: '할 일을 다 했다' },
  },
];

interface Props {
  autoPlay?: boolean;
}

export default function AgentLoop({ autoPlay = true }: Props) {
  return (
    <FlowDiagram
      nodes={NODES}
      links={LINKS}
      phases={PHASES}
      steps={STEPS}
      size={[760, 380]}
      autoPlay={autoPlay}
      ariaLabel="사용자, 에이전트 프로그램, LLM, 도구 두 개 사이에서 요청과 결과가 오가는 흐름"
    />
  );
}
