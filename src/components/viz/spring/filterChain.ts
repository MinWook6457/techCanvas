/**
 * "필터와 인터셉터" 그림의 내용.
 * 요청 하나가 필터 → DispatcherServlet → 인터셉터 → 컨트롤러를 지나는 길을 네 가지 경우로 나눈다.
 * 정상 요청, 컨트롤러가 던진 예외, 필터가 던진 예외, 필터가 직접 응답하는 경우.
 * 화면과 무관한 데이터와 계산만 둔다.
 */

export type NodeId = 'client' | 'filter' | 'dispatcher' | 'interceptor' | 'controller' | 'container' | 'advice';
export type ScenarioId = 'ok' | 'controllerError' | 'filterError' | 'filterReply';

export interface ChainNode {
  x: number;
  y: number;
  w: number;
  label: string;
  sub: string;
}

export const NODE_H = 62;
const ROW1 = 132;
const ROW2 = 256;

export const NODES: Record<NodeId, ChainNode> = {
  client: { x: 66, y: ROW1, w: 100, label: '브라우저', sub: 'GET /orders/42' },
  filter: { x: 214, y: ROW1, w: 124, label: '필터', sub: '인코딩, 인증, 로그' },
  dispatcher: { x: 380, y: ROW1, w: 152, label: 'DispatcherServlet', sub: '담당자를 찾는다' },
  interceptor: { x: 548, y: ROW1, w: 116, label: '인터셉터', sub: '권한, 실행 시간' },
  controller: { x: 684, y: ROW1, w: 112, label: '컨트롤러', sub: 'getOrder(42)' },
  container: { x: 214, y: ROW2, w: 148, label: 'Tomcat 오류 처리', sub: '/error로 넘긴다' },
  advice: { x: 604, y: ROW2, w: 172, label: '@ExceptionHandler', sub: '@RestControllerAdvice' },
};

/** 그림에 그릴 수 있는 길. bend 는 곡선으로 휘는 정도(from → to 방향의 왼쪽이 +). */
export interface ChainLink {
  from: NodeId;
  to: NodeId;
  bend?: number;
  /** 꼬리표를 선의 아래쪽에 띄운다 (위쪽에 상자가 있을 때) */
  tagBelow?: boolean;
  /** 꼬리표가 멈추는 자리 (길의 처음 0 ~ 끝 1). 기본은 가운데쯤 */
  tagEnd?: number;
}

export const LINKS: ChainLink[] = [
  { from: 'client', to: 'filter' },
  { from: 'filter', to: 'dispatcher' },
  { from: 'dispatcher', to: 'interceptor' },
  { from: 'interceptor', to: 'controller' },
  // 컨트롤러의 예외는 인터셉터를 거치지 않고 DispatcherServlet으로 곧장 올라온다. 위로 돌아가게 그린다.
  { from: 'controller', to: 'dispatcher', bend: -92 },
  // 위쪽에 인터셉터 상자가 있어서 꼬리표는 아래쪽에 단다
  { from: 'dispatcher', to: 'advice', tagBelow: true },
  { from: 'filter', to: 'container' },
  // 꼬리표가 Tomcat 오류 처리 상자에 걸리지 않도록 아래쪽, 브라우저 가까이에 단다
  { from: 'container', to: 'client', tagBelow: true, tagEnd: 0.8 },
];

/** 두 상자를 잇는 길의 열쇠. 방향과 무관하다. */
export const linkKey = (a: NodeId, b: NodeId) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function findLink(a: NodeId, b: NodeId): ChainLink | undefined {
  const key = linkKey(a, b);
  return LINKS.find((l) => linkKey(l.from, l.to) === key);
}

export interface Move {
  from: NodeId;
  to: NodeId;
  label: string;
  /** 예외가 지나가는 길 */
  error?: boolean;
}

export type Chip = '들어가는 길' | '나오는 길' | '예외';

export interface ChainStep {
  chip: Chip;
  title: string;
  body: string;
  moves?: Move[];
  /** 이동 없이 강조만 할 상자 */
  focus?: NodeId[];
  /** 이 단계부터 상자의 작은 글씨를 바꾼다 (이후 단계에도 유지) */
  notes?: Partial<Record<NodeId, string>>;
}

