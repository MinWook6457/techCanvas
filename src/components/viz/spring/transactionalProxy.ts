/**
 * "@Transactional은 누가 실행하는가" 그림의 내용.
 *
 * 그림은 순서도(시퀀스 다이어그램)다. 세로줄(Lane)이 등장인물이고, 단계(Step) 하나가 화살표 하나다.
 * 트랜잭션에 영향을 주는 단계에는 op 를 붙이고, timeline() 이 그 op 들을 차례로 실행해
 * "지금 트랜잭션이 열려 있는가, 무엇이 확정됐는가"를 계산한다. 화면은 그 결과만 읽는다.
 *
 * 흉내 내는 규칙 (Spring Framework 7.1 문서 기준)
 * - 프록시는 @Transactional 이 붙은 메서드가 "프록시를 거쳐" 호출될 때만 트랜잭션을 연다.
 * - 기본 롤백 규칙: RuntimeException 과 Error 는 롤백, 체크 예외는 커밋.
 * - REQUIRED 로 참여한 쪽에서 롤백을 요청하면 트랜잭션에 rollback-only 표시만 남는다.
 *   표시가 남은 트랜잭션에 커밋을 요청하면 롤백되고 UnexpectedRollbackException 이 나온다.
 * - REQUIRES_NEW 는 커넥션을 하나 더 써서 따로 커밋·롤백되는 트랜잭션을 연다.
 * - 열린 트랜잭션이 없을 때의 SQL 은 자동 커밋으로 그 자리에서 확정된다 (JDBC 기본값).
 */

export type LaneKind = 'caller' | 'proxy' | 'target' | 'conn';

/** 그림의 세로줄 하나 */
export interface Lane {
  id: string;
  kind: LaneKind;
  /** 세로줄의 가로 위치와 머리 상자의 폭 (viewBox 기준) */
  x: number;
  w: number;
  label: string;
  sub: string;
}

/** 세로줄 몇 개를 한 묶음으로 감싸는 이름표 */
export interface LaneGroup {
  label: string;
  from: string;
  to: string;
}

/** call 호출, return 정상 반환, throw 예외, db 는 DB 로 가는 명령 */
export type ArrowKind = 'call' | 'return' | 'throw' | 'db';

/** 단계가 트랜잭션에 하는 일 */
export type TxOp =
  /** 프록시(by)가 커넥션(conn)에서 새 트랜잭션을 연다 */
  | { type: 'begin'; conn: string; by: string }
  /** 프록시(by)가 이미 열린 트랜잭션에 참여한다 */
  | { type: 'join'; conn: string; by: string }
  /** 참여했던 프록시(by)의 범위가 끝난다 */
  | { type: 'leave'; conn: string; by: string }
  /** SQL 한 건. 열린 트랜잭션이 있으면 미확정으로 쌓이고, 없으면 자동 커밋된다 */
  | { type: 'write'; conn: string; what: string }
  /** rollback-only 표시 */
  | { type: 'mark'; conn: string }
  /** 커밋 요청. 표시가 있으면 롤백으로 바뀐다 */
  | { type: 'commit'; conn: string }
  | { type: 'rollback'; conn: string };

export interface Step {
  /** 화살표가 떠나는 줄과 닿는 줄. null 은 그림 왼쪽 바깥(호출한 쪽) */
  from: string | null;
  to: string | null;
  kind: ArrowKind;
  /** 화살표에 붙는 글자 */
  label: string;
  op?: TxOp;
  /** 이 호출이 거치지 않고 지나친 줄 */
  skips?: string;
  chip: string;
  title: string;
  body: string;
}

// ------------------------------------------------------------------
// 계산: 단계들을 실행해 트랜잭션 상태를 구한다
// ------------------------------------------------------------------

export type TxStatus = 'idle' | 'open' | 'committed' | 'rolledBack';

export interface ConnState {
  status: TxStatus;
  rollbackOnly: boolean;
  /** 다른 트랜잭션이 끝나기를 기다리며 멈춰 있다 (REQUIRES_NEW 의 바깥쪽) */
  suspended: boolean;
  /** 실행됐지만 아직 확정되지 않은 변경 */
  pending: string[];
}

/** 어떤 단계를 실행한 직후의 상태 */
export interface Snapshot {
  conns: Record<string, ConnState>;
  /** DB에 확정된 변경 */
  durable: string[];
  /** 롤백으로 사라진 변경 */
  discarded: string[];
  /** 커밋을 요청했는데 rollback-only 표시 때문에 롤백된 적이 있다 */
  unexpectedRollback: boolean;
}

/** 트랜잭션이 열려 있는 구간. physical 은 진짜 트랜잭션, joined 는 거기에 참여한 메서드의 범위 */
export interface TxSpan {
  kind: 'physical' | 'joined';
  conn: string;
  /** 구간을 연 프록시의 줄 */
  by: string;
  /** 시작한 단계와 끝난 단계의 번호 */
  start: number;
  end: number | null;
  outcome: 'committed' | 'rolledBack' | null;
  /** rollback-only 표시가 붙은 단계 */
  markedAt: number | null;
  /** 멈춰 있던 구간 [시작 단계, 끝 단계] */
  suspended: [number, number] | null;
  /** 다른 구간 안에 몇 겹 들어가 있는지 */
  depth: number;
}

