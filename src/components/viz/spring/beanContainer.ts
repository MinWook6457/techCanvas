/**
 * "스프링 빈은 어떤 순서로 만들어지는가" 그림의 계산. 화면과 무관한 순수 함수만 둔다.
 *
 * 아주 작은 컨테이너를 흉내 낸다.
 *  1. 설계도(빈 정의) 다섯 장을 등록한다.
 *  2. 설계도 목록을 위에서부터 훑으며 하나씩 "이 빈을 달라"고 요청한다.
 *  3. 요청받은 빈은 자기 의존성부터 요청한다. 그래서 요청은 의존 관계를 따라 깊이 내려갔다가
 *     맨 안쪽 빈이 완성되면서 거꾸로 올라온다.
 *
 * Spring 의 실제 동작 가운데 그림에 필요한 것만 남겼다. 빈 하나가 거치는 단계는
 * 생성자 호출, 필드 주입, 초기화 콜백, 프록시, 싱글턴 저장소 등록 다섯 가지로 줄였다.
 * 완성 순서와 멈추는 지점은 손으로 적은 것이 아니라 아래 simulate() 가 의존 그래프를 풀어서 얻는다.
 */

export const BEAN_IDS = ['controller', 'service', 'repository', 'payment', 'dataSource'] as const;
export type BeanId = (typeof BEAN_IDS)[number];

/** 그림과 설명에 쓰는 이름 (클래스 이름) */
export const BEAN_LABEL: Record<BeanId, string> = {
  controller: 'OrderController',
  service: 'OrderService',
  repository: 'OrderRepository',
  payment: 'PaymentClient',
  dataSource: 'DataSource',
};

/** 필드 주입일 때 채워지는 필드 이름 */
const FIELD_NAME: Record<BeanId, string> = {
  controller: 'orderController',
  service: 'orderService',
  repository: 'orderRepository',
  payment: 'paymentClient',
  dataSource: 'dataSource',
};

export type Via = 'constructor' | 'field';

export interface Dependency {
  target: BeanId;
  /** 생성자 인자로 받는가, 만들어진 뒤 필드에 꽂히는가 */
  via: Via;
  /** 주입 지점에 @Lazy 가 붙어 있는가 */
  lazy: boolean;
}

export interface BeanDef {
  id: BeanId;
  deps: Dependency[];
  /** @PostConstruct 메서드가 있는가 */
  postConstruct: boolean;
  /** 프록시로 감싸야 하는가 (@Transactional 이 붙은 서비스) */
  proxied: boolean;
}

export type Scenario = 'normal' | 'ctorCycle' | 'fieldCycle' | 'lazy';
export const SCENARIO_IDS: Scenario[] = ['normal', 'ctorCycle', 'fieldCycle', 'lazy'];

export const SCENARIOS: Record<Scenario, { label: string; summary: string }> = {
  normal: {
    label: '정상',
    summary: '모두 생성자 주입이고 순환이 없습니다.',
  },
  ctorCycle: {
    label: '생성자 순환',
    summary: 'PaymentClient의 생성자가 OrderService를 받도록 바꿨습니다. 둘이 생성자로 서로를 요구합니다.',
  },
  fieldCycle: {
    label: '필드 순환',
    summary: 'OrderService와 PaymentClient가 @Autowired 필드로 서로를 가리킵니다.',
  },
  lazy: {
    label: '@Lazy로 끊기',
    summary: '생성자 순환은 그대로 두고 OrderService 생성자의 PaymentClient 인자에 @Lazy를 붙였습니다.',
  },
};

const dep = (target: BeanId, via: Via = 'constructor', lazy = false): Dependency => ({ target, via, lazy });

/** 시나리오마다 달라지는 설계도. 바뀌는 것은 OrderService 와 PaymentClient 사이뿐이다. */
export function definitions(scenario: Scenario): Record<BeanId, BeanDef> {
  const defs: Record<BeanId, BeanDef> = {
    controller: { id: 'controller', deps: [dep('service')], postConstruct: false, proxied: false },
    service: { id: 'service', deps: [dep('repository'), dep('payment')], postConstruct: false, proxied: true },
    repository: { id: 'repository', deps: [dep('dataSource')], postConstruct: false, proxied: false },
    payment: { id: 'payment', deps: [], postConstruct: true, proxied: false },
    dataSource: { id: 'dataSource', deps: [], postConstruct: false, proxied: false },
  };
  if (scenario === 'ctorCycle') {
    defs.payment.deps = [dep('service')];
  } else if (scenario === 'fieldCycle') {
    defs.service.deps = [dep('repository'), dep('payment', 'field')];
    defs.payment.deps = [dep('service', 'field')];
  } else if (scenario === 'lazy') {
    defs.service.deps = [dep('repository'), dep('payment', 'constructor', true)];
    defs.payment.deps = [dep('service')];
  }
  return defs;
}