export interface Scenario {
  label: string;
  /** 브라우저가 받는 응답 */
  result: string;
  steps: ChainStep[];
}

export const SCENARIO_IDS: ScenarioId[] = ['ok', 'controllerError', 'filterError', 'filterReply'];

export const SCENARIOS: Record<ScenarioId, Scenario> = {
  ok: {
    label: '정상 요청',
    result: '200 OK',
    steps: [
      {
        chip: '들어가는 길',
        title: '필터가 가장 먼저 받는다',
        body: 'Tomcat은 서블릿을 부르기 전에 등록된 필터를 차례로 실행합니다. 이 시점에는 어느 컨트롤러가 처리할지 아무도 모릅니다. 필터가 아는 것은 주소, 헤더, 본문 같은 날것의 HTTP뿐입니다.',
        moves: [{ from: 'client', to: 'filter', label: '요청' }],
      },
      {
        chip: '들어가는 길',
        title: '필터가 통과시킨다',
        body: '필터는 chain.doFilter()를 불러 다음으로 넘깁니다. 이 줄을 부르지 않으면 요청은 여기서 끝납니다. 로그인하지 않은 요청을 Spring에 닿기도 전에 돌려보낼 수 있는 이유입니다.',
        moves: [{ from: 'filter', to: 'dispatcher', label: 'doFilter()' }],
      },
      {
        chip: '들어가는 길',
        title: '담당 메서드를 찾은 뒤 인터셉터를 부른다',
        body: 'DispatcherServlet이 주소를 보고 처리할 컨트롤러 메서드를 먼저 찾습니다. 그러고 나서 인터셉터의 preHandle()을 부릅니다. 그래서 인터셉터는 누가 처리할지를 알고 그 메서드에 붙은 애너테이션도 읽을 수 있습니다.',
        moves: [{ from: 'dispatcher', to: 'interceptor', label: 'preHandle()' }],
        notes: { dispatcher: 'getOrder()로 결정' },
      },
      {
        chip: '들어가는 길',
        title: '컨트롤러가 실행된다',
        body: 'preHandle()이 true를 돌려주면 컨트롤러 메서드가 실행됩니다. false를 돌려주면 컨트롤러는 불리지 않고 요청이 여기서 끝납니다.',
        moves: [{ from: 'interceptor', to: 'controller', label: '실행' }],
      },
      {
        chip: '나오는 길',
        title: '돌아오는 길에 postHandle',
        body: '컨트롤러가 정상적으로 끝나면 postHandle()이 불립니다. JSON을 돌려주는 API라면 이때는 응답 본문이 이미 쓰인 뒤라서 응답을 고칠 수 없습니다.',
        moves: [{ from: 'controller', to: 'interceptor', label: 'postHandle()' }],
      },
      {
        chip: '나오는 길',
        title: '마지막 정리는 afterCompletion',
        body: 'afterCompletion()은 컨트롤러가 성공했든 예외를 던졌든 불립니다. 실행 시간을 재거나 자원을 정리하는 코드는 여기에 둡니다.',
        moves: [{ from: 'interceptor', to: 'dispatcher', label: 'afterCompletion()' }],
      },
      {
        chip: '나오는 길',
        title: '필터의 나머지 절반이 실행된다',
        body: '호출이 끝나면 필터 안의 chain.doFilter() 다음 줄부터 이어서 실행됩니다. 필터는 요청과 응답을 한 메서드 안에서 감싸고 있는 셈입니다.',
        moves: [{ from: 'dispatcher', to: 'filter', label: 'doFilter() 다음 줄' }],
      },
      {
        chip: '나오는 길',
        title: '응답이 나간다',
        body: '들어갈 때 가장 먼저 만난 것을 나올 때 가장 나중에 만납니다. 필터가 인터셉터를 감싸고 인터셉터가 컨트롤러를 감싸는 양파 같은 구조입니다. 아래쪽 두 상자는 이 요청에서 한 번도 쓰이지 않았습니다.',
        moves: [{ from: 'filter', to: 'client', label: '200 OK' }],
      },
    ],
  },

  controllerError: {
    label: '컨트롤러 예외',
    result: '404, @ExceptionHandler가 쓴 본문',
    steps: [
      {
        chip: '들어가는 길',
        title: '들어가는 길은 정상 요청과 같다',
        body: '필터가 chain.doFilter()를 불러 DispatcherServlet으로 넘깁니다. 필터는 이 호출이 돌아오기를 기다리는 중입니다.',
        moves: [
          { from: 'client', to: 'filter', label: '요청' },
          { from: 'filter', to: 'dispatcher', label: 'doFilter()' },
        ],
      },
      {
        chip: '들어가는 길',
        title: '인터셉터를 지나 컨트롤러가 실행된다',
        body: 'preHandle()이 true를 돌려주고 getOrder(42)가 실행됩니다.',
        moves: [
          { from: 'dispatcher', to: 'interceptor', label: 'preHandle()' },
          { from: 'interceptor', to: 'controller', label: '실행' },
        ],
        notes: { dispatcher: 'getOrder()로 결정' },
      },
      {
        chip: '예외',
        title: '컨트롤러가 예외를 던진다',
        body: '주문 42가 없어서 OrderNotFoundException이 났다고 합시다. 예외는 컨트롤러를 부른 DispatcherServlet으로 곧장 올라옵니다. 인터셉터는 이 길 위에 있지 않습니다.',
        moves: [{ from: 'controller', to: 'dispatcher', label: '예외', error: true }],
        notes: { controller: '예외로 끝남' },
      },
      {
        chip: '예외',
        title: 'DispatcherServlet이 예외 처리기를 찾는다',
        body: 'DispatcherServlet은 예외를 잡아 등록된 예외 처리기에게 차례로 넘깁니다. @RestControllerAdvice에 이 예외를 받는 @ExceptionHandler가 있으므로 그 메서드가 불립니다.',
        moves: [{ from: 'dispatcher', to: 'advice', label: '예외', error: true }],
      },
      {
        chip: '나오는 길',
        title: '예외 처리기가 응답을 쓴다',
        body: '@ExceptionHandler가 돌려준 값이 응답이 됩니다. 예외는 여기서 처리가 끝났으므로 DispatcherServlet 바깥으로 나가지 않습니다.',
        moves: [{ from: 'advice', to: 'dispatcher', label: '404 응답' }],
      },
      {
        chip: '나오는 길',
        title: 'postHandle은 건너뛰고 afterCompletion만',
        body: '컨트롤러가 정상적으로 끝나지 않았으므로 postHandle()은 불리지 않습니다. afterCompletion()은 불립니다. 다만 예외 처리기가 처리한 예외는 넷째 인자 ex로 넘어오지 않고 ex는 null입니다.',
        moves: [{ from: 'interceptor', to: 'dispatcher', label: 'afterCompletion()' }],
        notes: { interceptor: 'postHandle() 건너뜀' },
      },
      {
        chip: '나오는 길',
        title: '필터는 아무 일 없었다는 듯 이어 간다',
        body: '예외가 DispatcherServlet 안에서 처리됐으므로 필터 쪽에서는 chain.doFilter()가 평소처럼 돌아옵니다. 필터에 try-catch를 둬도 이 예외는 보이지 않습니다.',
        moves: [{ from: 'dispatcher', to: 'filter', label: 'doFilter() 다음 줄' }],
      },
      {
        chip: '나오는 길',
        title: '처리기가 정한 오류 응답이 나간다',
        body: '응답의 상태 코드와 본문은 @ExceptionHandler가 정한 대로입니다. 예외를 한곳에서 처리하려고 만든 장치가 의도대로 동작한 경우입니다.',
        moves: [{ from: 'filter', to: 'client', label: '404 + JSON' }],
      },
    ],
  },

  filterError: {
    label: '필터 예외',
    result: '500, Spring Boot 기본 오류 응답',
    steps: [
      {
        chip: '들어가는 길',
        title: '필터가 먼저 받는다',
        body: '인증 필터가 요청 헤더의 토큰을 검사합니다. 토큰이 만료되어 있습니다.',
        moves: [{ from: 'client', to: 'filter', label: '요청' }],
      },
      {
        chip: '예외',
        title: '필터가 예외를 던진다',
        body: '필터가 예외를 던지면 chain.doFilter()는 불리지 않습니다. 예외는 필터를 부른 Tomcat으로 올라갑니다. DispatcherServlet도, 그 안에서 일하는 @ExceptionHandler도 이 요청이 왔다는 것을 모릅니다.',
        moves: [{ from: 'filter', to: 'container', label: '예외', error: true }],
        notes: { filter: '예외를 던짐', advice: '불리지 않는다' },
      },
      {
        chip: '예외',
        title: 'Tomcat이 /error로 다시 보낸다',
        body: 'Tomcat은 응답 상태를 500으로 정하고 오류 페이지를 찾습니다. Spring Boot는 /error를 모든 오류의 오류 페이지로 등록해 두므로 Tomcat은 요청을 /error로 다시 보냅니다. 그 주소를 받는 Spring Boot의 기본 오류 컨트롤러는 예외를 던지지 않고 오류 정보를 읽어 응답을 만들 뿐이라 @ExceptionHandler가 끼어들 틈이 없습니다.',
        focus: ['container'],
      },
      {
        chip: '나오는 길',
        title: '기본 오류 응답이 나간다',
        body: '브라우저에는 Whitelabel 오류 화면이, API를 부른 프로그램에는 Spring Boot 기본 형식의 JSON이 갑니다. @RestControllerAdvice에 401을 돌려주라고 적어 둔 처리기는 끝내 불리지 않습니다.',
        moves: [{ from: 'container', to: 'client', label: '500 오류' }],
      },
    ],
  },

  filterReply: {
    label: '필터가 직접 응답',
    result: '401, 필터가 쓴 본문',
    steps: [
      {
        chip: '들어가는 길',
        title: '필터가 먼저 받는다',
        body: '같은 인증 필터, 같은 만료된 토큰입니다. 이번에는 예외를 던지지 않습니다.',
        moves: [{ from: 'client', to: 'filter', label: '요청' }],
      },
      {
        chip: '나오는 길',
        title: '응답을 직접 쓰고 멈춘다',
        body: 'response.setStatus(401)로 상태 코드를 정하고 본문을 쓴 뒤 chain.doFilter()를 부르지 않고 메서드를 끝냅니다. response.sendError(401)를 쓰면 Tomcat이 다시 /error로 보내므로 본문 모양을 직접 정하려면 setStatus()를 씁니다.',
        focus: ['filter'],
        notes: { filter: '401 본문을 직접 씀' },
      },
      {
        chip: '나오는 길',
        title: '필터가 쓴 응답이 그대로 나간다',
        body: '안쪽의 누구도 불리지 않았습니다. 응답 본문을 필터가 정했으므로 다른 API의 오류 응답과 모양을 맞출 수 있습니다.',
        moves: [{ from: 'filter', to: 'client', label: '401 + JSON' }],
      },
    ],
  },
};