/** SQL 이 실행된 자리 */
export interface WriteMark {
  step: number;
  conn: string;
  what: string;
  /** 트랜잭션 없이 자동 커밋된 것 */
  auto: boolean;
  /** 이 변경의 운명이 정해진 단계와 그 결과 */
  settledAt: number;
  kept: boolean;
}

export interface Timeline {
  snapshots: Snapshot[];
  spans: TxSpan[];
  writes: WriteMark[];
}

const copy = (conns: Record<string, ConnState>): Record<string, ConnState> =>
  Object.fromEntries(Object.entries(conns).map(([id, c]) => [id, { ...c, pending: [...c.pending] }]));

export function timeline(steps: Step[], connIds: string[]): Timeline {
  let conns: Record<string, ConnState> = Object.fromEntries(
    connIds.map((id) => [id, { status: 'idle', rollbackOnly: false, suspended: false, pending: [] } satisfies ConnState]),
  );
  let durable: string[] = [];
  let discarded: string[] = [];
  let unexpectedRollback = false;

  const snapshots: Snapshot[] = [];
  const spans: TxSpan[] = [];
  const writes: WriteMark[] = [];

  const openSpan = (conn: string, kind: TxSpan['kind']) =>
    spans.find((s) => s.conn === conn && s.kind === kind && s.end === null);
  const depthAt = (step: number) => spans.filter((s) => s.start < step && s.end === null).length;

  steps.forEach((step, i) => {
    const op = step.op;
    conns = copy(conns);
    durable = [...durable];
    discarded = [...discarded];

    if (op) {
      const conn = conns[op.conn];
      if (!conn) throw new Error(`${i + 1}단계: 없는 커넥션 ${op.conn}`);
      const fail = (why: string) => new Error(`${i + 1}단계(${step.title}): ${why}`);

      switch (op.type) {
        case 'begin': {
          if (conn.status === 'open') throw fail('이미 열린 트랜잭션을 또 열었다');
          // 열려 있던 다른 트랜잭션은 이 트랜잭션이 끝날 때까지 멈춘다
          for (const [id, other] of Object.entries(conns)) {
            if (id !== op.conn && other.status === 'open') {
              other.suspended = true;
              const outer = openSpan(id, 'physical');
              if (outer) outer.suspended = [i, i];
            }
          }
          conn.status = 'open';
          conn.rollbackOnly = false;
          conn.pending = [];
          spans.push({
            kind: 'physical',
            conn: op.conn,
            by: op.by,
            start: i,
            end: null,
            outcome: null,
            markedAt: null,
            suspended: null,
            depth: depthAt(i),
          });
          break;
        }
        case 'join': {
          if (conn.status !== 'open') throw fail('열린 트랜잭션이 없는데 참여했다');
          spans.push({
            kind: 'joined',
            conn: op.conn,
            by: op.by,
            start: i,
            end: null,
            outcome: null,
            markedAt: null,
            suspended: null,
            depth: depthAt(i),
          });
          break;
        }
        case 'leave': {
          const joined = openSpan(op.conn, 'joined');
          if (!joined) throw fail('참여한 적이 없는데 범위를 닫았다');
          joined.end = i;
          break;
        }
        case 'write': {
          if (conn.status === 'open') {
            if (conn.suspended) throw fail('멈춰 있는 트랜잭션에 SQL을 보냈다');
            conn.pending.push(op.what);
            writes.push({ step: i, conn: op.conn, what: op.what, auto: false, settledAt: -1, kept: false });
          } else {
            durable.push(op.what);
            writes.push({ step: i, conn: op.conn, what: op.what, auto: true, settledAt: i, kept: true });
          }
          break;
        }
        case 'mark': {
          if (conn.status !== 'open') throw fail('열린 트랜잭션이 없는데 표시를 남겼다');
          conn.rollbackOnly = true;
          openSpan(op.conn, 'physical')!.markedAt = i;
          break;
        }
        case 'commit':
        case 'rollback': {
          if (conn.status !== 'open') throw fail('열린 트랜잭션이 없는데 끝내려 했다');
          if (openSpan(op.conn, 'joined')) throw fail('참여한 범위가 닫히기 전에 트랜잭션을 끝냈다');
          const commits = op.type === 'commit' && !conn.rollbackOnly;
          if (op.type === 'commit' && conn.rollbackOnly) unexpectedRollback = true;

          if (commits) durable.push(...conn.pending);
          else discarded.push(...conn.pending);
          for (const w of writes) {
            if (w.conn === op.conn && w.settledAt < 0) {
              w.settledAt = i;
              w.kept = commits;
            }
          }
          conn.status = commits ? 'committed' : 'rolledBack';
          conn.pending = [];
          conn.suspended = false;

          const span = openSpan(op.conn, 'physical')!;
          span.end = i;
          span.outcome = conn.status;
          // 멈춰 있던 바깥 트랜잭션이 다시 이어진다
          for (const [id, other] of Object.entries(conns)) {
            if (id !== op.conn && other.suspended) {
              other.suspended = false;
              const outer = openSpan(id, 'physical');
              if (outer?.suspended) outer.suspended = [outer.suspended[0], i];
            }
          }
          break;
        }
      }
    }

    snapshots.push({ conns, durable, discarded, unexpectedRollback });
  });

  return { snapshots, spans, writes };
}

