/**
 * "DispatcherServlet 안에서 벌어지는 일" 그림의 계산과 내용.
 *
 * 요청 하나를 받아 Spring MVC 가 하는 일을 작은 모형으로 흉내 낸다.
 *
 *   찾기 → (고르기 · 읽기 · 검증) → 호출 → (형식 · 쓰기) → 응답
 *
 * 어느 단계에서든 예외가 나면 본선을 벗어나 예외 처리기 사슬로 간다.
 * 시나리오마다 결과를 적어 두지 않고 요청만 바꿔서 같은 모형에 넣는다.
 * 그래서 "어디서 꺾이는가"는 아래 규칙이 계산해 낸 값이다.
 *
 * 실제 Spring 과 다른 점
 *  - 컨버터는 둘만 두었다. 실제로는 더 많이 등록되어 있다.
 *  - 미디어 타입 비교는 q 값과 파라미터(charset) 없이 단순하게 한다.
 *  - JSON 읽기는 Jackson 대신 JSON.parse 가 맡는다.
 */

/* ------------------------------------------------------------------
   자리: 본선의 정거장과 예외 처리기 사슬의 칸
   ------------------------------------------------------------------ */

/** 본선 위의 정거장. 왼쪽에서 오른쪽 순서다. */
export const STOPS = ['in', 'find', 'pick', 'read', 'valid', 'call', 'nego', 'write', 'out'] as const;
export type Stop = (typeof STOPS)[number];

/** 예외 처리기 사슬의 세 칸. 앞에서부터 차례로 묻는다. */
export const RESOLVERS = ['handler', 'status', 'standard'] as const;
export type Resolver = (typeof RESOLVERS)[number];

export type Place = Stop | Resolver;

export const isStop = (place: Place): place is Stop => (STOPS as readonly string[]).includes(place);

export const STOP_NAME: Record<Stop, string> = {
  in: '요청',
  find: '찾기',
  pick: '고르기',
  read: '읽기',
  valid: '검증',
  call: '호출',
  nego: '형식',
  write: '쓰기',
  out: '응답',
};

export type StationId = 'mapping' | 'args' | 'invoke' | 'ret';

export interface Station {
  id: StationId;
  title: string;
  /** 그림에 적는 짧은 이름 */
  code: string;
  /** 이 일을 맡는 것의 온전한 이름 */
  fullName: string;
  stops: Stop[];
}

export const STATIONS: Station[] = [
  { id: 'mapping', title: '메서드 찾기', code: 'HandlerMapping', fullName: 'RequestMappingHandlerMapping', stops: ['find'] },
  {
    id: 'args',
    title: '인자 채우기',
    code: 'ArgumentResolver',
    fullName: 'HandlerMethodArgumentResolver',
    stops: ['pick', 'read', 'valid'],
  },
  { id: 'invoke', title: '메서드 호출', code: 'OrderController', fullName: 'OrderController.create()', stops: ['call'] },
  {
    id: 'ret',
    title: '반환값 처리',
    code: 'ReturnValueHandler',
    fullName: 'HandlerMethodReturnValueHandler',
    stops: ['nego', 'write'],
  },
];

export interface ResolverInfo {
  title: string;
  note: string;
  className: string;
}

export const RESOLVER_INFO: Record<Resolver, ResolverInfo> = {
  handler: { title: '@ExceptionHandler', note: '받는 메서드를 찾아 부른다', className: 'ExceptionHandlerExceptionResolver' },
  status: { title: '@ResponseStatus', note: '예외에 붙은 상태 코드', className: 'ResponseStatusExceptionResolver' },
  standard: { title: '표준 예외표', note: 'MVC 예외를 상태 코드로', className: 'DefaultHandlerExceptionResolver' },
};

/* ------------------------------------------------------------------
   미디어 타입과 컨버터
   ------------------------------------------------------------------ */

/** 'application/*+json' 같은 패턴이 구체적인 타입을 품는지 */
export function includes(pattern: string, mediaType: string): boolean {
  const [pType = '', pSub = ''] = pattern.split('/');
  const [type = '', sub = ''] = mediaType.split('/');
  if (pType !== '*' && pType !== type) return false;
  if (pSub === '*') return true;
  if (pSub.startsWith('*+')) return sub.endsWith(pSub.slice(1));
  return pSub === sub;
}

