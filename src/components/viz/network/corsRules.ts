/**
 * "서버는 200을 보냈는데 브라우저가 버렸다" 그림의 규칙.
 * 요청 쪽 선택(출처 관계, 메서드, 본문, Authorization, credentials)과 서버가 붙이는 CORS 응답 헤더를 받아
 * 브라우저가 무엇을 보내고 어디서 막는지, 서버가 무엇을 받는지, JS가 무엇을 받는지 계산한다.
 *
 * 규칙은 WHATWG Fetch 명세의 CORS-safelisted method, CORS-safelisted request-header,
 * CORS-unsafe request-header names, CORS-preflight fetch, CORS check 를 따랐다.
 * 한 곳만 명세와 다르게 두었다. 명세는 Authorization 을 Access-Control-Allow-Headers: * 로 허용하지 않지만
 * 검증한 Chromium 156 은 허용했다. 그림은 실제 브라우저의 결과를 따르고 authWildcard 로 그 사실을 알린다.
 * 결과와 콘솔 문구는 Chromium 156.0.8078.100 에서 서버 두 개를 띄워 모든 조합을 돌려 본 것과 대조했다.
 * 화면과 무관한 순수 함수만 둔다.
 */

export type Caller = 'browser' | 'curl';
export type Relation = 'same' | 'port' | 'subdomain';
export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
export type BodyType = 'none' | 'text' | 'json';

export interface RequestSpec {
  caller: Caller;
  relation: Relation;
  method: Method;
  body: BodyType;
  /** Authorization 헤더를 붙이는가 */
  auth: boolean;
  /** credentials: 'include' 인가 (아니면 기본값 'same-origin') */
  credentials: boolean;
}

export type AllowOrigin = 'none' | 'star' | 'exact';
export type AllowMethods = 'none' | 'basic' | 'all' | 'star';
export type AllowHeaders = 'none' | 'ct' | 'ctauth' | 'star';

export interface ServerSpec {
  origin: AllowOrigin;
  methods: AllowMethods;
  headers: AllowHeaders;
  /** Access-Control-Allow-Credentials: true 를 붙이는가 */
  credentials: boolean;
}

export const METHODS: Method[] = ['GET', 'POST', 'PUT', 'DELETE'];
export const RELATIONS: Relation[] = ['same', 'port', 'subdomain'];
export const BODIES: BodyType[] = ['none', 'text', 'json'];
export const ALLOW_ORIGINS: AllowOrigin[] = ['none', 'star', 'exact'];
export const ALLOW_METHODS: AllowMethods[] = ['none', 'basic', 'all', 'star'];
export const ALLOW_HEADERS: AllowHeaders[] = ['none', 'ct', 'ctauth', 'star'];

export const RELATION_LABEL: Record<Relation, string> = { same: '같은 출처', port: '포트만 다름', subdomain: '하위 도메인 다름' };
export const BODY_LABEL: Record<BodyType, string> = { none: '본문 없음', text: 'text/plain', json: 'application/json' };
export const CONTENT_TYPE: Record<BodyType, string | null> = { none: null, text: 'text/plain', json: 'application/json' };

export const ALLOW_METHODS_VALUE: Record<AllowMethods, string | null> = {
  none: null,
  basic: 'GET, POST',
  all: 'GET, POST, PUT, DELETE',
  star: '*',
};
export const ALLOW_HEADERS_VALUE: Record<AllowHeaders, string | null> = {
  none: null,
  ct: 'Content-Type',
  ctauth: 'Content-Type, Authorization',
  star: '*',
};

/** 그림에 쓰는 예시 주소. 검산 스크립트는 실제로 띄운 주소를 넘긴다. */
export interface Names {
  page: string;
  api: Record<Relation, string>;
  path: string;
}
export const EXAMPLE_NAMES: Names = {
  page: 'https://shop.example.com',
  api: { same: 'https://shop.example.com', port: 'https://shop.example.com:8443', subdomain: 'https://api.example.com' },
  path: '/api/orders',
};

export function allowOriginValue(o: AllowOrigin, page: string): string | null {
  return o === 'none' ? null : o === 'star' ? '*' : page;
}

/* ------------------------------------------------------------------ */
/* 명세의 목록                                                          */
/* ------------------------------------------------------------------ */