/** 끝까지 실행한 뒤의 결과만 추린다 (검산과 글의 표에 쓴다) */
export function outcomeOf(steps: Step[], connIds: string[]) {
  const { snapshots } = timeline(steps, connIds);
  const last = snapshots[snapshots.length - 1]!;
  const final = steps[steps.length - 1]!;
  return {
    steps: steps.length,
    durable: last.durable,
    discarded: last.discarded,
    unexpectedRollback: last.unexpectedRollback,
    stillOpen: Object.values(last.conns).some((c) => c.status === 'open'),
    /** 호출한 쪽이 받는 것 */
    callerSees: final.kind === 'throw' ? `예외: ${final.label}` : '정상 반환',
  };
}

// ------------------------------------------------------------------
// 그림 1: 호출이 프록시를 거치는가, 메서드가 어떻게 끝나는가
// ------------------------------------------------------------------

export const PROXY_LANES: Lane[] = [
  { id: 'caller', kind: 'caller', x: 90, w: 150, label: '컨트롤러', sub: 'OrderController' },
  { id: 'proxy', kind: 'proxy', x: 282, w: 150, label: '프록시', sub: 'OrderService를 상속' },
  { id: 'target', kind: 'target', x: 468, w: 150, label: '진짜 객체', sub: 'OrderService' },
  { id: 'db', kind: 'conn', x: 664, w: 150, label: 'DB 커넥션', sub: '트랜잭션은 여기에' },
];

export const PROXY_GROUPS: LaneGroup[] = [
  { label: '호출하는 쪽', from: 'caller', to: 'caller' },
  { label: 'orderService 빈 (주입되는 것은 프록시)', from: 'proxy', to: 'target' },
  { label: '데이터베이스', from: 'db', to: 'db' },
];

/** 호출이 들어오는 길 */
export type CallPath = 'outside' | 'inside';
/** place() 가 끝나는 방식 */
export type Outcome = 'ok' | 'runtime' | 'checked' | 'checkedRollbackFor';

export const CALL_PATHS: { id: CallPath; label: string }[] = [
  { id: 'outside', label: '밖에서 호출' },
  { id: 'inside', label: '같은 클래스 안에서 호출' },
];

export const OUTCOMES: { id: Outcome; label: string }[] = [
  { id: 'ok', label: '정상 종료' },
  { id: 'runtime', label: '런타임 예외' },
  { id: 'checked', label: '체크 예외' },
  { id: 'checkedRollbackFor', label: '체크 예외 + rollbackFor' },
];

interface Thrown {
  /** 예외 클래스 이름 */
  name: string;
  checked: boolean;
  /** @Transactional(rollbackFor = Exception.class) 를 붙였는가 */
  rollbackForException: boolean;
}

const THROWN: Record<Exclude<Outcome, 'ok'>, Thrown> = {
  runtime: { name: 'IllegalStateException', checked: false, rollbackForException: false },
  checked: { name: 'OutOfStockException', checked: true, rollbackForException: false },
  checkedRollbackFor: { name: 'OutOfStockException', checked: true, rollbackForException: true },
};

/**
 * 프록시가 예외를 받았을 때 롤백하는가.
 * 기본 규칙은 "RuntimeException 이나 Error 면 롤백"이고, rollbackFor = Exception.class 는 체크 예외까지 넓힌다.
 */
export function rollsBackOn(thrown: { checked: boolean; rollbackForException: boolean }): boolean {
  return !thrown.checked || thrown.rollbackForException;
}