export interface Converter {
  name: string;
  /** 다룰 수 있는 자바 타입인가 */
  supports: (javaType: string) => boolean;
  /** 읽고 쓸 수 있는 미디어 타입 */
  mediaTypes: string[];
}

/** 등록된 순서가 곧 물어보는 순서다. */
export const CONVERTERS: Converter[] = [
  { name: 'StringHttpMessageConverter', supports: (javaType) => javaType === 'String', mediaTypes: ['text/*'] },
  { name: 'JacksonJsonHttpMessageConverter', supports: () => true, mediaTypes: ['application/json', 'application/*+json'] },
];

/** 본문을 읽을 컨버터: 이 Content-Type 을 이 타입으로 읽겠다고 처음 답한 것 */
export function pickReader(contentType: string, javaType: string): Converter | null {
  return CONVERTERS.find((c) => c.supports(javaType) && c.mediaTypes.some((p) => includes(p, contentType))) ?? null;
}

/** 이 타입을 써 줄 수 있는 컨버터들이 내놓는 미디어 타입 */
export function producibleTypes(javaType: string): string[] {
  return CONVERTERS.filter((c) => c.supports(javaType)).flatMap((c) => c.mediaTypes);
}

export interface Negotiated {
  mediaType: string;
  converter: Converter;
}

/** 클라이언트가 받겠다는 타입과 서버가 쓸 수 있는 타입을 맞대 본다. 겹치는 것이 없으면 null */
export function negotiate(accept: string, javaType: string): Negotiated | null {
  const compatible = producibleTypes(javaType)
    .filter((p) => includes(p, accept) || includes(accept, p))
    // 둘 중 더 구체적인 쪽을 고른다
    .map((p) => (p.includes('*') ? accept : p));
  const mediaType = compatible.find((t) => !t.includes('*'));
  if (!mediaType) return null;
  const converter = CONVERTERS.find((c) => c.supports(javaType) && c.mediaTypes.some((p) => includes(p, mediaType)));
  return converter ? { mediaType, converter } : null;
}

/* ------------------------------------------------------------------
   예시 앱: 주문을 만드는 컨트롤러 하나
   ------------------------------------------------------------------ */

export interface OrderRequest {
  productId: number | null;
  quantity: number;
}

export interface OrderResponse {
  id: number;
  productId: number;
  quantity: number;
  status: string;
}

export interface Rule {
  field: keyof OrderRequest;
  annotation: string;
  ok: (order: OrderRequest) => boolean;
}

/** OrderRequest 에 적어 둔 검증 규칙 */
export const RULES: Rule[] = [
  { field: 'productId', annotation: '@NotNull', ok: (order) => order.productId !== null },
  { field: 'quantity', annotation: '@Min(1)', ok: (order) => order.quantity >= 1 },
];

/** 어긴 규칙들 */
export function validate(order: OrderRequest): Rule[] {
  return RULES.filter((rule) => !rule.ok(order));
}

/** 본문의 JSON 글자를 객체로. 읽지 못하면 null */
export function readBody(body: string): OrderRequest | null {
  try {
    const raw = JSON.parse(body) as { productId?: unknown; quantity?: unknown };
    return {
      productId: typeof raw.productId === 'number' ? raw.productId : null,
      quantity: typeof raw.quantity === 'number' ? raw.quantity : 0,
    };
  } catch {
    return null;
  }
}

/** 서비스가 알고 있는 재고와 다음 주문 번호. 예시 값이다. */
export const STOCK = 12;
export const NEW_ORDER_ID = 43;

export type Invocation = { ok: true; value: OrderResponse } | { ok: false; exception: string; message: string };

/** OrderController.create() 가 하는 일 */
export function createOrder(order: OrderRequest): Invocation {
  const productId = order.productId ?? 0;
  if (order.quantity > STOCK) {
    return { ok: false, exception: 'OutOfStockException', message: `상품 ${productId}의 재고가 부족합니다` };
  }
  return { ok: true, value: { id: NEW_ORDER_ID, productId, quantity: order.quantity, status: 'ORDERED' } };
}

/* ------------------------------------------------------------------
   예외 처리기 사슬
   ------------------------------------------------------------------ */