/** CORS-safelisted method */
const SAFE_METHODS: string[] = ['GET', 'HEAD', 'POST'];

/** 메서드 이름을 읽었을 때 받침이 있는가 (겟, 포스트, 풋, 딜리트) */
const HAS_FINAL: Record<Method, boolean> = { GET: true, POST: false, PUT: true, DELETE: false };
const topic = (m: Method) => m + (HAS_FINAL[m] ? '은' : '는');

/** GET 에는 본문을 실을 수 없다 (fetch 가 TypeError 를 던진다). 그림에서는 본문 선택을 막는다. */
export function normalize(req: RequestSpec): RequestSpec {
  return req.method === 'GET' && req.body !== 'none' ? { ...req, body: 'none' } : req;
}

/**
 * CORS-unsafe request-header names: 허용 목록에 들지 않는 요청 헤더 이름을 소문자로 바꿔 정렬한 것.
 * Content-Type 은 text/plain, multipart/form-data, application/x-www-form-urlencoded 일 때만 허용 목록에 든다.
 */
export function unsafeHeaderNames(req: RequestSpec): string[] {
  const names: string[] = [];
  if (req.auth) names.push('authorization');
  if (req.body === 'json') names.push('content-type');
  return names.sort();
}

function parseList(v: string | null): string[] {
  return v === null ? [] : v.split(',').map((s) => s.trim()).filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* 검사                                                                 */
/* ------------------------------------------------------------------ */

export type FailCode = 'no-acao' | 'star-credentials' | 'no-acac' | 'method' | 'header';

export interface Failure {
  code: FailCode;
  /** method 나 header 일 때 걸린 이름 */
  name?: string;
}

/** CORS check: Access-Control-Allow-Origin 과 Access-Control-Allow-Credentials 를 본다 */
export function corsCheck(server: ServerSpec, credentials: boolean): Failure | null {
  if (server.origin === 'none') return { code: 'no-acao' };
  if (server.origin === 'star') return credentials ? { code: 'star-credentials' } : null;
  if (!credentials) return null;
  return server.credentials ? null : { code: 'no-acac' };
}

/**
 * 사전 요청의 응답 검사. 명세의 CORS-preflight fetch 순서대로
 * CORS check, Allow-Methods, Allow-Headers 를 본다.
 * credentials: 'include' 이면 * 는 와일드카드가 아니라 글자 그대로의 이름이다.
 */
export function preflightCheck(req: RequestSpec, server: ServerSpec): Failure | null {
  const c = corsCheck(server, req.credentials);
  if (c) return c;
  const methods = parseList(ALLOW_METHODS_VALUE[server.methods]);
  if (!methods.includes(req.method) && !SAFE_METHODS.includes(req.method) && (req.credentials || !methods.includes('*'))) {
    return { code: 'method', name: req.method };
  }
  const allowed = parseList(ALLOW_HEADERS_VALUE[server.headers]).map((s) => s.toLowerCase());
  for (const name of unsafeHeaderNames(req)) {
    if (!allowed.includes(name) && (req.credentials || !allowed.includes('*'))) return { code: 'header', name };
  }
  return null;
}

/**
 * Chromium 이 콘솔에 남기는 까닭 (문구 'has been blocked by CORS policy: ' 뒤쪽).
 * 검증 환경에서 각 경우를 실제로 띄워 받아 적었다.
 */
export function consoleReason(f: Failure, atPreflight: boolean): string {
  const pre = atPreflight ? "Response to preflight request doesn't pass access control check: " : '';
  switch (f.code) {
    case 'no-acao':
      return `${pre}No 'Access-Control-Allow-Origin' header is present on the requested resource.`;
    case 'star-credentials':
      return `${pre}The value of the 'Access-Control-Allow-Origin' header in the response must not be the wildcard '*' when the request's credentials mode is 'include'.`;
    case 'no-acac':
      return `${pre}The value of the 'Access-Control-Allow-Credentials' header in the response is '' which must be 'true' when the request's credentials mode is 'include'.`;
    case 'method':
      return `Method ${f.name} is not allowed by Access-Control-Allow-Methods in preflight response.`;
    case 'header':
      return `Request header field ${f.name} is not allowed by Access-Control-Allow-Headers in preflight response.`;
  }
}

/* ------------------------------------------------------------------ */
/* 결과                                                                 */
/* ------------------------------------------------------------------ */

export type Lane = 'js' | 'browser' | 'server';

export type Event =
  | { kind: 'msg'; from: Lane; to: Lane; title: string; lines: string[]; tone: 'plain' | 'preflight' | 'ok' | 'bad' | 'skip' }
  | { kind: 'note'; lane: Lane; title: string; sub?: string; tone: 'good' | 'bad' | 'info' | 'warn' };

export interface Outcome {
  req: RequestSpec;
  /** 페이지와 API 의 출처가 다른가 (curl 이면 false) */
  cross: boolean;
  /** 사전 요청(OPTIONS)이 나가는가 */
  preflight: boolean;
  /** 사전 요청이 필요한 까닭 */
  preflightWhy: string[];
  /** 사전 요청에 실리는 두 헤더 값 */
  acrm: string | null;
  acrh: string | null;
  /** 본 요청이 서버에 닿아 처리되는가 */
  actualSent: boolean;
  /** 본 요청에 Origin 헤더가 붙는가 */
  sendsOrigin: boolean;
  /** JS 가 응답을 받는가. false 면 fetch 가 TypeError 로 실패한다 */
  jsOk: boolean;
  fail: Failure | null;
  failAt: 'preflight' | 'response' | null;
  /** Authorization 을 Allow-Headers: * 만으로 통과시켰다 (명세는 막는 경우) */
  authWildcard: boolean;
  events: Event[];
  serverLog: { text: string; dim?: boolean }[];
  consoleLines: { text: string; tone: 'ok' | 'bad' | 'plain' }[];
  title: string;
  body: string;
}

const FAIL_SHORT: Record<FailCode, (f: Failure) => string> = {
  'no-acao': () => 'Allow-Origin이 없음',
  'star-credentials': () => "credentials와 '*'는 함께 못 씀",
  'no-acac': () => 'Allow-Credentials: true가 없음',
  method: (f) => `${f.name} 메서드가 Allow-Methods에 없음`,
  header: (f) => `${f.name} 헤더가 Allow-Headers에 없음`,
};

function failSentence(f: Failure, server: ServerSpec, req: RequestSpec): string {
  switch (f.code) {
    case 'no-acao':
      return '응답에 Access-Control-Allow-Origin이 없습니다.';
    case 'star-credentials':
      return "credentials: 'include'로 보낸 요청에는 Access-Control-Allow-Origin: * 가 통하지 않습니다. 페이지의 출처를 그대로 적어 돌려줘야 합니다.";
    case 'no-acac':
      return "credentials: 'include'로 보낸 요청은 출처가 맞아도 Access-Control-Allow-Credentials: true가 함께 있어야 합니다.";
    case 'method':
      return (
        `${f.name} 메서드가 Access-Control-Allow-Methods에 없습니다.` +
        (server.methods === 'star' && req.credentials ? " credentials: 'include'인 요청에서는 * 가 모든 메서드라는 뜻을 잃고 이름이 *인 메서드 하나로 읽힙니다." : '')
      );
    case 'header':
      return (
        `${f.name} 헤더가 Access-Control-Allow-Headers에 없습니다.` +
        (server.headers === 'star' && req.credentials ? " credentials: 'include'인 요청에서는 * 가 모든 헤더라는 뜻을 잃습니다." : '')
      );
  }
}

export function simulate(input: RequestSpec, server: ServerSpec, names: Names = EXAMPLE_NAMES): Outcome {
  const req = normalize(input);
  const page = names.page;
  const target = names.api[req.relation];
  const reqLine = `${req.method} ${names.path}`;
  const ct = CONTENT_TYPE[req.body];
  const acao = allowOriginValue(server.origin, page);
  const acam = ALLOW_METHODS_VALUE[server.methods];
  const acah = ALLOW_HEADERS_VALUE[server.headers];
  const acac = server.credentials ? 'true' : null;

  const appHeaders = [...(ct ? [`Content-Type: ${ct}`] : []), ...(req.auth ? ['Authorization: Bearer …'] : [])];
  const corsLines = (all: boolean) => {
    const out: string[] = [];
    if (acao !== null) out.push(`Access-Control-Allow-Origin: ${acao}`);
    if (all && acam !== null) out.push(`Access-Control-Allow-Methods: ${acam}`);
    if (all && acah !== null) out.push(`Access-Control-Allow-Headers: ${acah}`);
    if (acac !== null) out.push(`Access-Control-Allow-Credentials: ${acac}`);
    return out.length ? out : ['(CORS 헤더 없음)'];
  };

  /* ---- curl: 브라우저가 없다 ---- */
  if (req.caller === 'curl') {
    return {
      req,
      cross: false,
      preflight: false,
      preflightWhy: [],
      acrm: null,
      acrh: null,
      actualSent: true,
      sendsOrigin: false,
      jsOk: true,
      fail: null,
      failAt: null,
      authWildcard: false,
      events: [
        { kind: 'msg', from: 'js', to: 'server', title: reqLine, lines: appHeaders.length ? appHeaders : ['(Origin 헤더 없음)'], tone: 'plain' },
        { kind: 'note', lane: 'server', title: '요청을 처리함', sub: '200 응답', tone: 'info' },
        { kind: 'msg', from: 'server', to: 'js', title: '200 OK', lines: corsLines(false), tone: 'ok' },
        { kind: 'note', lane: 'js', title: '응답을 그대로 받음', sub: 'CORS 헤더는 읽지 않음', tone: 'good' },
      ],
      serverLog: [{ text: `${reqLine}  200` }],
      consoleLines: [
        { text: 'HTTP/1.1 200 OK', tone: 'ok' },
        { text: '{"ok":true}', tone: 'plain' },
      ],
      title: 'curl에는 CORS가 없다',
      body:
        '같은 요청을 curl로 보내면 사전 요청도 응답 검사도 없습니다. curl은 Origin 헤더를 붙이지 않고 응답의 Access-Control-* 헤더도 읽지 않습니다. ' +
        'CORS는 브라우저가 한 페이지의 스크립트에게 다른 출처의 응답을 보여 줄지 정하는 규칙이라서 브라우저 밖의 호출에는 적용되지 않습니다. 서버끼리 부르는 호출도 마찬가지입니다.',
    };
  }

  const cross = req.relation !== 'same';
  // 다른 출처면 늘, 같은 출처라도 GET 과 HEAD 가 아니면 Origin 이 붙는다 (그림의 메서드에는 HEAD 가 없다)
  const sendsOrigin = cross || req.method !== 'GET';
  const cookieLine = req.credentials || !cross ? ['Cookie: sid=…'] : [];
  const actualLines = [...(sendsOrigin ? [`Origin: ${page}`] : []), ...appHeaders, ...cookieLine];
  const call: Event = { kind: 'msg', from: 'js', to: 'browser', title: 'fetch() 호출', lines: [], tone: 'plain' };

  /* ---- 같은 출처: CORS 가 끼어들지 않는다 ---- */
  if (!cross) {
    return {
      req,
      cross,
      preflight: false,
      preflightWhy: [],
      acrm: null,
      acrh: null,
      actualSent: true,
      sendsOrigin,
      jsOk: true,
      fail: null,
      failAt: null,
      authWildcard: false,
      events: [
        call,
        { kind: 'msg', from: 'browser', to: 'server', title: reqLine, lines: actualLines.length ? actualLines : ['(CORS 관련 헤더 없음)'], tone: 'plain' },
        { kind: 'note', lane: 'server', title: '요청을 처리함', sub: '200 응답', tone: 'info' },
        { kind: 'msg', from: 'server', to: 'browser', title: '200 OK', lines: corsLines(false), tone: 'plain' },
        { kind: 'note', lane: 'browser', title: '같은 출처: 검사하지 않음', tone: 'good' },
        { kind: 'msg', from: 'browser', to: 'js', title: 'Response 200', lines: [], tone: 'ok' },
      ],
      serverLog: [{ text: `${reqLine}  200` }],
      consoleLines: [{ text: 'res.status → 200', tone: 'ok' }],
      title: '같은 출처라 CORS가 끼어들지 않는다',
      body:
        `페이지와 API가 scheme, 호스트, 포트까지 모두 같아서 브라우저는 사전 요청도 응답 검사도 하지 않습니다. 메서드나 헤더를 무엇으로 바꿔도 결과는 같고 응답의 Access-Control-* 헤더는 읽지 않습니다.` +
        (sendsOrigin ? ` ${req.method}처럼 GET과 HEAD가 아닌 요청에는 같은 출처라도 Origin 헤더가 붙습니다.` : ''),
    };
  }

  /* ---- 다른 출처 ---- */
  const unsafe = unsafeHeaderNames(req);
  const methodUnsafe = !SAFE_METHODS.includes(req.method);
  const preflight = methodUnsafe || unsafe.length > 0;
  const preflightWhy = [
    ...(methodUnsafe ? [`${topic(req.method)} 사전 요청 없이 보낼 수 있는 메서드(GET, HEAD, POST)에 들지 않습니다.`] : []),
    ...(req.body === 'json' ? ['Content-Type: application/json은 허용된 세 가지(text/plain, multipart/form-data, application/x-www-form-urlencoded)에 없습니다.'] : []),
    ...(req.auth ? ['Authorization은 허용 목록에 없는 헤더입니다.'] : []),
  ];
  const acrh = unsafe.length ? unsafe.join(',') : null;
  const events: Event[] = [call];
  const serverLog: Outcome['serverLog'] = [];
  const blocked = (f: Failure, atPreflight: boolean): Outcome['consoleLines'] => [
    { text: `Access to fetch at '${target}${names.path}' from origin '${page}' has been blocked by CORS policy: ${consoleReason(f, atPreflight)}`, tone: 'bad' },
    { text: 'catch (e) → TypeError: Failed to fetch', tone: 'bad' },
  ];
  const whyText = preflightWhy.join(' ');

  if (preflight) {
    const pf = preflightCheck(req, server);
    const authWildcard = !pf && req.auth && server.headers === 'star';
    events.push(
      {
        kind: 'msg',
        from: 'browser',
        to: 'server',
        title: `OPTIONS ${names.path}  (사전 요청)`,
        lines: [`Origin: ${page}`, `Access-Control-Request-Method: ${req.method}`, ...(acrh ? [`Access-Control-Request-Headers: ${acrh}`] : [])],
        tone: 'preflight',
      },
      { kind: 'msg', from: 'server', to: 'browser', title: '204 No Content', lines: corsLines(true), tone: 'preflight' },
    );
    serverLog.push({ text: `OPTIONS ${names.path}  204` });

    if (pf) {
      events.push(
        { kind: 'note', lane: 'browser', title: '✗ 사전 요청 실패', sub: FAIL_SHORT[pf.code](pf), tone: 'bad' },
        { kind: 'msg', from: 'browser', to: 'server', title: reqLine, lines: ['보내지 않음'], tone: 'skip' },
        { kind: 'msg', from: 'browser', to: 'js', title: 'TypeError', lines: [], tone: 'bad' },
      );
      serverLog.push({ text: `(${req.method} 요청은 오지 않음)`, dim: true });
      return {
        req,
        cross,
        preflight,
        preflightWhy,
        acrm: req.method,
        acrh,
        actualSent: false,
        sendsOrigin,
        jsOk: false,
        fail: pf,
        failAt: 'preflight',
        authWildcard: false,
        events,
        serverLog,
        consoleLines: blocked(pf, true),
        title: '사전 요청에서 막혀 본 요청은 나가지 않았다',
        body: `${whyText} 그래서 브라우저가 먼저 OPTIONS로 물었는데 ${failSentence(pf, server, req)} 브라우저는 ${req.method} 요청을 아예 보내지 않았고 서버 로그에는 OPTIONS 한 줄만 남습니다. 서버의 처리 코드는 실행되지 않았습니다.`,
      };
    }

    events.push(
      { kind: 'note', lane: 'browser', title: authWildcard ? '⚠ 사전 요청 통과' : '✓ 사전 요청 통과', sub: authWildcard ? 'Authorization을 * 로 통과 (명세는 막음)' : undefined, tone: authWildcard ? 'warn' : 'good' },
      { kind: 'msg', from: 'browser', to: 'server', title: reqLine, lines: actualLines, tone: 'plain' },
      { kind: 'note', lane: 'server', title: '요청을 처리함', sub: '200 응답', tone: 'info' },
      { kind: 'msg', from: 'server', to: 'browser', title: '200 OK', lines: corsLines(false), tone: 'plain' },
      { kind: 'note', lane: 'browser', title: '✓ 응답 검사 통과', tone: 'good' },
      { kind: 'msg', from: 'browser', to: 'js', title: 'Response 200', lines: [], tone: 'ok' },
    );
    serverLog.push({ text: `${reqLine}  200` });
    return {
      req,
      cross,
      preflight,
      preflightWhy,
      acrm: req.method,
      acrh,
      actualSent: true,
      sendsOrigin,
      jsOk: true,
      fail: null,
      failAt: null,
      authWildcard,
      events,
      serverLog,
      consoleLines: [{ text: 'res.status → 200', tone: 'ok' }],
      title: authWildcard ? '통과했지만 명세대로라면 막히는 조합' : '사전 요청을 통과해 본 요청이 나갔다',
      body: authWildcard
        ? `${whyText} 서버가 Access-Control-Allow-Headers: * 로 답했고 검증한 Chromium 156은 Authorization까지 허용해 본 요청을 보냈습니다. 그런데 Fetch 명세와 MDN은 Authorization이 * 에 포함되지 않는다고 적고 있습니다. 브라우저에 따라 막힐 수 있으니 Authorization은 이름을 적어 허용합니다.`
        : `${whyText} 그래서 브라우저가 먼저 OPTIONS로 물었고 서버의 답이 메서드와 헤더를 모두 허용했습니다. 브라우저는 그제야 ${req.method} 요청을 보냈고 응답도 출처 검사를 통과해 JS에 넘어갔습니다.`,
    };
  }

  // 사전 요청 없이 곧바로 나가는 요청 (MDN 이 '단순 요청'이라 부르는 것)
  events.push(
    { kind: 'msg', from: 'browser', to: 'server', title: reqLine, lines: actualLines, tone: 'plain' },
    { kind: 'note', lane: 'server', title: '요청을 처리함', sub: '200 응답', tone: 'info' },
    { kind: 'msg', from: 'server', to: 'browser', title: '200 OK', lines: corsLines(false), tone: 'plain' },
  );
  serverLog.push({ text: `${reqLine}  200` });
  const rf = corsCheck(server, req.credentials);
  if (rf) {
    events.push(
      { kind: 'note', lane: 'browser', title: '✗ 응답 검사 실패', sub: FAIL_SHORT[rf.code](rf), tone: 'bad' },
      { kind: 'msg', from: 'browser', to: 'js', title: 'TypeError', lines: [], tone: 'bad' },
    );
    return {
      req,
      cross,
      preflight,
      preflightWhy,
      acrm: null,
      acrh: null,
      actualSent: true,
      sendsOrigin,
      jsOk: false,
      fail: rf,
      failAt: 'response',
      authWildcard: false,
      events,
      serverLog,
      consoleLines: blocked(rf, false),
      title: '서버는 처리했는데 JS는 응답을 못 읽는다',
      body:
        `이 요청은 메서드(${req.method})와 헤더가 모두 허용 목록 안에 있어서 사전 요청 없이 곧바로 서버로 갑니다. 서버는 요청을 처리해 200을 돌려줬고 로그에도 그렇게 남습니다. ` +
        `그런데 ${failSentence(rf, server, req)} 브라우저는 받은 응답을 버리고 JS에는 TypeError만 건넵니다. 막힌 것은 응답을 읽는 일이고 서버에서 일어난 일은 이미 일어났습니다.`,
    };
  }
  events.push(
    { kind: 'note', lane: 'browser', title: '✓ 응답 검사 통과', tone: 'good' },
    { kind: 'msg', from: 'browser', to: 'js', title: 'Response 200', lines: [], tone: 'ok' },
  );
  return {
    req,
    cross,
    preflight,
    preflightWhy,
    acrm: null,
    acrh: null,
    actualSent: true,
    sendsOrigin,
    jsOk: true,
    fail: null,
    failAt: null,
    authWildcard: false,
    events,
    serverLog,
    consoleLines: [{ text: 'res.status → 200', tone: 'ok' }],
    title: '응답 헤더가 허락해서 JS가 응답을 읽는다',
    body:
      `이 요청은 메서드(${req.method})와 헤더가 모두 허용 목록 안에 있어서 사전 요청 없이 곧바로 서버로 갑니다. 응답의 Access-Control-Allow-Origin이 ${acao === '*' ? '* 라서' : '페이지 출처와 같아서'} 브라우저가 응답을 JS에 넘겼습니다.` +
      (req.credentials ? " credentials: 'include'라서 Access-Control-Allow-Credentials: true도 함께 확인했습니다." : ''),
  };
}