export function proxySteps(path: CallPath, outcome: Outcome): Step[] {
  const thrown = outcome === 'ok' ? null : THROWN[outcome];
  const throwLabel = thrown?.checked ? '예외 (체크)' : '예외 (런타임)';
  const steps: Step[] = [];

  if (path === 'outside') {
    steps.push(
      {
        from: 'caller',
        to: 'proxy',
        kind: 'call',
        label: 'place()',
        chip: '컨트롤러',
        title: '컨트롤러가 부른 것은 프록시입니다',
        body: '컨트롤러가 주입받은 orderService는 Spring이 OrderService를 상속해 만든 프록시입니다. place()를 부르면 진짜 객체보다 프록시가 먼저 받습니다.',
      },
      {
        from: 'proxy',
        to: 'db',
        kind: 'db',
        label: '트랜잭션 시작',
        op: { type: 'begin', conn: 'db', by: 'proxy' },
        chip: '프록시',
        title: '프록시가 트랜잭션을 엽니다',
        body: 'place()에 @Transactional이 붙어 있으므로 프록시가 트랜잭션 매니저를 불러 트랜잭션을 시작합니다. 커넥션 하나를 가져와 자동 커밋을 끄고 지금 스레드에 묶어 둡니다. 색이 칠해진 구간이 여기서 시작됩니다.',
      },
      {
        from: 'proxy',
        to: 'target',
        kind: 'call',
        label: 'place()',
        chip: '프록시',
        title: '그다음에 진짜 메서드를 부릅니다',
        body: '트랜잭션이 열린 뒤에야 프록시가 진짜 OrderService의 place()를 호출합니다. 우리가 쓴 코드는 이제부터 실행됩니다.',
      },
      {
        from: 'target',
        to: 'db',
        kind: 'db',
        label: 'INSERT 주문',
        op: { type: 'write', conn: 'db', what: '주문 INSERT' },
        chip: '진짜 객체',
        title: 'SQL은 스레드에 묶인 커넥션으로 나갑니다',
        body: '리포지토리는 새 커넥션을 받지 않고 프록시가 묶어 둔 커넥션을 꺼내 씁니다. INSERT는 실행됐지만 아직 확정되지 않았습니다.',
      },
    );

    if (!thrown) {
      steps.push(
        {
          from: 'target',
          to: 'db',
          kind: 'db',
          label: 'UPDATE 재고',
          op: { type: 'write', conn: 'db', what: '재고 UPDATE' },
          chip: '진짜 객체',
          title: '두 번째 SQL도 같은 트랜잭션입니다',
          body: '재고를 줄이는 UPDATE도 같은 커넥션에서 실행됩니다. 두 변경은 함께 확정되거나 함께 사라집니다.',
        },
        {
          from: 'target',
          to: 'proxy',
          kind: 'return',
          label: '반환',
          chip: '진짜 객체',
          title: '메서드가 예외 없이 끝납니다',
          body: 'place()가 끝나 프록시로 돌아옵니다. 프록시는 진짜 메서드를 try 블록 안에서 불렀으므로 메서드가 어떻게 끝났는지를 가장 먼저 압니다.',
        },
        {
          from: 'proxy',
          to: 'db',
          kind: 'db',
          label: 'COMMIT',
          op: { type: 'commit', conn: 'db' },
          chip: '프록시',
          title: '프록시가 커밋합니다',
          body: '예외가 없었으므로 프록시가 커밋을 요청합니다. 미확정이던 변경 두 건이 한꺼번에 확정되고 커넥션은 풀로 돌아갑니다.',
        },
        {
          from: 'proxy',
          to: 'caller',
          kind: 'return',
          label: '반환',
          chip: '프록시',
          title: '컨트롤러로 돌아갑니다',
          body: '컨트롤러 눈에는 평범한 메서드 호출 하나였습니다. 트랜잭션을 열고 닫는 코드는 OrderService 어디에도 없습니다.',
        },
      );
      return steps;
    }

    const rollback = rollsBackOn(thrown);
    steps.push({
      from: 'target',
      to: 'proxy',
      kind: 'throw',
      label: throwLabel,
      chip: '진짜 객체',
      title: thrown.checked ? '체크 예외가 프록시까지 올라옵니다' : '런타임 예외가 프록시까지 올라옵니다',
      body: thrown.checked
        ? `재고가 모자라 place()가 ${thrown.name}을 던졌습니다. Exception을 직접 상속한 체크 예외입니다. 메서드 안에서 잡지 않았으므로 예외는 place()를 부른 프록시에게 올라갑니다.`
        : `재고가 모자라 place()가 ${thrown.name}을 던졌습니다. 메서드 안에서 잡지 않았으므로 예외는 place()를 부른 프록시에게 올라갑니다.`,
    });

    if (rollback) {
      steps.push(
        {
          from: 'proxy',
          to: 'db',
          kind: 'db',
          label: 'ROLLBACK',
          op: { type: 'rollback', conn: 'db' },
          chip: '프록시',
          title: thrown.checked ? 'rollbackFor에 걸려 롤백합니다' : '프록시가 롤백합니다',
          body: thrown.checked
            ? '@Transactional(rollbackFor = Exception.class)를 붙여 두었으므로 체크 예외도 롤백 규칙에 맞습니다. 프록시가 롤백하고 미확정이던 INSERT는 사라집니다.'
            : '프록시는 받은 예외의 종류를 봅니다. RuntimeException이나 Error면 롤백하는 것이 기본 규칙입니다. 미확정이던 INSERT가 사라집니다.',
        },
        {
          from: 'proxy',
          to: 'caller',
          kind: 'throw',
          label: throwLabel,
          chip: '프록시',
          title: '받은 예외를 그대로 다시 던집니다',
          body: '롤백을 마친 프록시는 예외를 삼키지 않고 다시 던집니다. 컨트롤러는 실패를 알게 되고 DB에는 아무것도 남지 않았습니다.',
        },
      );
    } else {
      steps.push(
        {
          from: 'proxy',
          to: 'db',
          kind: 'db',
          label: 'COMMIT',
          op: { type: 'commit', conn: 'db' },
          chip: '프록시',
          title: '예외가 났는데도 커밋합니다',
          body: '기본 규칙에서 체크 예외는 롤백 대상이 아닙니다. 프록시는 예외를 받고도 커밋을 요청합니다. 미확정이던 INSERT가 그대로 확정됩니다.',
        },
        {
          from: 'proxy',
          to: 'caller',
          kind: 'throw',
          label: throwLabel,
          chip: '프록시',
          title: '컨트롤러는 실패를 보는데 주문은 남았습니다',
          body: '프록시는 커밋한 다음 예외를 다시 던집니다. 호출한 쪽에는 실패로 보이지만 주문 행은 저장되어 있습니다. 재고는 줄지 않았는데 주문만 생긴 상태입니다.',
        },
      );
    }
    return steps;
  }

  // 같은 클래스 안에서 호출: checkout() → this.place()
  steps.push(
    {
      from: 'caller',
      to: 'proxy',
      kind: 'call',
      label: 'checkout()',
      chip: '컨트롤러',
      title: '이번에는 checkout()을 부릅니다',
      body: 'checkout()은 @Transactional이 없는 메서드이고 안에서 this.place()를 호출합니다. 컨트롤러의 호출을 받는 쪽은 이번에도 프록시입니다.',
    },
    {
      from: 'proxy',
      to: 'target',
      kind: 'call',
      label: 'checkout()',
      chip: '프록시',
      title: '프록시는 그냥 넘깁니다',
      body: 'checkout()에는 @Transactional이 없습니다. 프록시는 트랜잭션을 열지 않고 호출을 진짜 객체에 그대로 전달합니다.',
    },
    {
      from: 'target',
      to: 'target',
      kind: 'call',
      label: 'this.place()',
      skips: 'proxy',
      chip: '진짜 객체',
      title: 'this.place()는 프록시를 지나지 않습니다',
      body: 'checkout() 안에서 this는 진짜 객체 자신입니다. 호출은 프록시를 거치지 않고 곧장 place()로 갑니다. place()에 붙은 @Transactional을 읽을 기회가 아무에게도 없습니다.',
    },
    {
      from: 'target',
      to: 'db',
      kind: 'db',
      label: 'INSERT 주문',
      op: { type: 'write', conn: 'db', what: '주문 INSERT' },
      chip: '진짜 객체',
      title: '트랜잭션 없이 SQL이 나갑니다',
      body: '열린 트랜잭션이 없으므로 INSERT는 자동 커밋 상태의 커넥션에서 실행되어 그 자리에서 확정됩니다. 색이 칠해진 구간은 끝까지 나타나지 않습니다.',
    },
  );

  if (!thrown) {
    steps.push(
      {
        from: 'target',
        to: 'db',
        kind: 'db',
        label: 'UPDATE 재고',
        op: { type: 'write', conn: 'db', what: '재고 UPDATE' },
        chip: '진짜 객체',
        title: '두 번째 SQL도 따로 확정됩니다',
        body: 'UPDATE도 혼자 확정됩니다. 두 변경을 하나로 묶어 주는 것이 없습니다.',
      },
      {
        from: 'target',
        to: 'proxy',
        kind: 'return',
        label: '반환',
        chip: '진짜 객체',
        title: '돌아가는 길에도 프록시는 할 일이 없습니다',
        body: '연 적이 없으니 커밋할 것도 없습니다. 프록시는 결과를 그대로 돌려줍니다.',
      },
      {
        from: 'proxy',
        to: 'caller',
        kind: 'return',
        label: '반환',
        chip: '프록시',
        title: '겉으로는 아무 문제가 없습니다',
        body: '결과만 보면 밖에서 호출했을 때와 같아서 알아차리기 어렵습니다. 차이는 중간에 실패할 때 드러납니다. 메서드 결과를 예외로 바꿔 보세요.',
      },
    );
    return steps;
  }

  steps.push(
    {
      from: 'target',
      to: 'proxy',
      kind: 'throw',
      label: throwLabel,
      chip: '진짜 객체',
      title: '예외가 올라와도 열린 트랜잭션이 없습니다',
      body: `place()가 ${thrown.name}을 던졌고 예외는 checkout()을 지나 프록시까지 올라옵니다. 프록시는 이번 호출에서 트랜잭션을 연 적이 없습니다.${
        thrown.rollbackForException ? ' rollbackFor도 프록시가 읽어야 쓸모가 있는 설정입니다.' : ''
      }`,
    },
    {
      from: 'proxy',
      to: 'caller',
      kind: 'throw',
      label: throwLabel,
      chip: '프록시',
      title: '되돌릴 것이 없습니다',
      body: '예외는 컨트롤러로 전달되고 이미 확정된 INSERT는 DB에 남습니다. 예외가 런타임이든 체크든, rollbackFor가 있든 없든 결과가 같습니다.',
    },
  );
  return steps;
}