/** 이 앱의 @RestControllerAdvice 가 받는 예외와 돌려주는 상태 코드 */
export const ADVICE: Record<string, number> = { OutOfStockException: 409 };

/** DefaultHandlerExceptionResolver 의 표에서 이 그림에 나오는 줄 */
export const STANDARD_STATUS: Record<string, number> = {
  HttpMediaTypeNotSupportedException: 415,
  HttpMediaTypeNotAcceptableException: 406,
  HttpMessageNotReadableException: 400,
  MethodArgumentNotValidException: 400,
};

export const REASON: Record<number, string> = {
  200: 'OK',
  400: 'Bad Request',
  406: 'Not Acceptable',
  409: 'Conflict',
  415: 'Unsupported Media Type',
  500: 'Internal Server Error',
};

/** 사슬을 앞에서부터 돌며 처음으로 예외를 풀어 주는 칸을 찾는다 */
export function resolveException(exception: string): { by: Resolver; status: number } | null {
  if (exception in ADVICE) return { by: 'handler', status: ADVICE[exception]! };
  // 둘째 칸: 이 앱에는 @ResponseStatus 가 붙은 예외가 없다
  if (exception in STANDARD_STATUS) return { by: 'standard', status: STANDARD_STATUS[exception]! };
  return null;
}

/* ------------------------------------------------------------------
   장면
   ------------------------------------------------------------------ */

/** 데이터의 모양 */
export type Kind = 'text' | 'method' | 'object' | 'pick' | 'error';

export const KIND_NAME: Record<Kind, string> = {
  text: '글자',
  method: '메서드',
  object: '자바 객체',
  pick: '고른 것',
  error: '예외',
};

export interface Line {
  text: string;
  /** changed: 기준 요청에서 바꾼 줄 */
  mark?: 'changed';
}

export interface Shape {
  kind: Kind;
  label: string;
  lines: Line[];
}

export interface Frame {
  at: Place;
  /** 이 자리에서 예외가 났는가 */
  failed: boolean;
  chip: string;
  title: string;
  body: string;
  /** 이 단계에 들어간 것. 없으면 나온 것만 보여 준다 */
  from?: Shape;
  /** 이 단계에서 나온 것 */
  to: Shape;
}

export interface HttpRequest {
  contentType: string;
  accept: string;
  body: string;
}

export type RequestPart = keyof HttpRequest;

export interface Run {
  frames: Frame[];
  /** 본선을 벗어난 정거장. 끝까지 갔으면 null */
  bend: Stop | null;
  exception: string | null;
  resolvedBy: Resolver | null;
  status: number;
  /** 컨트롤러 메서드가 불렸는가 */
  controllerCalled: boolean;
  /** 컨트롤러 메서드가 끝까지 실행됐는가 */
  controllerFinished: boolean;
}

const JSON_TYPE = 'application/json';

const shape = (kind: Kind, label: string, ...lines: (string | Line)[]): Shape => ({
  kind,
  label,
  lines: lines.map((line) => (typeof line === 'string' ? { text: line } : line)),
});

/** 자바 레코드의 toString 모양 */
const record = (name: string, fields: object): string =>
  `${name}[${Object.entries(fields)
    .map(([key, value]) => `${key}=${value}`)
    .join(', ')}]`;

const STANDARD_END: Partial<Record<Stop, string>> = {
  pick: '컨트롤러 메서드는 불리지 않았고 본문은 읽히지도 않았습니다. 이 응답은 상태 코드만 정해진 것이라 본문은 서블릿 컨테이너의 오류 페이지가 채웁니다. Spring Boot라면 /error가 status, error, path가 담긴 JSON을 만듭니다.',
  read: '컨트롤러 메서드는 불리지 않았습니다. 본문은 서블릿 컨테이너의 오류 페이지가 채웁니다. 로그에는 세 번째 처리기가 남긴 "Resolved [...HttpMessageNotReadableException: JSON parse error ...]" 경고 한 줄이 있습니다.',
  valid:
    '컨트롤러 메서드는 불리지 않았습니다. 겉으로는 깨진 JSON과 같은 400이지만 이번 예외에는 어느 필드가 어떤 규칙을 어겼는지가 들어 있습니다. @ExceptionHandler로 받으면 그 내용을 본문에 실어 보낼 수 있습니다.',
  nego: '클라이언트는 406을 받았지만 주문 43번은 이미 저장되어 있습니다. 응답을 쓰는 단계의 실패는 컨트롤러가 해 둔 일을 되돌리지 않습니다.',
};