export interface Link {
  from: BeanId;
  to: BeanId;
  via: Via;
  lazy: boolean;
}

export const linkKey = (from: BeanId, to: BeanId) => `${from}>${to}`;

/** from 이 to 를 필요로 한다는 화살표 전부 */
export function linksOf(defs: Record<BeanId, BeanDef>): Link[] {
  return BEAN_IDS.flatMap((id) => defs[id].deps.map((d) => ({ from: id, to: d.target, via: d.via, lazy: d.lazy })));
}

/**
 * 설계도가 등록된 순서의 예시. 컨테이너는 이 목록을 위에서부터 훑으며 요청한다.
 * 실제 등록 순서는 스캔 결과와 설정에 따라 달라지므로 그림에서는 독자가 맨 앞을 바꿔 볼 수 있게 했다.
 */
export const BASE_ORDER: BeanId[] = ['controller', 'repository', 'service', 'payment', 'dataSource'];

export function requestOrder(first: BeanId): BeanId[] {
  return [first, ...BASE_ORDER.filter((id) => id !== first)];
}

export type BeanState =
  | 'class' // 아직 클래스 파일일 뿐
  | 'definition' // 설계도만 등록됨
  | 'waiting' // 의존성을 요청해 놓고 기다리는 중
  | 'creating' // 생성자 호출
  | 'injecting' // 필드 주입
  | 'initializing' // 초기화 콜백
  | 'proxying' // 프록시로 감싸기
  | 'ready' // 완성, 싱글턴 저장소에 있음
  | 'failed'; // 만들다가 취소됨

export interface BeanView {
  state: BeanState;
  /** 객체가 만들어졌는가 (생성자가 끝났는가) */
  made: boolean;
  /** 의존성이 다 채워졌는가 */
  wired: boolean;
  /** 초기화 콜백을 거쳤는가 */
  inited: boolean;
  /** 프록시로 감싸였는가 */
  wrapped: boolean;
}

export type LinkState =
  | 'idle'
  | 'asked' // 요청해 놓고 기다리는 중
  | 'given' // 완성된 빈이 주입됨
  | 'early' // 만들다 만 객체가 건네짐
  | 'lazy' // 진짜 대신 대리 객체가 들어감
  | 'failed'; // 건넬 수 없어 예외

export type Outcome = 'running' | 'done' | 'failed';

export interface Frame {
  beans: Record<BeanId, BeanView>;
  /** linkKey → 상태 */
  links: Record<string, LinkState>;
  /** 지금 만드는 중인 빈들. 바깥 요청부터 안쪽 순서 */
  stack: BeanId[];
  /** 지금 일이 벌어지는 빈 */
  active: BeanId | null;
  /** 컨테이너가 설계도 목록의 몇 번째를 요청하는 중인가. -1 은 아직, 목록 길이와 같으면 다 훑음 */
  cursor: number;
  /** 싱글턴 저장소에 들어간 순서 */
  ready: BeanId[];
  outcome: Outcome;
  chip: string;
  title: string;
  note: string;
}

export interface Failure {
  /** 요청받았지만 만드는 중이라 건넬 수 없던 빈 */
  requested: BeanId;
  /** 그것을 요청한 빈 */
  by: BeanId;
  /** 예외가 났을 때 만드는 중이던 빈들. 바깥부터 */
  stack: BeanId[];
  /** 서로 물린 빈들 */
  cycle: BeanId[];
}

export interface Run {
  scenario: Scenario;
  allowCircular: boolean;
  /** 컨테이너가 요청하는 순서 (설계도 목록) */
  order: BeanId[];
  links: Link[];
  frames: Frame[];
  /** 완성된 순서 */
  created: BeanId[];
  failure: Failure | null;
}