/** 그림 1에서 가장 긴 경우의 단계 수. 그림 높이를 고정하는 데 쓴다 */
export const PROXY_MAX_STEPS = Math.max(
  ...CALL_PATHS.flatMap((p) => OUTCOMES.map((o) => proxySteps(p.id, o.id).length)),
);

// ------------------------------------------------------------------
// 그림 2: 트랜잭션 안에서 다른 빈의 @Transactional 메서드를 부를 때
// ------------------------------------------------------------------

export const PROPAGATION_LANES: Lane[] = [
  { id: 'outerProxy', kind: 'proxy', x: 64, w: 96, label: '프록시', sub: '바깥' },
  { id: 'outerTarget', kind: 'target', x: 180, w: 108, label: 'place()', sub: '진짜 객체' },
  { id: 'innerProxy', kind: 'proxy', x: 320, w: 96, label: '프록시', sub: '안쪽' },
  { id: 'innerTarget', kind: 'target', x: 436, w: 108, label: 'pay()', sub: '진짜 객체' },
  { id: 'conn1', kind: 'conn', x: 580, w: 84, label: '커넥션 1', sub: '바깥이 연 것' },
  { id: 'conn2', kind: 'conn', x: 680, w: 84, label: '커넥션 2', sub: '새로 잡는 것' },
];

