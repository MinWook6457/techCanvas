import FlowDiagram, { type FlowLink, type FlowNode, type FlowStep } from '../shared/FlowDiagram';

/**
 * 요청 하나가 필터 → DispatcherServlet → 인터셉터 → 컨트롤러를 지나갔다가 되돌아 나오는 순서.
 * 그림은 공용 FlowDiagram 이 그리고 여기에는 내용만 있다.
 */

const Y = 142;

const NODES: FlowNode[] = [
  { id: 'client', x: 70, y: Y, w: 96, label: '브라우저', sub: 'GET /orders/42' },
  { id: 'filter', x: 216, y: Y, w: 120, label: '필터', sub: '인코딩, 인증, 로그' },
  { id: 'dispatcher', x: 380, y: Y, w: 140, label: 'DispatcherServlet', sub: '담당자를 찾는다' },
  { id: 'interceptor', x: 540, y: Y, w: 112, label: '인터셉터', sub: '권한, 실행 시간' },
  { id: 'controller', x: 680, y: Y, w: 112, label: '컨트롤러', sub: 'getOrder(42)' },
];

const LINKS: FlowLink[] = [
  { from: 'client', to: 'filter' },
  { from: 'filter', to: 'dispatcher' },
  { from: 'dispatcher', to: 'interceptor' },
  { from: 'interceptor', to: 'controller' },
];

const PHASES = [
  { id: 'in', label: '들어가는 길' },
  { id: 'out', label: '나오는 길' },
];

const STEPS: FlowStep[] = [
  {
    phase: 'in',
    title: '필터가 가장 먼저 받는다',
    body: 'Tomcat은 서블릿을 부르기 전에 등록된 필터를 차례로 실행합니다. 이 시점에는 어느 컨트롤러가 처리할지 아무도 모릅니다. 필터가 아는 것은 주소, 헤더, 본문 같은 날것의 HTTP뿐입니다.',
    moves: [{ from: 'client', to: 'filter', label: '요청' }],
  },
  {
    phase: 'in',
    title: '필터가 통과시킨다',
    body: '필터는 chain.doFilter()를 불러 다음으로 넘깁니다. 이 줄을 부르지 않으면 요청은 여기서 끝납니다. 로그인하지 않은 요청을 Spring에 닿기도 전에 돌려보낼 수 있는 이유입니다.',
    moves: [{ from: 'filter', to: 'dispatcher', label: 'doFilter()' }],
  },
  {
    phase: 'in',
    title: '담당 메서드를 찾은 뒤 인터셉터를 부른다',
    body: 'DispatcherServlet이 주소를 보고 처리할 컨트롤러 메서드를 먼저 찾습니다. 그러고 나서 인터셉터의 preHandle()을 부릅니다. 그래서 인터셉터는 "누가 처리할지"를 압니다. 그 메서드에 붙은 애너테이션도 읽을 수 있습니다.',
    moves: [{ from: 'dispatcher', to: 'interceptor', label: 'preHandle()' }],
    notes: { dispatcher: 'getOrder()로 결정' },
  },
  {
    phase: 'in',
    title: '컨트롤러가 실행된다',
    body: 'preHandle()이 true를 돌려주면 컨트롤러 메서드가 실행됩니다. false를 돌려주면 컨트롤러는 불리지 않고 요청이 여기서 끝납니다.',
    moves: [{ from: 'interceptor', to: 'controller', label: '실행' }],
  },
  {
    phase: 'out',
    title: '돌아오는 길에 postHandle',
    body: '컨트롤러가 정상적으로 끝나면 postHandle()이 불립니다. 컨트롤러에서 예외가 나면 이 메서드는 건너뜁니다. JSON을 돌려주는 API라면 이때는 이미 응답이 나간 뒤라서 응답을 고칠 수 없습니다.',
    moves: [{ from: 'controller', to: 'interceptor', label: 'postHandle()' }],
  },
  {
    phase: 'out',
    title: '마지막 정리는 afterCompletion',
    body: 'afterCompletion()은 성공했든 예외가 났든 반드시 불립니다. 실행 시간을 재거나 자원을 정리하는 코드는 여기에 둡니다.',
    moves: [{ from: 'interceptor', to: 'dispatcher', label: 'afterCompletion()' }],
  },
  {
    phase: 'out',
    title: '필터의 나머지 절반이 실행된다',
    body: '호출이 끝나면 필터 안의 chain.doFilter() 다음 줄부터 이어서 실행됩니다. 필터는 요청과 응답을 한 메서드 안에서 감싸고 있는 셈입니다.',
    moves: [{ from: 'dispatcher', to: 'filter', label: 'doFilter() 다음 줄' }],
  },
  {
    phase: 'out',
    title: '응답이 나간다',
    body: '들어갈 때 가장 먼저 만난 것이 나올 때 가장 나중에 만납니다. 필터가 인터셉터를 감싸고, 인터셉터가 컨트롤러를 감싸는 양파 같은 구조입니다.',
    moves: [{ from: 'filter', to: 'client', label: '200 OK' }],
  },
];

const REGIONS = [
  { x: 146, y: 42, w: 314, h: 176, label: 'Tomcat이 부른다' },
  { x: 474, y: 42, w: 272, h: 176, label: 'Spring이 부른다' },
];

interface Props {
  autoPlay?: boolean;
}

export default function FilterInterceptor({ autoPlay = true }: Props) {
  return (
    <FlowDiagram
      nodes={NODES}
      links={LINKS}
      phases={PHASES}
      steps={STEPS}
      regions={REGIONS}
      size={[760, 244]}
      autoPlay={autoPlay}
      ariaLabel="브라우저에서 출발한 요청이 필터, DispatcherServlet, 인터셉터, 컨트롤러를 차례로 지나갔다가 같은 길로 되돌아 나오는 흐름"
    />
  );
}