/**
 * 요청 하나를 처음부터 끝까지 처리하고 그 과정을 장면으로 남긴다.
 * changed 는 기준 요청과 달라진 부분으로, 첫 장면에서 표시만 한다.
 */
export function run(request: HttpRequest, changed: RequestPart | null = null): Run {
  const frames: Frame[] = [];
  let controllerCalled = false;
  let controllerFinished = false;

  const mark = (part: RequestPart): Line['mark'] => (changed === part ? 'changed' : undefined);
  const line = (text: string, part: RequestPart): Line => {
    const m = mark(part);
    return m ? { text, mark: m } : { text };
  };

  /** 예외가 난 뒤: 사슬을 지나 응답으로 */
  const fail = (bend: Stop, exception: string, message: string, errorBody?: object): Run => {
    const thrown = shape('error', '던져진 예외', exception, message);
    const resolved = resolveException(exception);

    if (!resolved) {
      // 이 그림의 시나리오에는 없는 길. 아무도 풀지 못한 예외는 서블릿 컨테이너까지 올라간다.
      frames.push({
        at: 'out',
        failed: false,
        chip: '응답',
        title: '아무도 풀지 못해 500이 된다',
        body: '세 처리기 모두 이 예외를 풀지 못했습니다. 예외는 DispatcherServlet 밖으로 던져지고 서블릿 컨테이너가 500으로 응답합니다.',
        from: thrown,
        to: shape('text', 'HTTP 응답', 'HTTP/1.1 500', '', '(본문은 오류 페이지가 채운다)'),
      });
      return { frames, bend, exception, resolvedBy: null, status: 500, controllerCalled, controllerFinished };
    }

    const { by, status } = resolved;
    const statusText = `${status} ${REASON[status] ?? ''}`.trim();

    if (by === 'handler') {
      const body = errorBody ?? {};
      const negotiated = negotiate(request.accept, 'ErrorBody');
      frames.push({
        at: 'handler',
        failed: false,
        chip: '예외 처리',
        title: '첫 번째 처리기가 받아 줄 메서드를 찾았다',
        body: `ExceptionHandlerExceptionResolver가 컨트롤러 안을 먼저, 다음으로 @RestControllerAdvice를 뒤져 ${exception}을 받는 @ExceptionHandler 메서드를 찾습니다. 찾은 메서드는 컨트롤러 메서드와 같은 방식으로 불립니다. 돌려준 ResponseEntity는 다시 HttpMessageConverter를 거쳐 JSON이 됩니다.`,
        from: thrown,
        to: shape('object', '처리 메서드의 반환값', `ResponseEntity ${status}`, record('ErrorBody', body)),
      });
      frames.push({
        at: 'out',
        failed: false,
        chip: '응답',
        title: `${status} 응답으로 끝난다`,
        body: '예외로 끝난 요청도 마지막 걸음은 정상 요청과 같습니다. 자바 객체가 컨버터를 거쳐 JSON 글자가 됩니다. 받아 줄 @ExceptionHandler가 없었다면 예외는 남은 두 처리기도 지나쳐 Tomcat까지 올라가 500이 됩니다.',
        to: shape(
          'text',
          'HTTP 응답',
          `HTTP/1.1 ${status}`,
          `Content-Type: ${negotiated?.mediaType ?? JSON_TYPE}`,
          '',
          JSON.stringify(body),
        ),
      });
    } else {
      frames.push({
        at: by,
        failed: false,
        chip: '예외 처리',
        title: '세 번째 처리기가 상태 코드로 바꾼다',
        body: `예외는 HandlerExceptionResolver 사슬에 차례로 넘겨집니다. 첫째는 이 예외를 받는 @ExceptionHandler 메서드를 찾지만 이 앱에는 없습니다. 둘째는 예외에 붙은 @ResponseStatus를 찾는데 이 예외에는 없습니다. 셋째인 DefaultHandlerExceptionResolver가 표에서 ${exception}을 찾아 ${status}로 바꿉니다.`,
        from: thrown,
        to: shape('pick', '정해진 상태 코드', statusText),
      });
      frames.push({
        at: 'out',
        failed: false,
        chip: '응답',
        title: `${status} 응답으로 끝난다`,
        body: STANDARD_END[bend] ?? '컨트롤러 메서드는 불리지 않았습니다.',
        to: shape('text', 'HTTP 응답', `HTTP/1.1 ${status}`, '', '(본문은 오류 페이지가 채운다)'),
      });
    }

    return { frames, bend, exception, resolvedBy: by, status, controllerCalled, controllerFinished };
  };

  /* ---- 도착 ---- */
  frames.push({
    at: 'in',
    failed: false,
    chip: '도착',
    title: '아직은 글자일 뿐이다',
    body: 'Tomcat이 연결에서 읽어 낸 요청이 필터를 지나 DispatcherServlet에 도착했습니다. 지금은 요청 줄과 헤더와 본문으로 된 글자입니다. 여기서부터 단계를 지날 때마다 모양이 바뀝니다.',
    to: shape(
      'text',
      'HTTP 요청',
      'POST /orders HTTP/1.1',
      line(`Content-Type: ${request.contentType}`, 'contentType'),
      line(`Accept: ${request.accept}`, 'accept'),
      '',
      line(request.body, 'body'),
    ),
  });

  /* ---- 찾기 ---- */
  const passNote =
    request.contentType !== JSON_TYPE
      ? ' 매핑에 consumes를 적지 않았으므로 Content-Type이 무엇이든 여기는 통과합니다.'
      : request.accept !== JSON_TYPE
        ? ' 매핑에 produces를 적지 않았으므로 Accept가 무엇이든 여기는 통과합니다.'
        : ' 본문에는 아직 아무도 손대지 않았습니다.';
  frames.push({
    at: 'find',
    failed: false,
    chip: '메서드 찾기',
    title: '처리할 메서드를 찾는다',
    body: `RequestMappingHandlerMapping이 앱이 뜰 때 만들어 둔 표에서 POST /orders에 맞는 메서드를 찾습니다. 찾은 것은 HandlerMethod 하나이고 적용할 인터셉터 목록과 한 묶음으로 돌아옵니다.${passNote}`,
    from: shape('text', '요청 줄', 'POST /orders'),
    to: shape('method', 'HandlerMethod', 'OrderController#create(OrderRequest)'),
  });

  /* ---- 인자 채우기: 고르기 ---- */
  const asked = shape('text', '물어볼 것', `Content-Type: ${request.contentType}`, '인자 타입: OrderRequest');
  const reader = pickReader(request.contentType, 'OrderRequest');
  if (!reader) {
    const message = `Content-Type '${request.contentType}' is not supported`;
    frames.push({
      at: 'pick',
      failed: true,
      chip: '인자 채우기 · 고르기',
      title: '읽겠다는 컨버터가 없다',
      body: `"${request.contentType}을 OrderRequest로 읽을 수 있는가"라는 물음에 그렇다고 답하는 컨버터가 없습니다. 문자열 컨버터는 String만 만들 줄 알고 Jackson 컨버터는 JSON만 받습니다. 본문은 한 글자도 읽히지 않은 채 HttpMediaTypeNotSupportedException이 던져집니다.`,
      from: asked,
      to: shape('error', '던져진 예외', 'HttpMediaTypeNotSupportedException', message),
    });
    return fail('pick', 'HttpMediaTypeNotSupportedException', message);
  }
  frames.push({
    at: 'pick',
    failed: false,
    chip: '인자 채우기 · 고르기',
    title: '본문을 읽을 컨버터를 고른다',
    body: `HandlerAdapter가 메서드의 인자를 하나씩 채웁니다. @RequestBody가 붙은 인자는 본문에서 만들어야 하므로 등록된 HttpMessageConverter들에게 차례로 묻습니다. "${request.contentType}을 OrderRequest로 읽을 수 있는가." 처음으로 그렇다고 답한 컨버터가 맡습니다.`,
    from: asked,
    to: shape('pick', '고른 컨버터', reader.name),
  });

  /* ---- 인자 채우기: 읽기 ---- */
  const bodyText = shape('text', 'JSON 본문', request.body);
  const order = readBody(request.body);
  if (!order) {
    frames.push({
      at: 'read',
      failed: true,
      chip: '인자 채우기 · 읽기',
      title: 'JSON을 끝까지 읽지 못했다',
      body: 'Jackson이 본문을 읽다가 값이 있어야 할 자리에서 닫는 괄호를 만났습니다. 컨버터는 HttpMessageNotReadableException을 던집니다. 객체가 만들어지지 못했으므로 검증도 컨트롤러도 차례가 오지 않습니다.',
      from: bodyText,
      to: shape('error', '던져진 예외', 'HttpMessageNotReadableException', 'JSON parse error'),
    });
    return fail('read', 'HttpMessageNotReadableException', 'JSON parse error');
  }
  const orderText = record('OrderRequest', order);
  frames.push({
    at: 'read',
    failed: false,
    chip: '인자 채우기 · 읽기',
    title: 'JSON 글자가 자바 객체가 된다',
    body: '고른 컨버터가 본문을 읽어 OrderRequest 객체를 만듭니다. 들어오는 길에서 글자가 객체로 바뀌는 곳은 여기 한 군데입니다. 컨트롤러 코드는 이런 일이 있었다는 것조차 모릅니다.',
    from: bodyText,
    to: shape('object', 'OrderRequest', orderText),
  });

  /* ---- 인자 채우기: 검증 ---- */
  const rulesText = `규칙: ${RULES.map((rule) => `${rule.field} ${rule.annotation}`).join(', ')}`;
  const checked = shape('object', '검증할 객체', orderText, rulesText);
  const broken = validate(order);
  if (broken.length > 0) {
    const first = broken[0]!;
    const message = `${first.field}: ${first.annotation} 위반 (값 ${order[first.field]})`;
    frames.push({
      at: 'valid',
      failed: true,
      chip: '인자 채우기 · 검증',
      title: '객체는 만들어졌지만 규칙을 어겼다',
      body: `JSON은 문제없이 객체가 됐습니다. 그런데 ${first.field}가 ${order[first.field]}이라 ${first.annotation}을 어깁니다. 이 메서드는 바로 뒤 인자로 BindingResult를 받지 않으므로 MethodArgumentNotValidException이 던져집니다. 깨진 JSON과 같은 400이어도 예외와 실패한 자리가 다릅니다.`,
      from: checked,
      to: shape('error', '던져진 예외', 'MethodArgumentNotValidException', message),
    });
    return fail('valid', 'MethodArgumentNotValidException', message);
  }
  frames.push({
    at: 'valid',
    failed: false,
    chip: '인자 채우기 · 검증',
    title: '@Valid가 붙었으니 검증한다',
    body: `객체가 만들어진 직후 같은 인자 처리기 안에서 Bean Validation이 돕니다. OrderRequest에 적어 둔 규칙 ${RULES.length}개를 모두 통과했습니다. 이제 메서드에 넘길 인자가 다 채워졌습니다.`,
    from: checked,
    to: shape('pick', '검증 결과', `위반 ${broken.length}건`),
  });

  /* ---- 메서드 호출 ---- */
  controllerCalled = true;
  const args = shape('object', '채워진 인자', `create(${orderText})`);
  const result = createOrder(order);
  if (!result.ok) {
    frames.push({
      at: 'call',
      failed: true,
      chip: '메서드 호출',
      title: '컨트롤러가 예외를 던졌다',
      body: `서비스가 재고를 확인하다가 ${result.exception}을 던졌고 컨트롤러는 잡지 않았습니다. 예외는 HandlerAdapter를 빠져나와 DispatcherServlet까지 올라옵니다. 돌려준 값이 없으니 반환값 처리는 통째로 건너뜁니다.`,
      from: args,
      to: shape('error', '던져진 예외', result.exception, result.message),
    });
    return fail('call', result.exception, result.message, { code: 'OUT_OF_STOCK', message: result.message });
  }
  controllerFinished = true;
  const responseText = record('OrderResponse', result.value);
  const keepInMind = request.accept !== JSON_TYPE ? ' 주문이 이미 만들어졌다는 점을 기억해 두세요.' : ' 아직 JSON은 어디에도 없습니다.';
  frames.push({
    at: 'call',
    failed: false,
    chip: '메서드 호출',
    title: '컨트롤러 메서드가 실행된다',
    body: `채워진 인자로 OrderController.create()가 불립니다. 우리가 짠 코드가 실행되는 것은 전체에서 이 한 단계입니다. 서비스가 주문 ${result.value.id}번을 저장했고 메서드는 OrderResponse 객체를 돌려줍니다.${keepInMind}`,
    from: args,
    to: shape('object', '반환값', responseText),
  });

  /* ---- 반환값 처리: 형식 ---- */
  const producible = producibleTypes('OrderResponse').join(', ');
  const compared = shape('text', '맞대 볼 것', `Accept: ${request.accept}`, `쓸 수 있는 타입: ${producible}`);
  const negotiated = negotiate(request.accept, 'OrderResponse');
  if (!negotiated) {
    const message = `쓸 수 있는 타입: ${producible}`;
    frames.push({
      at: 'nego',
      failed: true,
      chip: '반환값 처리 · 형식',
      title: '겹치는 형식이 없다',
      body: `클라이언트는 ${request.accept}만 받겠다고 했는데 이 서버가 OrderResponse를 써 줄 수 있는 형식은 JSON뿐입니다. 겹치는 것이 없어 HttpMediaTypeNotAcceptableException이 던져집니다. 컨트롤러 메서드는 이미 끝까지 실행된 뒤입니다.`,
      from: compared,
      to: shape('error', '던져진 예외', 'HttpMediaTypeNotAcceptableException', message),
    });
    return fail('nego', 'HttpMediaTypeNotAcceptableException', message);
  }
  frames.push({
    at: 'nego',
    failed: false,
    chip: '반환값 처리 · 형식',
    title: '어떤 형식으로 쓸지 정한다',
    body: `@RestController의 반환값은 응답 본문에 쓸 내용입니다. 클라이언트가 Accept로 받겠다고 한 타입과 컨버터들이 OrderResponse를 써 줄 수 있는 타입을 맞대 봅니다. 겹치는 ${negotiated.mediaType}으로 정해집니다.`,
    from: compared,
    to: shape('pick', '정해진 형식과 컨버터', negotiated.mediaType, negotiated.converter.name),
  });

  /* ---- 반환값 처리: 쓰기 ---- */
  const json = JSON.stringify(result.value);
  frames.push({
    at: 'write',
    failed: false,
    chip: '반환값 처리 · 쓰기',
    title: '자바 객체가 JSON 글자가 된다',
    body: 'Jackson 컨버터가 OrderResponse를 JSON으로 바꿔 응답 본문에 씁니다. 인자를 읽을 때 쓴 장치를 방향만 뒤집어 쓰는 셈입니다. 응답은 이 자리, HandlerAdapter 안에서 이미 쓰입니다.',
    from: shape('object', '반환값', responseText),
    to: shape('text', 'JSON 본문', json),
  });

  /* ---- 응답 ---- */
  frames.push({
    at: 'out',
    failed: false,
    chip: '응답',
    title: '다시 글자가 되어 나간다',
    body: '글자로 들어온 요청이 메서드, 자바 객체, 또 다른 자바 객체를 거쳐 글자로 돌아왔습니다. 이 가운데 컨트롤러가 본 것은 자바 객체 둘입니다. 나머지 변환은 전부 DispatcherServlet 안의 부품들이 했습니다.',
    to: shape('text', 'HTTP 응답', 'HTTP/1.1 200', `Content-Type: ${negotiated.mediaType}`, '', json),
  });

  return { frames, bend: null, exception: null, resolvedBy: null, status: 200, controllerCalled, controllerFinished };
}