export const PROPAGATION_GROUPS: LaneGroup[] = [
  { label: 'orderService 빈', from: 'outerProxy', to: 'outerTarget' },
  { label: 'paymentService 빈', from: 'innerProxy', to: 'innerTarget' },
  { label: '데이터베이스', from: 'conn1', to: 'conn2' },
];

/** pay() 에 붙은 전파 속성 */
export type Propagation = 'required' | 'requiresNew';
/** pay() 의 결과. caught 는 pay() 가 던진 런타임 예외를 place() 가 잡는 경우 */
export type InnerResult = 'ok' | 'caught';

export const PROPAGATIONS: { id: Propagation; label: string }[] = [
  { id: 'required', label: 'REQUIRED' },
  { id: 'requiresNew', label: 'REQUIRES_NEW' },
];

export const INNER_RESULTS: { id: InnerResult; label: string }[] = [
  { id: 'ok', label: 'pay() 성공' },
  { id: 'caught', label: 'pay()의 예외를 place()가 잡음' },
];

export function propagationSteps(propagation: Propagation, inner: InnerResult): Step[] {
  const fresh = propagation === 'requiresNew';
  const innerConn = fresh ? 'conn2' : 'conn1';

  const steps: Step[] = [
    {
      from: 'outerProxy',
      to: 'conn1',
      kind: 'db',
      label: '트랜잭션 시작',
      op: { type: 'begin', conn: 'conn1', by: 'outerProxy' },
      chip: '바깥 프록시',
      title: 'OrderService의 프록시가 트랜잭션을 엽니다',
      body: '컨트롤러가 place()를 불렀습니다. OrderService의 프록시가 커넥션 1에서 트랜잭션을 시작합니다.',
    },
    {
      from: 'outerProxy',
      to: 'outerTarget',
      kind: 'call',
      label: 'place()',
      chip: '바깥 프록시',
      title: '진짜 place()가 실행됩니다',
      body: '트랜잭션이 열린 상태에서 프록시가 진짜 OrderService의 place()를 부릅니다.',
    },
    {
      from: 'outerTarget',
      to: 'conn1',
      kind: 'db',
      label: 'INSERT 주문',
      op: { type: 'write', conn: 'conn1', what: '주문 INSERT' },
      chip: 'place()',
      title: '주문을 저장합니다',
      body: '주문 INSERT가 커넥션 1에서 실행됩니다. 아직 확정되지 않았습니다.',
    },
    {
      from: 'outerTarget',
      to: 'innerProxy',
      kind: 'call',
      label: 'pay()',
      chip: 'place()',
      title: '다른 빈을 부르면 그 빈의 프록시를 지납니다',
      body: 'paymentService는 주입받은 다른 빈입니다. pay() 호출은 PaymentService의 프록시가 먼저 받습니다. 같은 클래스 안의 this 호출과 다른 점입니다.',
    },
    fresh
      ? {
          from: 'innerProxy',
          to: 'conn2',
          kind: 'db',
          label: '새 트랜잭션 시작',
          op: { type: 'begin', conn: 'conn2', by: 'innerProxy' },
          chip: '안쪽 프록시',
          title: 'REQUIRES_NEW: 커넥션을 하나 더 잡아 새로 엽니다',
          body: '안쪽 프록시는 바깥 트랜잭션을 잠시 멈춰 두고 커넥션 2를 가져와 새 트랜잭션을 시작합니다. 커넥션 1은 반납되지 않고 붙들린 채 기다립니다. 스레드 하나가 커넥션 두 개를 쥐고 있습니다.',
        }
      : {
          from: 'innerProxy',
          to: 'conn1',
          kind: 'db',
          label: '참여',
          op: { type: 'join', conn: 'conn1', by: 'innerProxy' },
          chip: '안쪽 프록시',
          title: 'REQUIRED: 열려 있는 트랜잭션에 참여합니다',
          body: '안쪽 프록시는 지금 스레드에 열린 트랜잭션이 있는지 봅니다. 있으므로 새로 열지 않고 거기에 참여합니다. 점선 테두리가 pay()의 범위이고 실제 트랜잭션은 바깥과 같은 하나입니다.',
        },
    {
      from: 'innerProxy',
      to: 'innerTarget',
      kind: 'call',
      label: 'pay()',
      chip: '안쪽 프록시',
      title: '진짜 pay()가 실행됩니다',
      body: '안쪽 프록시가 진짜 PaymentService의 pay()를 부릅니다.',
    },
    {
      from: 'innerTarget',
      to: innerConn,
      kind: 'db',
      label: 'INSERT 결제',
      op: { type: 'write', conn: innerConn, what: '결제 INSERT' },
      chip: 'pay()',
      title: fresh ? '결제 기록은 새 트랜잭션에 쌓입니다' : '결제 기록도 같은 트랜잭션에 쌓입니다',
      body: fresh
        ? '결제 INSERT는 커넥션 2에서 실행됩니다. 커넥션 1의 주문 INSERT와는 따로 확정되거나 따로 사라집니다.'
        : '결제 INSERT가 주문 INSERT와 같은 커넥션 1에서 실행됩니다. 두 변경의 운명은 이제 하나로 묶였습니다.',
    },
  ];

  if (inner === 'ok') {
    steps.push({
      from: 'innerTarget',
      to: 'innerProxy',
      kind: 'return',
      label: '반환',
      chip: 'pay()',
      title: 'pay()가 예외 없이 끝납니다',
      body: '결제가 성공해 안쪽 프록시로 돌아옵니다.',
    });
    if (fresh) {
      steps.push({
        from: 'innerProxy',
        to: 'conn2',
        kind: 'db',
        label: 'COMMIT',
        op: { type: 'commit', conn: 'conn2' },
        chip: '안쪽 프록시',
        title: '안쪽 트랜잭션만 먼저 커밋됩니다',
        body: '자기가 연 트랜잭션이므로 안쪽 프록시가 커밋합니다. 결제 기록이 지금 확정됩니다. 이 뒤에 바깥이 롤백되더라도 결제 기록은 남습니다.',
      });
    }
    steps.push(
      fresh
        ? {
            from: 'innerProxy',
            to: 'outerTarget',
            kind: 'return',
            label: '반환',
            chip: '안쪽 프록시',
            title: '멈춰 있던 바깥 트랜잭션이 이어집니다',
            body: '커넥션 2는 풀로 돌아가고 place()는 커넥션 1의 트랜잭션 안에서 계속 실행됩니다.',
          }
        : {
            from: 'innerProxy',
            to: 'outerTarget',
            kind: 'return',
            label: '반환',
            op: { type: 'leave', conn: 'conn1', by: 'innerProxy' },
            chip: '안쪽 프록시',
            title: '참여한 쪽은 커밋하지 않습니다',
            body: '안쪽 프록시는 트랜잭션을 연 당사자가 아니므로 커밋하지 않고 돌아갑니다. 결제 기록은 여전히 미확정입니다.',
          },
      {
        from: 'outerTarget',
        to: 'outerProxy',
        kind: 'return',
        label: '반환',
        chip: 'place()',
        title: 'place()가 끝납니다',
        body: 'place()가 예외 없이 끝나 바깥 프록시로 돌아옵니다.',
      },
      {
        from: 'outerProxy',
        to: 'conn1',
        kind: 'db',
        label: 'COMMIT',
        op: { type: 'commit', conn: 'conn1' },
        chip: '바깥 프록시',
        title: fresh ? '바깥 트랜잭션이 커밋됩니다' : '트랜잭션을 연 프록시가 커밋합니다',
        body: fresh
          ? '주문이 확정됩니다. 결제 기록은 앞에서 이미 확정됐습니다.'
          : '주문과 결제 기록이 이때 한꺼번에 확정됩니다.',
      },
      {
        from: 'outerProxy',
        to: null,
        kind: 'return',
        label: '반환',
        chip: '바깥 프록시',
        title: '호출한 쪽으로 돌아갑니다',
        body: fresh
          ? '트랜잭션 두 개가 각자 커밋됐습니다. 이 요청은 한동안 커넥션을 두 개 썼습니다.'
          : '프록시 두 개를 지났지만 실제 트랜잭션은 하나였습니다.',
      },
    );
    return steps;
  }

  steps.push(
    {
      from: 'innerTarget',
      to: 'innerProxy',
      kind: 'throw',
      label: '예외 (런타임)',
      chip: 'pay()',
      title: 'pay()가 런타임 예외를 던집니다',
      body: '결제가 거절되어 pay()가 PaymentFailedException을 던졌습니다. RuntimeException을 상속한 예외입니다. 예외는 place()에 닿기 전에 안쪽 프록시를 먼저 지납니다.',
    },
    fresh
      ? {
          from: 'innerProxy',
          to: 'conn2',
          kind: 'db',
          label: 'ROLLBACK',
          op: { type: 'rollback', conn: 'conn2' },
          chip: '안쪽 프록시',
          title: '안쪽 트랜잭션만 롤백됩니다',
          body: '안쪽 프록시가 자기가 연 트랜잭션을 롤백합니다. 결제 기록이 사라집니다. 커넥션 1의 트랜잭션에는 아무 표시도 남지 않습니다.',
        }
      : {
          from: 'innerProxy',
          to: 'conn1',
          kind: 'db',
          label: 'rollback-only 표시',
          op: { type: 'mark', conn: 'conn1' },
          chip: '안쪽 프록시',
          title: '안쪽 프록시가 rollback-only 표시를 남깁니다',
          body: '런타임 예외이므로 안쪽 프록시는 롤백을 요청합니다. 그런데 이 트랜잭션은 자기가 연 것이 아닙니다. 그래서 직접 롤백하지 못하고 트랜잭션에 롤백만 가능하다는 표시를 남깁니다.',
        },
    {
      from: 'innerProxy',
      to: 'outerTarget',
      kind: 'throw',
      label: '예외 (런타임)',
      op: fresh ? undefined : { type: 'leave', conn: 'conn1', by: 'innerProxy' },
      chip: '안쪽 프록시',
      title: '예외를 다시 던집니다',
      body: '안쪽 프록시는 받은 예외를 place()에게 그대로 다시 던집니다.',
    },
    {
      from: 'outerTarget',
      to: 'outerProxy',
      kind: 'return',
      label: 'catch 후 반환',
      chip: 'place()',
      title: 'place()가 예외를 잡고 끝까지 실행됩니다',
      body: 'place()는 try-catch로 예외를 잡아 로그만 남깁니다. 메서드는 예외 없이 끝났고 바깥 프록시는 실패가 있었는지 알지 못합니다.',
    },
    fresh
      ? {
          from: 'outerProxy',
          to: 'conn1',
          kind: 'db',
          label: 'COMMIT',
          op: { type: 'commit', conn: 'conn1' },
          chip: '바깥 프록시',
          title: '바깥 트랜잭션은 커밋됩니다',
          body: '커넥션 1의 트랜잭션에는 표시가 없으므로 그대로 커밋됩니다. 주문은 저장되고 결제 기록은 없습니다.',
        }
      : {
          from: 'outerProxy',
          to: 'conn1',
          kind: 'db',
          label: 'COMMIT 요청',
          op: { type: 'commit', conn: 'conn1' },
          chip: '바깥 프록시',
          title: '커밋을 요청했는데 롤백됩니다',
          body: '바깥 프록시는 평소처럼 커밋을 요청합니다. 트랜잭션 매니저가 rollback-only 표시를 발견하고 커밋 대신 롤백합니다. 주문과 결제 기록이 모두 사라집니다.',
        },
    fresh
      ? {
          from: 'outerProxy',
          to: null,
          kind: 'return',
          label: '반환',
          chip: '바깥 프록시',
          title: '호출한 쪽에는 성공으로 보입니다',
          body: '결제 실패가 주문 저장까지 끌고 가지 않았습니다. 안쪽의 실패를 바깥과 떼어 놓고 싶을 때 REQUIRES_NEW를 씁니다.',
        }
      : {
          from: 'outerProxy',
          to: null,
          kind: 'throw',
          label: 'UnexpectedRollbackException',
          chip: '바깥 프록시',
          title: '호출한 쪽은 UnexpectedRollbackException을 받습니다',
          body: '커밋을 요청한 쪽이 커밋된 줄 알고 넘어가지 않도록 Spring이 던지는 예외입니다. 분명히 예외를 잡았는데 바깥에서 다른 예외가 터지는 까닭이 여기에 있습니다.',
        },
  );
  return steps;
}

export const PROPAGATION_MAX_STEPS = Math.max(
  ...PROPAGATIONS.flatMap((p) => INNER_RESULTS.map((r) => propagationSteps(p.id, r.id).length)),
);

/** 줄 목록에서 커넥션 줄의 id 만 뽑는다 */
export const connIdsOf = (lanes: Lane[]): string[] => lanes.filter((l) => l.kind === 'conn').map((l) => l.id);
