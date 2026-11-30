/**
 * "Tomcat 안에서 요청이 지나가는 길" 그림의 내용.
 * Tomcat 은 상자 안에 상자가 든 구조다: Engine ⊃ Host ⊃ Context ⊃ Wrapper(서블릿).
 * 요청은 바깥에서 안으로 들어가며, 층마다 주소의 서로 다른 부분을 보고 다음 상자를 고른다.
 */

/** 주소를 이루는 조각 */
export type UrlPart = 'scheme' | 'host' | 'port' | 'context' | 'rest';
/** 그림 속 상자 */
export type Box = 'connector' | 'engine' | 'host' | 'context' | 'wrapper' | 'dispatcher' | 'controller';

export type Setup = 'war' | 'boot';

export interface SetupInfo {
  label: string;
  url: Record<UrlPart, string>;
  /** 상자마다 붙는 작은 글씨 */
  detail: Record<Box, string>;
}

export const SETUPS: Record<Setup, SetupInfo> = {
  war: {
    label: '외장 Tomcat에 WAR 배포',
    url: { scheme: 'http://', host: 'shop.example.com', port: ':8080', context: '/store', rest: '/orders/42' },
    detail: {
      connector: '8080 포트',
      engine: '이름: Catalina',
      host: 'shop.example.com',
      context: '/store  (store.war)',
      wrapper: '서블릿 매핑  /',
      dispatcher: 'Spring의 입구',
      controller: 'getOrder(42)',
    },
  },
  boot: {
    label: 'Spring Boot 내장 Tomcat',
    url: { scheme: 'http://', host: 'localhost', port: ':8080', context: '', rest: '/orders/42' },
    detail: {
      connector: '8080 포트',
      engine: '이름: Tomcat',
      host: 'localhost  (하나뿐)',
      context: '경로 없음  (앱 하나뿐)',
      wrapper: '서블릿 매핑  /',
      dispatcher: 'Spring의 입구',
      controller: 'getOrder(42)',
    },
  },
};

export const BOX_NAME: Record<Box, string> = {
  connector: 'Connector',
  engine: 'Engine',
  host: 'Host',
  context: 'Context',
  wrapper: 'Wrapper',
  dispatcher: 'DispatcherServlet',
  controller: 'OrderController',
};

export interface Stage {
  /** 지금 요청이 있는 상자. null 이면 아직 Tomcat 밖 */
  at: Box | null;
  /** 이 층이 들여다보는 주소 조각 */
  reads: UrlPart[];
  /** 응답이 돌아가는 중인지 */
  returning?: boolean;
  chip: string;
  title: string;
  body: Record<Setup, string>;
}

const same = (text: string): Record<Setup, string> => ({ war: text, boot: text });

export const STAGES: Stage[] = [
  {
    at: null,
    reads: [],
    chip: '출발',
    title: '주소 하나에 길이 다 들어 있다',
    body: same(
      '브라우저가 이 주소로 요청을 보냅니다. Tomcat은 주소를 조각조각 나눠서, 층을 하나 내려갈 때마다 조각 하나를 보고 갈 곳을 정합니다.',
    ),
  },
  {
    at: 'connector',
    reads: ['port'],
    chip: '포트',
    title: 'Connector: 연결을 받아 요청 객체로 바꾼다',
    body: same(
      '커넥터는 포트 하나를 맡아 연결을 받고, 흘러들어온 HTTP 글자를 읽어 요청 객체로 만듭니다. 네트워크를 직접 만지는 것은 여기까지입니다. 이 뒤로는 모두 객체를 주고받는 평범한 메서드 호출입니다.',
    ),
  },
  {
    at: 'engine',
    reads: [],
    chip: '엔진',
    title: 'Engine: 모든 요청이 모이는 곳',
    body: same(
      '엔진은 요청 처리 전체를 맡는 가장 바깥 상자입니다. 커넥터가 8080과 8443 두 개여도 요청은 모두 이 엔진 하나로 모입니다. 엔진은 요청을 직접 처리하지 않고 알맞은 Host로 넘깁니다.',
    ),
  },
  {
    at: 'host',
    reads: ['host'],
    chip: '호스트 이름',
    title: 'Host: 도메인 이름으로 고른다',
    body: {
      war: '주소의 도메인 이름을 보고 Host를 고릅니다. Tomcat 하나가 shop.example.com과 admin.example.com을 함께 서비스할 수 있는 것이 이 층 덕분입니다. 맞는 이름이 없으면 기본 Host로 갑니다.',
      boot: 'Spring Boot의 내장 Tomcat에는 Host가 localhost 하나뿐입니다. 어떤 도메인으로 들어오든 전부 이 Host로 갑니다. 고를 것이 없으니 있는 줄도 모르고 지나갑니다.',
    },
  },
  {
    at: 'context',
    reads: ['context'],
    chip: '경로 앞부분',
    title: 'Context: 웹 애플리케이션 하나',
    body: {
      war: '경로의 앞부분 /store를 보고 Context를 고릅니다. Context는 웹 애플리케이션 하나, 곧 WAR 파일 하나입니다. 앱마다 클래스 로더가 따로라서 같은 Tomcat 안에서도 서로의 클래스를 보지 못합니다.',
      boot: '내장 Tomcat에는 Context도 하나뿐이고 경로가 비어 있습니다. 그래서 주소에 앱 이름이 붙지 않습니다. server.servlet.context-path를 설정하면 그제야 앞부분이 생깁니다.',
    },
  },
  {
    at: 'wrapper',
    reads: ['rest'],
    chip: '남은 경로',
    title: 'Wrapper: 서블릿 하나를 감싼 상자',
    body: same(
      '남은 경로를 서블릿 매핑과 맞춰 봅니다. Spring 앱에는 서블릿이 사실상 DispatcherServlet 하나이고 매핑이 / 이므로, 무엇이 오든 여기로 옵니다. 서블릿을 부르기 직전에 필터들이 차례로 실행됩니다.',
    ),
  },
  {
    at: 'dispatcher',
    reads: ['rest'],
    chip: '여기부터 Spring',
    title: 'DispatcherServlet: Tomcat과 Spring의 경계',
    body: same(
      'Tomcat이 DispatcherServlet의 service()를 부르는 순간 주도권이 Spring으로 넘어갑니다. Tomcat의 일은 "어느 서블릿인가"까지이고, 그 안에서 어느 컨트롤러로 갈지는 Tomcat이 알지 못합니다.',
    ),
  },
  {
    at: 'controller',
    reads: ['rest'],
    chip: '컨트롤러',
    title: '컨트롤러 메서드가 실행된다',
    body: same(
      'Spring이 같은 경로 /orders/42를 다시 읽어 @GetMapping("/orders/{id}")가 붙은 메서드를 찾아 부릅니다. 주소의 마지막 조각은 이렇게 Tomcat과 Spring이 한 번씩, 서로 다른 목적으로 읽습니다.',
    ),
  },
  {
    at: 'connector',
    reads: [],
    returning: true,
    chip: '응답',
    title: '왔던 길을 거꾸로 돌아 나간다',
    body: same(
      '메서드가 값을 돌려주면 호출이 차례로 끝나면서 응답이 바깥으로 나갑니다. 들어올 때부터 나갈 때까지 이 모든 일을 스레드 하나가 처음부터 끝까지 맡았다는 점이 중요합니다.',
    ),
  },
];