/* ------------------------------------------------------------------
   시나리오: 기준 요청에서 한 군데씩만 바꾼다
   ------------------------------------------------------------------ */

export const BASE_REQUEST: HttpRequest = {
  contentType: JSON_TYPE,
  accept: JSON_TYPE,
  body: '{"productId": 7, "quantity": 2}',
};

export type ScenarioId = 'ok' | 'unsupported' | 'broken' | 'invalid' | 'thrown' | 'unacceptable';

export const SCENARIO_ORDER: ScenarioId[] = ['ok', 'unsupported', 'broken', 'invalid', 'thrown', 'unacceptable'];

interface ScenarioSpec {
  label: string;
  /** 기준 요청에서 바꾼 것 */
  twist: string;
  changed: RequestPart | null;
  request: Partial<HttpRequest>;
}

const SPECS: Record<ScenarioId, ScenarioSpec> = {
  ok: { label: '정상', twist: '기준이 되는 요청입니다. 아무것도 바꾸지 않았습니다.', changed: null, request: {} },
  unsupported: {
    label: '415 본문 타입',
    twist: '본문은 그대로 두고 Content-Type만 text/plain으로 보냈습니다.',
    changed: 'contentType',
    request: { contentType: 'text/plain' },
  },
  broken: {
    label: '400 깨진 JSON',
    twist: '본문 JSON에서 quantity의 값을 빠뜨렸습니다.',
    changed: 'body',
    request: { body: '{"productId": 7, "quantity": }' },
  },
  invalid: {
    label: '400 검증 실패',
    twist: 'JSON 문법은 멀쩡한데 quantity가 0입니다. 규칙은 1 이상입니다.',
    changed: 'body',
    request: { body: '{"productId": 7, "quantity": 0}' },
  },
  thrown: {
    label: '컨트롤러 예외',
    twist: `quantity를 500으로 보냈습니다. 재고는 ${STOCK}개뿐입니다.`,
    changed: 'body',
    request: { body: '{"productId": 7, "quantity": 500}' },
  },
  unacceptable: {
    label: '406 응답 타입',
    twist: 'Accept로 application/xml을 요구했습니다. 이 서버에는 XML 컨버터가 없습니다.',
    changed: 'accept',
    request: { accept: 'application/xml' },
  },
};

