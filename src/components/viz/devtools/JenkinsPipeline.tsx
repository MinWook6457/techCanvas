import FlowDiagram, { type FlowLink, type FlowNode, type FlowStep } from '../shared/FlowDiagram';

/** git push 한 번이 Jenkins 를 거쳐 운영 서버에 올라가기까지. */

const NODES: FlowNode[] = [
  { id: 'dev', x: 92, y: 78, w: 116, label: '개발자', sub: '코드 수정' },
  { id: 'repo', x: 296, y: 78, w: 136, label: 'Git 저장소', sub: 'main 브랜치' },
  { id: 'ctrl', x: 556, y: 78, w: 176, label: 'Jenkins 컨트롤러', sub: '지휘만 한다' },
  { id: 'agent', x: 556, y: 220, w: 176, label: '에이전트', sub: '빌드 전용 머신' },
  { id: 'registry', x: 232, y: 286, w: 156, label: '이미지 저장소', sub: '비어 있음' },
  { id: 'server', x: 556, y: 368, w: 176, label: '운영 서버', sub: '이전 버전 실행 중' },
];

const LINKS: FlowLink[] = [
  { from: 'dev', to: 'repo' },
  { from: 'repo', to: 'ctrl' },
  { from: 'ctrl', to: 'agent' },
  { from: 'repo', to: 'agent' },
  { from: 'agent', to: 'registry' },
  { from: 'agent', to: 'server' },
  { from: 'registry', to: 'server' },
];

const PHASES = [
  { id: 'ci', label: '확인하기 (CI)' },
  { id: 'cd', label: '내보내기 (CD)' },
];

const STEPS: FlowStep[] = [
  {
    phase: 'ci',
    title: '코드를 올린다',
    body: '개발자가 하는 일은 여기까지입니다. 이 뒤로는 사람이 손대지 않습니다. 빌드 명령을 외울 필요도, 서버에 접속할 필요도 없습니다.',
    moves: [{ from: 'dev', to: 'repo', label: 'git push' }],
  },
  {
    phase: 'ci',
    title: '저장소가 Jenkins를 깨운다',
    body: '저장소는 새 커밋이 생기면 미리 등록해 둔 주소로 알림(웹훅)을 보냅니다. Jenkins는 그 커밋 안에 들어 있는 Jenkinsfile을 읽어 무엇을 어떤 순서로 할지 알아냅니다.',
    moves: [{ from: 'repo', to: 'ctrl', label: '웹훅: 새 커밋 a1b2c3' }],
  },
  {
    phase: 'ci',
    title: '컨트롤러는 일을 에이전트에게 넘긴다',
    body: '컨트롤러는 대기열과 기록을 관리할 뿐 직접 빌드하지 않습니다. 무거운 일은 에이전트라는 별도의 머신이 합니다. 빌드가 몰리면 에이전트를 늘리면 되고, 빌드가 폭주해도 컨트롤러는 멈추지 않습니다.',
    moves: [{ from: 'ctrl', to: 'agent', label: '파이프라인 실행' }],
  },
  {
    phase: 'ci',
    title: '깨끗한 자리에서 코드를 받는다',
    body: '에이전트는 해당 커밋을 새로 내려받습니다. 개발자 컴퓨터에만 있는 파일이나 설정은 여기에 없습니다. "내 컴퓨터에서는 되는데"가 드러나는 자리입니다.',
    moves: [{ from: 'repo', to: 'agent', label: '코드' }],
  },
  {
    phase: 'ci',
    title: '빌드하고 테스트한다',
    body: '컴파일하고 자동 테스트를 전부 돌립니다. 하나라도 실패하면 파이프라인은 여기서 멈추고 뒤 단계는 실행되지 않습니다. 고장 난 코드가 서버 근처에도 가지 못하게 하는 문입니다.',
    focus: ['agent'],
    notes: { agent: '빌드 · 테스트 통과' },
  },
  {
    phase: 'cd',
    title: '실행 가능한 묶음을 만들어 보관한다',
    body: '통과한 코드를 컨테이너 이미지로 굳혀 저장소에 올립니다. 이름표에는 커밋 번호를 붙입니다. 이 이미지는 이후로 바뀌지 않습니다. 검증한 바로 그것이 서버에 올라간다는 보장이 여기서 나옵니다.',
    moves: [{ from: 'agent', to: 'registry', label: 'app:a1b2c3' }],
    notes: { registry: 'app:a1b2c3' },
  },
  {
    phase: 'cd',
    title: '서버에 교체를 지시한다',
    body: '에이전트가 운영 환경에 "이제 a1b2c3 버전을 띄워라"고 알립니다. 운영 서버에 들어갈 권한은 사람이 아니라 파이프라인이 가집니다. 누가 언제 무엇을 배포했는지가 전부 기록으로 남습니다.',
    moves: [{ from: 'agent', to: 'server', label: 'a1b2c3으로 교체' }],
  },
  {
    phase: 'cd',
    title: '서버가 이미지를 받아 띄운다',
    body: '서버는 저장소에서 그 이미지를 내려받아 새 버전을 띄우고, 정상인지 확인한 뒤 이전 버전을 내립니다. 문제가 생기면 이전 이름표의 이미지를 다시 띄우면 됩니다. 되돌리기도 배포와 같은 동작입니다.',
    moves: [{ from: 'registry', to: 'server', label: 'app:a1b2c3' }],
    notes: { server: 'a1b2c3 실행 중' },
  },
];

interface Props {
  autoPlay?: boolean;
}

export default function JenkinsPipeline({ autoPlay = true }: Props) {
  return (
    <FlowDiagram
      nodes={NODES}
      links={LINKS}
      phases={PHASES}
      steps={STEPS}
      size={[760, 430]}
      autoPlay={autoPlay}
      ariaLabel="개발자가 올린 커밋을 Jenkins 컨트롤러가 에이전트에 넘기고, 에이전트가 빌드와 테스트를 거쳐 이미지를 저장소에 올린 뒤 운영 서버가 그 이미지를 받아 실행하는 흐름"
    />
  );
}