export interface SimulateOptions {
  /** 설계도 목록의 맨 앞에 둘 빈 */
  first?: BeanId;
  /** spring.main.allow-circular-references. Spring Boot 의 기본값은 false */
  allowCircular?: boolean;
}

const L = BEAN_LABEL;

/** "A와 B" 꼴로 잇는다. 이름이 모두 받침 없이 읽히므로 조사는 "와"로 고정 */
const join = (ids: BeanId[]) => ids.map((id) => L[id]).join('와 ');

class CreationAborted extends Error {}

type How = 'created' | 'cached' | 'early' | 'lazy';
interface Got {
  dep: Dependency;
  how: How;
}

export function simulate(scenario: Scenario, options: SimulateOptions = {}): Run {
  const defs = definitions(scenario);
  const order = requestOrder(options.first ?? BASE_ORDER[0]!);
  const allow = options.allowCircular ?? false;
  const allLinks = linksOf(defs);

  const beans = {} as Record<BeanId, BeanView>;
  for (const id of BEAN_IDS) beans[id] = { state: 'class', made: false, wired: false, inited: false, wrapped: false };
  const links: Record<string, LinkState> = {};
  for (const link of allLinks) links[linkKey(link.from, link.to)] = 'idle';

  const stack: BeanId[] = [];
  const ready: BeanId[] = [];
  const frames: Frame[] = [];
  let cursor = -1;
  let outcome: Outcome = 'running';
  let failure: Failure | null = null;

  // 같은 설명을 빈마다 되풀이하지 않으려고 한 번 말했는지 적어 둔다
  let saidCache = false;
  let saidCtor = false;
  let saidAutowired = false;
  let saidNoCallback = false;

  const snap = (active: BeanId | null, chip: string, title: string, note: string) => {
    const copy = {} as Record<BeanId, BeanView>;
    for (const id of BEAN_IDS) copy[id] = { ...beans[id] };
    frames.push({ beans: copy, links: { ...links }, stack: [...stack], active, cursor, ready: [...ready], outcome, chip, title, note });
  };

  const fail = (owner: BeanId, target: BeanId, via: Via, intro: string): never => {
    links[linkKey(owner, target)] = 'failed';
    beans[owner].state = 'waiting';
    const lead =
      via === 'constructor'
        ? `${L[owner]}의 생성자는 ${L[target]}를 인자로 받습니다.`
        : `${L[owner]} 객체는 만들어졌고 ${FIELD_NAME[target]} 필드를 채울 차례입니다.`;
    const why = !beans[target].made
      ? ` ${L[target]}는 생성자 인자를 기다리는 중이라 객체가 아직 없습니다. 건넬 것이 없습니다.${
          allow ? ' 순환 참조를 허용해도 없는 객체를 내어 줄 수는 없습니다.' : ''
        }`
      : ` ${L[target]} 객체는 있지만 필드가 비어 있는 미완성 상태입니다. Spring Boot의 기본 설정은 이런 객체를 내어 주지 않습니다.`;
    snap(
      owner,
      '순환 참조',
      `${L[target]}는 아직 만드는 중이다`,
      `${intro}${lead} 그런데 ${L[target]}는 지금 만드는 중입니다. 요청이 한 바퀴 돌아 출발한 곳으로 돌아왔습니다.${why} 컨테이너는 BeanCurrentlyInCreationException을 던집니다.`,
    );

    const cycle = stack.slice(stack.indexOf(target));
    failure = { requested: target, by: owner, stack: [...stack], cycle };
    const unwound = [...stack].reverse();
    for (const id of stack) beans[id].state = 'failed';
    outcome = 'failed';
    snap(
      null,
      '기동 실패',
      '애플리케이션이 뜨지 않는다',
      `예외는 요청이 내려온 길을 거꾸로 올라갑니다. ${unwound.map((id) => L[id]).join(', ')}의 생성이 차례로 취소되고 컨텍스트는 기동을 포기합니다. 로그에는 ${join(cycle)}가 서로를 물고 있다는 그림이 찍힙니다.`,
    );
    throw new CreationAborted();
  };

  /** owner 가 dep 을 얻는다. 없으면 만들고, 만드는 중이면 미완성 객체를 받거나 실패한다 */
  const acquire = (owner: BeanId, dep: Dependency, takeIntro: () => string, askText: () => string): How => {
    const target = dep.target;
    const key = linkKey(owner, target);
    if (dep.lazy) {
      links[key] = 'lazy';
      return 'lazy';
    }
    if (ready.includes(target)) {
      links[key] = 'given';
      return 'cached';
    }
    if (stack.includes(target)) {
      if (allow && beans[target].made) {
        links[key] = 'early';
        // 프록시 대상이면 프록시를 앞당겨 만들어 그것을 건넨다
        if (defs[target].proxied) beans[target].wrapped = true;
        return 'early';
      }
      return fail(owner, target, dep.via, takeIntro());
    }
    beans[owner].state = 'waiting';
    links[key] = 'asked';
    snap(owner, '요청', `${L[owner]}는 ${L[target]}가 먼저 필요하다`, takeIntro() + askText());
    create(target, owner);
    return 'created';
  };

  const create = (id: BeanId, owner: BeanId | null, intro = ''): void => {
    const def = defs[id];
    const me = L[id];
    const view = beans[id];
    stack.push(id);

    let pending = intro;
    const takeIntro = () => {
      const text = pending;
      pending = '';
      return text;
    };

    const ctor = def.deps.filter((d) => d.via === 'constructor');
    const fields = def.deps.filter((d) => d.via === 'field');

    // 1) 생성자 인자를 먼저 모은다. 다 모이기 전에는 객체를 만들 수 없다.
    const gotCtor: Got[] = [];
    let asked = 0;
    for (const d of ctor) {
      const before = gotCtor.map((g) => g.dep.target);
      const how = acquire(id, d, takeIntro, () => {
        asked++;
        if (before.length > 0) {
          return `${join(before)}는 준비됐습니다. 남은 인자 ${L[d.target]}를 요청하고 다시 기다립니다.`;
        }
        if (ctor.length === 1) {
          return `${me}의 생성자는 ${L[d.target]}를 인자로 받습니다. 인자가 있어야 객체를 만들 수 있으므로 ${L[d.target]}부터 요청하고 기다립니다. ${me} 객체는 아직 없습니다.`;
        }
        return `${me}의 생성자는 인자가 ${ctor.length}개입니다. ${join(ctor.map((c) => c.target))}. 모두 있어야 객체를 만들 수 있으므로 ${L[d.target]}부터 요청하고 기다립니다. ${me} 객체는 아직 없습니다.`;
      });
      gotCtor.push({ dep: d, how });
    }

    // 2) 생성자 호출
    view.state = 'creating';
    view.made = true;
    if (fields.length === 0) view.wired = true;
    {
      let text = takeIntro();
      const real = gotCtor.filter((g) => g.how === 'created' || g.how === 'cached').map((g) => g.dep.target);
      const cached = gotCtor.filter((g) => g.how === 'cached').map((g) => g.dep.target);
      const lazies = gotCtor.filter((g) => g.how === 'lazy').map((g) => g.dep.target);
      const earlies = gotCtor.filter((g) => g.how === 'early').map((g) => g.dep.target);
      if (ctor.length === 0) {
        text += `${me}의 생성자에는 인자가 없습니다. 기다릴 것이 없으니 바로 생성자를 불러 객체를 만듭니다.`;
      } else {
        if (asked === 0 && cached.length > 0) {
          text += `${me}의 생성자가 받는 ${join(cached)}는 이미 저장소에 있습니다. 꺼내서 바로 생성자를 부릅니다.`;
        } else if (real.length > 0) {
          text += `인자가 준비됐습니다. 완성된 ${join(real)}를 넣어 ${me}의 생성자를 부릅니다.`;
        } else {
          text += `${me}의 생성자를 부릅니다.`;
        }
        for (const t of lazies) {
          text += ` ${L[t]} 자리에는 @Lazy가 붙어 있어서 컨테이너가 진짜 대신 대리 객체를 넣습니다. ${L[t]}는 만들지 않고 넘어갑니다.`;
        }
        for (const t of earlies) {
          text += ` ${L[t]}는 아직 만드는 중이지만 객체는 있으므로 그 미완성 객체를 인자로 넘깁니다.`;
        }
        if (fields.length === 0 && lazies.length === 0 && earlies.length === 0 && !saidCtor) {
          saidCtor = true;
          text += ' 생성자 주입에서는 객체가 생기는 순간 의존성도 다 채워져 있습니다.';
        }
      }
      if (fields.length > 0) {
        text += ` 객체는 생겼지만 ${fields.map((f) => FIELD_NAME[f.target]).join(', ')} 필드는 아직 비어 있습니다.`;
        if (allow) text += ' 순환 참조를 허용했으므로 컨테이너는 이 미완성 객체를 필요할 때 내어 줄 수 있게 따로 적어 둡니다.';
      }
      snap(id, '객체 생성', `${me} 객체를 만든다`, text);
    }

    // 3) 필드 주입. 객체가 이미 있는 채로 의존성을 기다린다.
    if (fields.length > 0) {
      const gotField: Got[] = [];
      for (const d of fields) {
        const how = acquire(
          id,
          d,
          takeIntro,
          () =>
            `${FIELD_NAME[d.target]} 필드를 채울 차례입니다. ${L[d.target]}가 아직 없으므로 요청하고 기다립니다. 생성자 주입과 달리 ${me} 객체는 이미 만들어진 채로 기다립니다.`,
        );
        gotField.push({ dep: d, how });
      }
      view.state = 'injecting';
      view.wired = true;
      let text = '';
      for (const g of gotField) {
        const t = g.dep.target;
        if (g.how === 'created') {
          text += `기다리던 ${L[t]}가 완성되어 돌아왔습니다. ${FIELD_NAME[t]} 필드에 꽂습니다. `;
        } else if (g.how === 'cached') {
          text += `${L[t]}는 이미 저장소에 있습니다. 꺼내서 ${FIELD_NAME[t]} 필드에 꽂습니다. `;
        } else if (g.how === 'lazy') {
          text += `${FIELD_NAME[t]} 필드에는 @Lazy가 붙어 있어서 진짜 대신 대리 객체를 꽂습니다. `;
        } else {
          text += `${L[t]}는 지금 만드는 중이라 저장소에 없습니다. 하지만 객체는 이미 있고 순환 참조를 허용해 두었으므로 컨테이너가 그 미완성 객체를 내어 줍니다. `;
          if (defs[t].proxied) text += `${L[t]}는 프록시 대상이라 프록시를 앞당겨 만들어 그것을 건넵니다. `;
          text += `${me}의 필드는 채워졌지만 그 안의 ${L[t]}는 아직 필드가 비어 있고 초기화도 거치지 않았습니다. `;
        }
      }
      if (!saidAutowired) {
        saidAutowired = true;
        text += '@Autowired 필드를 채우는 일은 BeanPostProcessor가 맡습니다.';
      }
      snap(id, '의존성 주입', `${me}의 필드를 채운다`, text.trim());
    }

    // 4) 초기화 콜백. 의존성이 다 채워진 뒤에 불린다.
    view.state = 'initializing';
    view.inited = true;
    {
      const early = def.deps.filter((d) => links[linkKey(id, d.target)] === 'early').map((d) => d.target);
      let text: string;
      if (def.postConstruct) {
        text = `의존성이 다 채워졌으므로 초기화 콜백 차례입니다. BeanPostProcessor가 ${me}의 @PostConstruct 메서드를 찾아 부릅니다.`;
        if (early.length > 0) {
          text += ` 이 메서드 안에서 ${join(early)}를 쓰면 초기화가 덜 끝난 객체를 건드리게 됩니다. 순환 참조를 허용했을 때 생기는 사고가 대개 이 자리에서 납니다.`;
        }
      } else if (!saidNoCallback) {
        saidNoCallback = true;
        text = `초기화 단계입니다. ${me}에는 @PostConstruct 메서드가 없어서 BeanPostProcessor들이 살펴보기만 하고 지나갑니다. 메서드가 있었다면 지금 불립니다.`;
      } else {
        text = `초기화 단계입니다. ${me}에도 @PostConstruct 메서드가 없어서 BeanPostProcessor들이 살펴보고 지나갑니다.`;
      }
      snap(id, '초기화', `${me} 초기화 콜백`, text);
    }

    // 5) 프록시. 초기화가 끝난 객체를 감싼다.
    if (def.proxied) {
      view.state = 'proxying';
      if (view.wrapped) {
        snap(
          id,
          '프록시',
          `${me}의 프록시는 이미 있다`,
          `${me}는 프록시 대상이지만 앞에서 이미 프록시를 만들어 건넸습니다. 새로 만들지 않고 그 프록시를 최종 빈으로 삼습니다.`,
        );
      } else {
        view.wrapped = true;
        snap(
          id,
          '프록시',
          `${me}를 프록시로 감싼다`,
          `${me}에는 @Transactional이 붙어 있습니다. 초기화까지 끝난 원래 객체를 BeanPostProcessor가 프록시로 감쌉니다. 저장소에 들어가고 다른 빈이 주입받는 것은 이 프록시입니다.`,
        );
      }
    }

    // 6) 완성. 싱글턴 저장소에 넣는다.
    view.state = 'ready';
    stack.pop();
    ready.push(id);
    const healed: BeanId[] = [];
    for (const link of allLinks) {
      if (link.to !== id) continue;
      const key = linkKey(link.from, link.to);
      if (links[key] === 'early') healed.push(link.from);
      if (links[key] === 'early' || links[key] === 'asked') links[key] = 'given';
    }
    {
      let text = `${me}가 완성되어 싱글턴 저장소의 ${ready.length}번째 칸에 들어갑니다.`;
      if (!saidCache) {
        saidCache = true;
        text += ` 앞으로 누가 ${me}를 요청하든 새로 만들지 않고 이 객체를 돌려줍니다.`;
      }
      if (owner) text += ` 기다리던 ${L[owner]}에게 돌아갑니다.`;
      if (healed.length > 0) text += ` ${join(healed)}가 쥐고 있던 미완성 참조도 같은 객체이므로 이제 온전합니다.`;
      snap(id, '완성', `${me} 완성`, text);
    }
  };

  snap(
    null,
    '기동',
    '객체는 아직 하나도 없다',
    'SpringApplication.run()이 컨텍스트를 만들기 시작한 순간입니다. 클래스 다섯 개는 클래스패스에 놓인 파일일 뿐이고 컨테이너는 이들을 아직 모릅니다.',
  );

  for (const id of BEAN_IDS) beans[id].state = 'definition';
  snap(
    null,
    '설계도',
    '먼저 설계도만 모은다',
    '컨테이너가 설계도(빈 정의) 다섯 장을 등록합니다. 설계도에는 어떤 클래스인지와 무엇을 필요로 하는지가 적혀 있습니다. 왼쪽 목록은 채워졌지만 객체는 여전히 하나도 없습니다.',
  );

  try {
    let last = -1;
    for (let i = 0; i < order.length; i++) {
      const id = order[i]!;
      if (ready.includes(id)) continue;
      const skipped = order.slice(last + 1, i);
      cursor = i;
      const intro =
        i === 0
          ? `컨테이너가 설계도 목록의 첫 줄 ${L[id]}부터 요청합니다. `
          : skipped.length > 0
            ? `${skipped.map((s) => L[s]).join(', ')}는 이미 저장소에 있어 건너뜁니다. 목록의 ${i + 1}번째 ${L[id]}를 요청합니다. `
            : `목록의 ${i + 1}번째 ${L[id]}를 요청합니다. `;
      create(id, null, intro);
      last = i;
    }
    cursor = order.length;
    outcome = 'done';
    const lazyLinks = allLinks.filter((l) => links[linkKey(l.from, l.to)] === 'lazy');
    let text = `설계도 목록을 끝까지 확인했습니다. 다섯 빈이 모두 저장소에 있습니다. 완성된 순서는 ${ready.map((id) => L[id]).join(', ')}입니다.`;
    if (lazyLinks.length > 0) {
      text += lazyLinks
        .map((l) => ` ${L[l.from]} 안의 대리 객체는 메서드가 처음 불릴 때 저장소에서 진짜 ${L[l.to]}를 찾아 연결합니다.`)
        .join('');
    } else {
      text += ' 내장 Tomcat은 이 뒤에야 포트를 엽니다.';
    }
    snap(null, '기동 완료', '모든 싱글턴이 준비됐다', text);
  } catch (error) {
    if (!(error instanceof CreationAborted)) throw error;
  }

  return { scenario, allowCircular: allow, order, links: allLinks, frames, created: [...ready], failure };
}