export interface Scenario extends Run {
  id: ScenarioId;
  label: string;
  twist: string;
  request: HttpRequest;
}

function build(id: ScenarioId): Scenario {
  const spec = SPECS[id];
  const request: HttpRequest = { ...BASE_REQUEST, ...spec.request };
  return { id, label: spec.label, twist: spec.twist, request, ...run(request, spec.changed) };
}

export const SCENARIOS: Record<ScenarioId, Scenario> = {
  ok: build('ok'),
  unsupported: build('unsupported'),
  broken: build('broken'),
  invalid: build('invalid'),
  thrown: build('thrown'),
  unacceptable: build('unacceptable'),
};

/** 본선에서 아래로 갈라지는 길과 그 길에 붙이는 이름표 */
export const DROPS: { stop: Stop; label: string }[] = [
  { stop: 'pick', label: '415' },
  { stop: 'read', label: '400' },
  { stop: 'valid', label: '400' },
  { stop: 'call', label: '예외' },
  { stop: 'nego', label: '406' },
];

/* ------------------------------------------------------------------
   그림이 물어보는 것: 지금 장면까지 어디를 지나왔는가
   ------------------------------------------------------------------ */

export interface Track {
  /** 본선에서 가장 멀리 간 정거장의 번호 (STOPS 기준) */
  reached: number;
  /** 예외가 난 정거장. 아직 안 났으면 null */
  failedAt: Stop | null;
  /** 예외 길로 들어섰는가 */
  dropped: boolean;
  /** 사슬에서 예외를 푼 칸의 번호. 사슬에 들어서기 전이면 -1 */
  chain: number;
  /** 사슬을 지나 응답으로 나갔는가 */
  exited: boolean;
  /** 응답이 나갔는가 */
  done: boolean;
}

export function trackAt(scenario: Run, step: number): Track {
  const frame = scenario.frames[Math.max(0, Math.min(step, scenario.frames.length - 1))]!;
  const bendIndex = scenario.bend ? STOPS.indexOf(scenario.bend) : -1;
  const onResolver = !isStop(frame.at);
  const done = frame.at === 'out';
  const exited = done && scenario.bend !== null;
  const dropped = onResolver || exited;
  const reached = dropped ? bendIndex : STOPS.indexOf(frame.at as Stop);
  const failedAt = scenario.bend && (dropped || frame.failed) ? scenario.bend : null;
  const chain = dropped && scenario.resolvedBy ? RESOLVERS.indexOf(scenario.resolvedBy) : -1;
  return { reached, failedAt, dropped, chain, exited, done };
}
