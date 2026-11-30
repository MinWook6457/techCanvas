import FlowDiagram, { type FlowLink, type FlowNode, type FlowStep } from '../shared/FlowDiagram';

/**
 * "누가 누구를 띄우는가": 외장 Tomcat 에 WAR 를 올릴 때와 Spring Boot 내장 Tomcat 의 기동 순서 비교.
 * 그림은 공용 FlowDiagram 이 그리고 여기에는 내용만 있다.
 */

const ROW_A = 118;
const ROW_B = 314;

const NODES: FlowNode[] = [
  // 외장 Tomcat
  { id: 'script', x: 96, y: ROW_A, w: 140, label: 'startup.sh', sub: '서버에서 실행' },
  { id: 'tomcatA', x: 286, y: ROW_A, w: 140, label: 'Tomcat', sub: '먼저 뜨는 주인' },
  { id: 'war', x: 476, y: ROW_A, w: 150, label: 'shop.war', sub: 'webapps 폴더' },
  { id: 'ctxA', x: 660, y: ROW_A, w: 150, label: 'Spring 컨텍스트', sub: '아직 없음' },
  // Spring Boot
  { id: 'jar', x: 84, y: ROW_B, w: 116, label: 'java -jar', sub: 'shop.jar' },
  { id: 'main', x: 224, y: ROW_B, w: 124, label: 'main()', sub: '내 코드' },
  { id: 'ctxB', x: 378, y: ROW_B, w: 140, label: 'Spring 컨텍스트', sub: '아직 없음' },
  { id: 'tomcatB', x: 540, y: ROW_B, w: 136, label: '내장 Tomcat', sub: '아직 없음' },
  { id: 'port', x: 686, y: ROW_B, w: 112, label: '8080 포트', sub: '닫혀 있음' },
];

const LINKS: FlowLink[] = [
  { from: 'script', to: 'tomcatA' },
  { from: 'tomcatA', to: 'war' },
  { from: 'war', to: 'ctxA' },
  { from: 'jar', to: 'main' },
  { from: 'main', to: 'ctxB' },
  { from: 'ctxB', to: 'tomcatB' },
  { from: 'tomcatB', to: 'port' },
];

const PHASES = [
  { id: 'war', label: '외장 Tomcat' },
  { id: 'boot', label: 'Spring Boot' },
];

const STEPS: FlowStep[] = [
  {
    phase: 'war',
    title: 'Tomcat부터 켠다',
    body: '전통적인 방식에서는 서버에 Tomcat을 따로 설치해 두고 그것을 먼저 실행합니다. JVM이 처음 실행하는 main은 Tomcat의 것이고, 내 앱은 아직 등장하지 않았습니다.',
    moves: [{ from: 'script', to: 'tomcatA', label: 'JVM 시작' }],
  },
  {
    phase: 'war',
    title: 'Tomcat이 WAR를 찾아 펼친다',
    body: 'Tomcat은 webapps 폴더에 놓인 WAR 파일을 찾아 압축을 풀고 웹 애플리케이션 하나로 등록합니다. WAR를 여러 개 두면 Tomcat 하나가 앱 여러 개를 함께 돌립니다.',
    moves: [{ from: 'tomcatA', to: 'war', label: '배포' }],
    notes: { war: '웹 앱으로 등록됨' },
  },
  {
    phase: 'war',
    title: 'Tomcat이 Spring을 깨운다',
    body: 'Tomcat은 앱 안에서 "시작할 때 불러 달라"고 등록된 클래스를 찾아 호출합니다. Spring은 그 호출을 받고서야 컨텍스트를 만들고 DispatcherServlet을 Tomcat에 등록합니다. 시작도 끝도 Tomcat이 정합니다.',
    moves: [{ from: 'war', to: 'ctxA', label: '초기화 호출' }],
    notes: { ctxA: '빈 생성, 서블릿 등록' },
  },
  {
    phase: 'boot',
    title: '내 앱부터 켠다',
    body: 'Spring Boot에서는 순서가 뒤집힙니다. 실행하는 것은 내 JAR이고 JVM이 처음 실행하는 main도 내 것입니다. 서버에 Tomcat을 설치해 둘 필요가 없습니다.',
    moves: [{ from: 'jar', to: 'main', label: 'JVM 시작' }],
  },
  {
    phase: 'boot',
    title: 'Spring 컨텍스트가 먼저 생긴다',
    body: 'SpringApplication.run()이 컨텍스트를 만들기 시작합니다. 클래스패스에 서블릿 관련 클래스가 있는 것을 보고 "웹 애플리케이션이구나" 하고 판단합니다.',
    moves: [{ from: 'main', to: 'ctxB', label: 'run()' }],
    notes: { ctxB: '빈을 만드는 중' },
  },
  {
    phase: 'boot',
    title: 'Spring이 Tomcat을 만든다',
    body: '컨텍스트가 준비되는 도중에 Tomcat 객체를 직접 만들고 DispatcherServlet을 등록합니다. 여기서 Tomcat은 설치된 프로그램이 아니라 JAR 안에 든 라이브러리이고, Spring이 만들어 쓰는 객체 가운데 하나입니다.',
    moves: [{ from: 'ctxB', to: 'tomcatB', label: 'new Tomcat()' }],
    notes: { tomcatB: 'DispatcherServlet 등록됨' },
  },
  {
    phase: 'boot',
    title: '준비가 끝나야 문을 연다',
    body: '모든 빈이 만들어진 뒤에야 커넥터가 포트를 열고 요청을 받기 시작합니다. 로그에 "Tomcat started on port 8080"이 찍히는 순간입니다. 준비가 덜 된 앱에 요청이 들어오는 일을 막는 순서입니다.',
    moves: [{ from: 'tomcatB', to: 'port', label: '커넥터 시작' }],
    notes: { ctxB: '빈 준비 완료', port: '요청 받는 중' },
  },
];

const REGIONS = [
  { x: 14, y: 14, w: 732, h: 172, label: '외장 Tomcat: Tomcat이 내 앱을 싣는다' },
  { x: 14, y: 208, w: 732, h: 172, label: 'Spring Boot: 내 앱이 Tomcat을 싣는다' },
];

interface Props {
  autoPlay?: boolean;
}

export default function BootStartup({ autoPlay = true }: Props) {
  return (
    <FlowDiagram
      nodes={NODES}
      links={LINKS}
      phases={PHASES}
      steps={STEPS}
      regions={REGIONS}
      size={[760, 394]}
      autoPlay={autoPlay}
      ariaLabel="위쪽은 Tomcat이 먼저 떠서 WAR와 Spring을 차례로 깨우는 순서, 아래쪽은 내 JAR의 main이 먼저 실행되어 Spring이 Tomcat을 만드는 순서"
    />
  );
}