export interface StepView {
  /** 지금까지 한 번이라도 등장한 상자 */
  reached: Set<NodeId>;
  /** 지금까지 지나간 길 (linkKey) */
  used: Set<string>;
  /** 이 시나리오에서 언젠가 지나갈 길 (linkKey) */
  route: Set<string>;
  /** 지금 강조할 상자 */
  active: Set<NodeId>;
  /** 누적된 작은 글씨 */
  notes: Partial<Record<NodeId, string>>;
}

/** step 번째 단계까지 진행했을 때 그림에 보일 상태 */
export function viewAt(scenario: ScenarioId, step: number): StepView {
  const steps = SCENARIOS[scenario].steps;
  const reached = new Set<NodeId>();
  const used = new Set<string>();
  const route = new Set<string>();
  const notes: Partial<Record<NodeId, string>> = {};

  for (const s of steps) for (const m of s.moves ?? []) route.add(linkKey(m.from, m.to));

  for (const s of steps.slice(0, step + 1)) {
    for (const id of s.focus ?? []) reached.add(id);
    for (const m of s.moves ?? []) {
      reached.add(m.from).add(m.to);
      used.add(linkKey(m.from, m.to));
    }
    Object.assign(notes, s.notes);
  }

  const current = steps[Math.min(step, steps.length - 1)]!;
  const active = new Set<NodeId>([...(current.focus ?? []), ...(current.moves ?? []).flatMap((m) => [m.from, m.to])]);
  return { reached, used, route, active, notes };
}
