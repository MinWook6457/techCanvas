/**
 * 격리 수준 그림의 계산. 화면과 무관한 순수 함수만 둔다.
 *
 * 트랜잭션 A, B 가 정해진 순서로 문장을 보낸다. 행은 덮어쓰지 않고 버전을 쌓는다.
 * 읽기는 "어느 사진(스냅샷)으로 보느냐"에 따라 버전을 고른다. 쓰기는 행 잠금을 잡는다.
 * 읽은 값, 기다림, 오류는 모두 이 규칙을 돌려서 얻는다. 시나리오별로 답을 적어 두지 않았다.
 *
 * 규칙의 출처 (적힌 것만 옮겼다)
 *  - PostgreSQL 19 문서 13.2 Transaction Isolation
 *  - MySQL 8.4 레퍼런스 17.7.2.1 Transaction Isolation Levels, 17.7.2.3 Consistent Nonlocking Reads,
 *    17.7.2.4 Locking Reads, 17.7.1 InnoDB Locking, 17.7.4 Phantom Rows, 17.7.5 Deadlocks
 *
 * 단순화한 것
 *  - 옛 버전 정리(VACUUM, purge)와 잠금 타임아웃이 없다.
 *  - InnoDB 의 잠금 범위는 인덱스에 따라 달라지지만 여기서는 "읽은 행 + 조건에 맞는 범위"로 고정했다.
 *  - PostgreSQL SERIALIZABLE 의 추적(SSI)은 "내가 읽은 것을 남이 고쳤다"는 화살표가
 *    한 트랜잭션에 들어오기도 하고 나가기도 하는지만 본다.
 *  - 교착 상태에서는 교착을 완성한 쪽(나중에 기다리기 시작한 쪽)을 롤백한다.
 *    실제 서버에서는 어느 쪽이 롤백될지 정해져 있지 않다.
 */

export type Product = 'postgres' | 'innodb';
export type Level = 'RU' | 'RC' | 'RR' | 'SER';
export type TxName = 'A' | 'B';
export type ScenarioId = 'dirty' | 'fuzzy' | 'phantom' | 'lost' | 'skew';

export const PRODUCTS: Record<Product, string> = { postgres: 'PostgreSQL', innodb: 'MySQL InnoDB' };
export const PRODUCT_ORDER: Product[] = ['postgres', 'innodb'];

export const LEVELS: Record<Level, string> = {
  RU: 'READ UNCOMMITTED',
  RC: 'READ COMMITTED',
  RR: 'REPEATABLE READ',
  SER: 'SERIALIZABLE',
};
export const LEVEL_ORDER: Level[] = ['RU', 'RC', 'RR', 'SER'];

/** 수준 이름 뒤에 조사 '은/는'을 붙인 꼴 ("리드는", "시리얼라이저블은") */
const LEVEL_TOPIC: Record<Level, string> = {
  RU: 'READ UNCOMMITTED는',
  RC: 'READ COMMITTED는',
  RR: 'REPEATABLE READ는',
  SER: 'SERIALIZABLE은',
};

/** 제품과 수준마다 "읽을 때 무엇을 보는가"를 한두 문장으로 */
export const RULES: Record<Product, Record<Level, string>> = {
  postgres: {
    RU: 'PostgreSQL에는 READ UNCOMMITTED가 따로 없습니다. 요청해도 READ COMMITTED로 움직여서 문장마다 사진을 새로 찍습니다.',
    RC: '문장을 시작할 때마다 사진을 새로 찍습니다. 그 순간까지 커밋된 것만 사진에 들어갑니다.',
    RR: '트랜잭션의 첫 문장에서 사진을 한 번 찍고 끝까지 그 사진만 봅니다. 사진을 찍은 뒤에 남이 고쳐 커밋한 행을 고치려 하면 오류가 납니다.',
    SER: 'REPEATABLE READ와 같은 사진을 쓰면서 누가 무엇을 읽고 썼는지 추적합니다. 차례로 실행한 결과와 어긋나면 한쪽을 롤백합니다.',
  },
  innodb: {
    RU: '사진을 찍지 않고 행에 적힌 최신 버전을 읽습니다. 커밋되지 않은 값도 보입니다.',
    RC: '일반 SELECT는 문장마다 사진을 새로 찍습니다. 그 순간까지 커밋된 것만 사진에 들어갑니다.',
    RR: '일반 SELECT는 트랜잭션의 첫 읽기에서 찍은 사진을 끝까지 봅니다. UPDATE와 DELETE는 사진이 아닌 최신 커밋 버전에 적용됩니다.',
    SER: '일반 SELECT가 SELECT ... FOR SHARE로 바뀝니다. 읽은 행과 범위에 공유 잠금이 걸려서 남의 쓰기를 기다리게 합니다.',
  },
};

/* ------------------------------------------------------------------ 시나리오 */

type Op =
  | { kind: 'read'; row: number }
  | { kind: 'count'; min: number }
  | { kind: 'sum' }
  /** UPDATE ... SET balance = balance + delta : 한 문장 안에서 읽고 쓴다 */
  | { kind: 'add'; row: number; delta: number }
  /** UPDATE ... SET balance = (애플리케이션이 앞서 읽은 값 - minus) */
  | { kind: 'writeBack'; row: number; minus: number }
  | { kind: 'insert'; row: number; value: number }
  | { kind: 'commit' }
  | { kind: 'rollback' };

export type OpKind = Op['kind'];

interface WhyContext {
  /** 이 트랜잭션이 그 행에서 마지막으로 읽은 값 */
  read: number;
  /** 이 트랜잭션이 마지막으로 읽은 합계 */
  total: number;
  /** 이번에 써넣을 값 */
  value: number;
}

interface Line {
  tx: TxName;
  op: Op;
  /** 애플리케이션이 이 문장을 보내는 까닭 (설명의 첫 문장) */
  why?: (ctx: WhyContext) => string;
}

export interface ScenarioInfo {
  id: ScenarioId;
  /** 선택 버튼에 쓰는 이름 */
  label: string;
  /** 널리 쓰는 영어 이름 */
  english: string;
  /** 두 트랜잭션이 맡은 일 */
  roles: Record<TxName, string>;
  intro: string;
}

interface Scenario extends ScenarioInfo {
  rows: { row: number; value: number }[];
  script: Line[];
  judge: (run: Finished) => Pick<Verdict, 'prevented' | 'body'>;
}

/* ------------------------------------------------------------------ 결과 형식 */

export type ReadMode = 'snapshot' | 'dirty' | 'locking';

export interface ReadInfo {
  mode: ReadMode;
  /** 이 읽기가 본 사진을 찍은 단계. 사진을 쓰지 않는 읽기는 null */
  snapshotAt: number | null;
  /** 결과에 들어간 버전 */
  versions: number[];
  value: number;
  /** 커밋되지 않은 남의 버전을 읽었는가 */
  dirty: boolean;
}

export interface Step {
  /** 1부터 세는 단계 번호 */
  no: number;
  tx: TxName;
  kind: OpKind;
  outcome: 'ok' | 'wait' | 'error';
  /** 잠금을 기다리다가 이어서 실행된 문장인가 */
  resumed: boolean;
  /** outcome 이 wait 일 때: 기다림이 끝난 단계 */
  waitEnd: number | null;
  /** 시간표 카드의 첫 줄과 둘째 줄 */
  label: string;
  result: string;
  sql: string;
  /** 서버가 돌려준 오류 문구 */
  error: string | null;
  read: ReadInfo | null;
  /** 이 문장이 만든 버전 */
  wrote: number | null;
  title: string;
  body: string;
}

export interface VersionInfo {
  id: number;
  row: number;
  value: number;
  /** 만든 트랜잭션. null 은 처음부터 있던 값 */
  by: TxName | null;
  bornAt: number;
  committedAt: number | null;
  abortedAt: number | null;
  /** 같은 행의 더 새로운 버전이 커밋되어 옛 버전이 된 단계 */
  supersededAt: number | null;
}

export interface Verdict {
  prevented: boolean;
  /** 막느라 치른 값 */
  cost: 'none' | 'wait' | 'abort';
  mark: string;
  title: string;
  body: string;
}

export interface Run {
  scenario: ScenarioId;
  level: Level;
  product: Product;
  steps: Step[];
  versions: VersionInfo[];
  /** 모두 끝난 뒤 행마다 확정된 값 */
  final: { row: number; value: number }[];
  ended: Record<TxName, 'committed' | 'aborted'>;
  verdict: Verdict;
}

type Finished = Pick<Run, 'steps' | 'final' | 'ended' | 'product'>;

/* ------------------------------------------------------------------ 글자 다듬기 */

/** 음수는 진짜 빼기 기호로 */
export const fmt = (n: number) => (n < 0 ? `−${-n}` : `${n}`);

/** 숫자를 소리 내어 읽었을 때 받침으로 끝나는가 (십·백·천·만과 1·3·6·7·8) */
function endsClosed(n: number): boolean {
  const last = Math.abs(n) % 10;
  return last === 0 || [1, 3, 6, 7, 8].includes(last);
}

/** 숫자 뒤에 조사를 붙인다: josa(500, '을', '를') → "500을" */
function josa(n: number, closed: string, open: string): string {
  return `${fmt(n)}${endsClosed(n) ? closed : open}`;
}

/** "900으로", "2로": ㄹ 받침(1·7·8)과 받침 없는 수는 '로' */
function josaRo(n: number): string {
  const last = Math.abs(n) % 10;
  return `${fmt(n)}${endsClosed(n) && ![1, 7, 8].includes(last) ? '으로' : '로'}`;
}

const STATEMENT: Record<OpKind, string> = {
  read: 'SELECT',
  count: 'SELECT',
  sum: 'SELECT',
  add: 'UPDATE',
  writeBack: 'UPDATE',
  insert: 'INSERT',
  commit: 'COMMIT',
  rollback: 'ROLLBACK',
};

const reads = (run: Finished, tx: TxName) =>
  run.steps.filter((s) => s.tx === tx && s.outcome === 'ok' && s.read).map((s) => s.read!.value);
const waited = (run: Finished) => run.steps.some((s) => s.outcome === 'wait');
const deadlocked = (run: Finished) => run.steps.some((s) => s.error?.includes('Deadlock'));
const balance = (run: Finished, row: number) => run.final.find((f) => f.row === row)!.value;

const SCENARIO_LIST: Scenario[] = [
  {
    id: 'dirty',
    label: '커밋 안 된 값 읽기',
    english: 'dirty read',
    roles: { A: '두 번 읽는다', B: '고치다 취소' },
    intro:
      '1번 계좌의 잔액은 1000입니다. B가 500을 출금하다가 취소합니다. A는 그 도중에 한 번, 취소된 뒤에 한 번 잔액을 읽습니다. A가 첫 번째에 무엇을 받는지 보세요.',
    rows: [{ row: 1, value: 1000 }],
    script: [
      { tx: 'B', op: { kind: 'add', row: 1, delta: -500 } },
      { tx: 'A', op: { kind: 'read', row: 1 } },
      { tx: 'B', op: { kind: 'rollback' } },
      { tx: 'A', op: { kind: 'read', row: 1 } },
      { tx: 'A', op: { kind: 'commit' } },
    ],
    judge: (run) => {
      const dirty = run.steps.find((s) => s.read?.dirty);
      if (dirty) {
        return {
          prevented: false,
          body: `A가 처음 읽은 ${josa(dirty.read!.value, '은', '는')} B가 롤백하면서 사라진 값입니다. 한 번도 확정된 적 없는 잔액으로 다음 계산을 하게 됩니다.`,
        };
      }
      const value = reads(run, 'A')[0]!;
      return {
        prevented: true,
        body: waited(run)
          ? `A의 SELECT는 B가 끝날 때까지 기다렸다가 커밋된 값 ${josa(value, '을', '를')} 읽었습니다. 쓰다 만 값은 보지 않았지만 읽기가 쓰기에 막혔습니다.`
          : `A는 두 번 모두 커밋된 값 ${fmt(value)}만 읽었습니다. B가 쓰다 만 값은 A에게 한 번도 보이지 않았습니다.`,
      };
    },
  },
  {
    id: 'fuzzy',
    label: '같은 값 두 번 읽기',
    english: 'non-repeatable read',
    roles: { A: '두 번 읽는다', B: '사이에 고친다' },
    intro:
      '1번 계좌의 잔액은 1000입니다. A가 잔액을 두 번 읽는 사이에 B가 500을 출금하고 커밋합니다. A의 두 번째 읽기가 무엇을 받는지 보세요.',
    rows: [{ row: 1, value: 1000 }],
    script: [
      { tx: 'A', op: { kind: 'read', row: 1 } },
      { tx: 'B', op: { kind: 'add', row: 1, delta: -500 } },
      { tx: 'B', op: { kind: 'commit' } },
      { tx: 'A', op: { kind: 'read', row: 1 } },
      { tx: 'A', op: { kind: 'commit' } },
    ],
    judge: (run) => {
      const [first, second] = reads(run, 'A') as [number, number];
      if (first !== second) {
        return {
          prevented: false,
          body: `A는 같은 행을 두 번 읽어 ${josa(first, '과', '와')} ${josa(second, '을', '를')} 받았습니다. 둘 다 커밋된 값이지만 한 트랜잭션 안에서 서로 다릅니다.`,
        };
      }
      return {
        prevented: true,
        body: waited(run)
          ? `A가 읽은 행을 B가 고치지 못하고 기다렸습니다. A는 두 번 모두 ${josa(first, '을', '를')} 읽었고 B의 UPDATE는 A가 끝난 뒤에야 실행되었습니다.`
          : `A는 두 번 모두 ${josa(first, '을', '를')} 읽었습니다. B의 변경은 이미 커밋되었지만 A가 보는 사진에는 없습니다.`,
      };
    },
  },
  {
    id: 'phantom',
    label: '없던 행 나타나기',
    english: 'phantom read',
    roles: { A: '두 번 센다', B: '행을 넣는다' },
    intro:
      '잔액이 500 이상인 계좌는 지금 1번 하나입니다. A가 이 조건으로 두 번 세는 사이에 B가 잔액 700인 3번 계좌를 넣고 커밋합니다.',
    rows: [
      { row: 1, value: 1000 },
      { row: 2, value: 300 },
    ],
    script: [
      { tx: 'A', op: { kind: 'count', min: 500 } },
      { tx: 'B', op: { kind: 'insert', row: 3, value: 700 } },
      { tx: 'B', op: { kind: 'commit' } },
      { tx: 'A', op: { kind: 'count', min: 500 } },
      { tx: 'A', op: { kind: 'commit' } },
    ],
    judge: (run) => {
      const [first, second] = reads(run, 'A') as [number, number];
      if (first !== second) {
        return {
          prevented: false,
          body: `같은 조건으로 두 번 세었는데 ${first}건이 ${second}건이 되었습니다. 먼저 읽은 행은 그대로이고 없던 행이 끼어들었습니다.`,
        };
      }
      return {
        prevented: true,
        body: waited(run)
          ? `B의 INSERT는 A가 끝날 때까지 기다렸습니다. A는 두 번 모두 ${first}건을 받았습니다.`
          : `A는 두 번 모두 ${first}건을 받았습니다. B가 넣은 행은 이미 커밋되었지만 A가 보는 사진에는 없습니다.`,
      };
    },
  },
  {
    id: 'lost',
    label: '갱신 유실',
    english: 'lost update',
    roles: { A: '100 출금', B: '300 출금' },
    intro:
      '1번 계좌의 잔액은 1000입니다. A는 100을, B는 300을 출금하려고 합니다. 둘 다 잔액을 먼저 읽고 애플리케이션에서 뺄셈을 한 다음 그 결과를 써넣습니다. 600이 남아야 맞습니다.',
    rows: [{ row: 1, value: 1000 }],
    script: [
      { tx: 'A', op: { kind: 'read', row: 1 } },
      { tx: 'B', op: { kind: 'read', row: 1 } },
      {
        tx: 'A',
        op: { kind: 'writeBack', row: 1, minus: 100 },
        why: ({ read, value }) => `A는 아까 읽은 ${fmt(read)}에서 100을 뺀 ${josa(value, '을', '를')} 써넣습니다.`,
      },
      { tx: 'A', op: { kind: 'commit' } },
      {
        tx: 'B',
        op: { kind: 'writeBack', row: 1, minus: 300 },
        why: ({ read, value }) => `B는 아까 읽은 ${fmt(read)}에서 300을 뺀 ${josa(value, '을', '를')} 써넣으려 합니다.`,
      },
      { tx: 'B', op: { kind: 'commit' } },
    ],
    judge: (run) => {
      const left = balance(run, 1);
      const bothCommitted = run.ended.A === 'committed' && run.ended.B === 'committed';
      if (bothCommitted && left !== 600) {
        return {
          prevented: false,
          body: `A가 100, B가 300을 출금했으니 600이 남아야 하는데 잔액은 ${fmt(left)}입니다. 두 트랜잭션 모두 성공했다고 알고 있지만 A의 출금은 흔적 없이 사라졌습니다.`,
        };
      }
      return {
        prevented: true,
        body: deadlocked(run)
          ? `교착 상태로 B가 롤백되어 잔액은 A의 출금만 반영된 ${fmt(left)}입니다. 사라진 갱신은 없습니다. 대신 A는 기다렸고 B는 처음부터 다시 실행해야 합니다.`
          : `B의 UPDATE가 오류로 거절되어 잔액은 A의 출금만 반영된 ${fmt(left)}입니다. 사라진 갱신은 없습니다. 대신 B는 트랜잭션을 처음부터 다시 실행해야 합니다.`,
      };
    },
  },
  {
    id: 'skew',
    label: '쓰기 치우침',
    english: 'write skew',
    roles: { A: '1번에서 출금', B: '2번에서 출금' },
    intro:
      '한 사람의 계좌 둘에 600씩 들어 있습니다. 은행은 두 계좌의 합이 0 이상이기만 하면 한쪽이 마이너스가 되는 것을 허용합니다. A와 B가 합계를 확인한 뒤 서로 다른 계좌에서 1000씩 출금합니다.',
    rows: [
      { row: 1, value: 600 },
      { row: 2, value: 600 },
    ],
    script: [
      { tx: 'A', op: { kind: 'sum' } },
      { tx: 'B', op: { kind: 'sum' } },
      {
        tx: 'A',
        op: { kind: 'add', row: 1, delta: -1000 },
        why: ({ total }) => `A는 합계 ${fmt(total)}에서 1000을 빼도 0 이상이라고 판단했습니다.`,
      },
      {
        tx: 'B',
        op: { kind: 'add', row: 2, delta: -1000 },
        why: ({ total }) => `B도 자기가 읽은 합계 ${fmt(total)}만 믿고 출금합니다.`,
      },
      { tx: 'A', op: { kind: 'commit' } },
      { tx: 'B', op: { kind: 'commit' } },
    ],
    judge: (run) => {
      const total = run.final.reduce((sum, f) => sum + f.value, 0);
      if (total < 0) {
        return {
          prevented: false,
          body: `두 계좌의 합이 ${josa(total, '이', '가')} 되어 합계는 0 이상이어야 한다는 규칙이 깨졌습니다. 각자 읽은 합계로는 문제가 없었고 서로 다른 행을 고쳤으므로 잠금도 부딪치지 않았습니다.`,
        };
      }
      return {
        prevented: true,
        body: deadlocked(run)
          ? `교착 상태로 B가 롤백되어 합계는 ${fmt(total)}에 머물렀습니다. B가 다시 실행하면 합계 ${josa(total, '을', '를')} 읽게 되므로 출금을 포기합니다.`
          : `B의 커밋이 거절되어 합계는 ${fmt(total)}에 머물렀습니다. B가 다시 실행하면 합계 ${josa(total, '을', '를')} 읽게 되므로 출금을 포기합니다.`,
      };
    },
  },
];

const BY_ID = new Map<ScenarioId, Scenario>(SCENARIO_LIST.map((s) => [s.id, s]));

export const SCENARIOS: ScenarioInfo[] = SCENARIO_LIST.map(({ id, label, english, roles, intro }) => ({
  id,
  label,
  english,
  roles,
  intro,
}));

/* ------------------------------------------------------------------ 엔진 */

interface VersionRec {
  id: number;
  row: number;
  value: number;
  by: TxName | null;
  bornAt: number;
}

interface Snapshot {
  takenAt: number;
  /** 사진을 찍는 순간 이미 커밋되어 있던 트랜잭션 */
  sees: TxName[];
}

interface TxRec {
  name: TxName;
  status: 'idle' | 'active' | 'committed' | 'aborted';
  endedAt: number | null;
  /** 트랜잭션 전체가 함께 쓰는 사진 (REPEATABLE READ, PostgreSQL SERIALIZABLE) */
  snapshot: Snapshot | null;
  lastRead: Map<number, number>;
  lastTotal: number;
  /* 잠금 대기 */
  pending: Line | null;
  waitingFor: TxName[];
  deferred: Line[];
  /* PostgreSQL SERIALIZABLE 의 추적 */
  readRows: Set<number>;
  readRanges: ((value: number) => boolean)[];
  /** 내가 읽은 것을 고친 트랜잭션 / 내가 고친 것을 읽은 트랜잭션 */
  outTo: Set<TxName>;
  inFrom: Set<TxName>;
}

interface Lock {
  tx: TxName;
  row: number;
  mode: 'S' | 'X';
}

interface RangeLock {
  tx: TxName;
  covers: (value: number) => boolean;
}

const NAMES: TxName[] = ['A', 'B'];

const newTx = (name: TxName): TxRec => ({
  name,
  status: 'idle',
  endedAt: null,
  snapshot: null,
  lastRead: new Map(),
  lastTotal: 0,
  pending: null,
  waitingFor: [],
  deferred: [],
  readRows: new Set(),
  readRanges: [],
  outTo: new Set(),
  inFrom: new Set(),
});

function sqlOf(op: Op, value: number | null, lockingRead: boolean): string {
  const share = lockingRead ? '  -- InnoDB가 FOR SHARE를 붙여 실행' : '';
  switch (op.kind) {
    case 'read':
      return `SELECT balance FROM account WHERE id = ${op.row};${share}`;
    case 'count':
      return `SELECT COUNT(*) FROM account WHERE balance >= ${op.min};${share}`;
    case 'sum':
      return `SELECT SUM(balance) FROM account;${share}`;
    case 'add':
      return `UPDATE account SET balance = balance ${op.delta < 0 ? '-' : '+'} ${Math.abs(op.delta)} WHERE id = ${op.row};`;
    case 'writeBack':
      return `UPDATE account SET balance = ${value} WHERE id = ${op.row};  -- 애플리케이션이 계산한 값`;
    case 'insert':
      return `INSERT INTO account (id, balance) VALUES (${op.row}, ${op.value});`;
    case 'commit':
      return 'COMMIT;';
    case 'rollback':
      return 'ROLLBACK;';
  }
}

function labelOf(op: Op): string {
  switch (op.kind) {
    case 'read':
      return 'SELECT 잔액';
    case 'count':
      return 'COUNT(*)';
    case 'sum':
      return 'SUM(잔액)';
    case 'add':
    case 'writeBack':
      return `UPDATE ${op.row}번`;
    case 'insert':
      return `INSERT ${op.row}번`;
    case 'commit':
      return 'COMMIT';
    case 'rollback':
      return 'ROLLBACK';
  }
}

/** 한 조합(시나리오 × 격리 수준 × 제품)을 처음부터 끝까지 돌린다 */
export function simulate(scenarioId: ScenarioId, level: Level, product: Product): Run {
  const scenario = BY_ID.get(scenarioId)!;
  const pg = product === 'postgres';
  /** 트랜잭션 전체가 사진 한 장을 쓰는가 */
  const oneSnapshot = level === 'RR' || (pg && level === 'SER');
  /** PostgreSQL 은 어느 수준에서도 사진으로 읽는다. InnoDB 는 양 끝 수준에서 달라진다. */
  const mode: ReadMode = pg ? 'snapshot' : level === 'RU' ? 'dirty' : level === 'SER' ? 'locking' : 'snapshot';
  const tracking = pg && level === 'SER';

  const versions: VersionRec[] = scenario.rows.map((r, id) => ({ id, row: r.row, value: r.value, by: null, bornAt: 0 }));
  const txs: Record<TxName, TxRec> = { A: newTx('A'), B: newTx('B') };
  let locks: Lock[] = [];
  let ranges: RangeLock[] = [];
  const steps: Step[] = [];

  /* ---- 버전 고르기 ---- */
  const last = (list: VersionRec[]) => (list.length > 0 ? list[list.length - 1]! : null);
  const alive = (v: VersionRec) => v.by === null || txs[v.by].status !== 'aborted';
  const settled = (v: VersionRec, self: TxName) => v.by === null || v.by === self || txs[v.by].status === 'committed';
  const inSnapshot = (v: VersionRec, self: TxName, snap: Snapshot) => v.by === null || v.by === self || snap.sees.includes(v.by);

  const rowIds = () => [...new Set(versions.filter(alive).map((v) => v.row))];
  /** 커밋된 것 가운데 가장 새로운 버전 (내가 쓴 것은 커밋 전이어도 보인다) */
  const latestCommitted = (row: number, self: TxName) => last(versions.filter((v) => v.row === row && settled(v, self)));
  /** 커밋 여부를 가리지 않고 가장 새로운 버전 */
  const latestAny = (row: number) => last(versions.filter((v) => v.row === row && alive(v)));
  /** 사진에 들어 있는 것 가운데 가장 새로운 버전 */
  const visible = (row: number, self: TxName, snap: Snapshot) =>
    last(versions.filter((v) => v.row === row && inSnapshot(v, self, snap)));

  const takeSnapshot = (no: number): Snapshot => ({
    takenAt: no,
    sees: NAMES.filter((name) => txs[name].status === 'committed'),
  });

  /* ---- 잠금 ---- */
  const grant = (tx: TxName, row: number, lockMode: 'S' | 'X') => {
    const mine = locks.find((l) => l.tx === tx && l.row === row);
    if (!mine) locks.push({ tx, row, mode: lockMode });
    else if (lockMode === 'X') mine.mode = 'X';
  };
  const release = (tx: TxName) => {
    locks = locks.filter((l) => l.tx !== tx);
    ranges = ranges.filter((r) => r.tx !== tx);
  };

  /** 이 문장을 지금 실행하지 못하게 막고 있는 트랜잭션들 */
  const blockers = (tx: TxRec, op: Op): TxName[] => {
    const found = new Set<TxName>();
    const held = (test: (l: Lock) => boolean) =>
      locks.filter((l) => l.tx !== tx.name && test(l)).forEach((l) => found.add(l.tx));
    switch (op.kind) {
      case 'read':
      case 'count':
      case 'sum': {
        // 사진으로 읽는 읽기는 아무 잠금도 기다리지 않는다
        if (mode !== 'locking') break;
        const scanned = op.kind === 'read' ? [op.row] : rowIds();
        held((l) => l.mode === 'X' && scanned.includes(l.row));
        break;
      }
      case 'add':
      case 'writeBack':
        held((l) => l.row === op.row);
        break;
      case 'insert':
        ranges.filter((r) => r.tx !== tx.name && r.covers(op.value)).forEach((r) => found.add(r.tx));
        break;
      default:
        break;
    }
    return [...found];
  };

  /* ---- PostgreSQL SERIALIZABLE: 읽은 것을 남이 고쳤다는 화살표 ---- */
  const addEdge = (reader: TxName, writer: TxName) => {
    txs[reader].outTo.add(writer);
    txs[writer].inFrom.add(reader);
  };
  const noteWrite = (writer: TxRec, created: VersionRec, replaced: VersionRec | null) => {
    if (!tracking) return;
    for (const name of NAMES) {
      const reader = txs[name];
      if (name === writer.name || reader.status === 'idle' || reader.status === 'aborted') continue;
      // 읽은 쪽이 내 사진보다 먼저 끝났다면 동시에 돈 것이 아니다
      if (reader.status === 'committed' && writer.snapshot?.sees.includes(name)) continue;
      const touched =
        reader.readRows.has(created.row) ||
        reader.readRanges.some((covers) => covers(created.value) || (replaced !== null && covers(replaced.value)));
      if (touched) addEdge(name, writer.name);
    }
  };

  /* ---- 끝내기 ---- */
  const abort = (tx: TxRec, no: number) => {
    tx.status = 'aborted';
    tx.endedAt = no;
    tx.pending = null;
    tx.waitingFor = [];
    tx.deferred = [];
    release(tx.name);
    for (const name of NAMES) {
      txs[name].outTo.delete(tx.name);
      txs[name].inFrom.delete(tx.name);
    }
  };

  const firstWrite = () => !steps.some((s) => s.wrote !== null);

  /** 잠금이 풀리면 기다리던 문장을 다시 시도한다. 그 뒤로 밀려 있던 문장도 이어서 실행한다. */
  const wake = () => {
    for (const name of NAMES) {
      const tx = txs[name];
      if (tx.status !== 'active' || !tx.pending) continue;
      if (blockers(tx, tx.pending.op).length > 0) continue;
      const line = tx.pending;
      const freedBy = tx.waitingFor;
      tx.pending = null;
      tx.waitingFor = [];
      exec(tx, line, freedBy);
      while (tx.status === 'active' && !tx.pending && tx.deferred.length > 0) exec(tx, tx.deferred.shift()!, null);
    }
  };

  /** 문장 하나를 실행해서 단계 하나를 남긴다. freedBy 는 기다림이 풀려 이어 실행될 때만 들어온다. */
  function exec(tx: TxRec, line: Line, freedBy: TxName[] | null): void {
    const { op } = line;
    const no = steps.length + 1;
    const me = tx.name;
    if (tx.status === 'idle') tx.status = 'active';

    const push = (part: Pick<Step, 'outcome' | 'result' | 'title' | 'body'> & Partial<Step>) => {
      const resumedNote = freedBy ? `${freedBy.join(', ')}가 끝나 잠금이 풀렸습니다. 멈춰 있던 문장이 이어집니다. ` : '';
      steps.push({
        no,
        tx: me,
        kind: op.kind,
        resumed: freedBy !== null,
        waitEnd: null,
        label: labelOf(op),
        sql: sqlOf(op, null, false),
        error: null,
        read: null,
        wrote: null,
        ...part,
        body: resumedNote + part.body,
      });
      if (freedBy) {
        const waiting = [...steps].reverse().find((s) => s.tx === me && s.outcome === 'wait' && s.waitEnd === null);
        if (waiting) waiting.waitEnd = no;
      }
    };

    /* ---------- COMMIT ---------- */
    if (op.kind === 'commit') {
      if (tracking) {
        const out = [...tx.outTo].find((name) => txs[name].status === 'committed');
        const into = [...tx.inFrom].find((name) => txs[name].status !== 'aborted');
        if (out && into) {
          push({
            outcome: 'error',
            result: '오류 → 롤백',
            error: 'ERROR:  could not serialize access due to read/write dependencies among transactions',
            title: `${me}의 커밋이 거절됩니다`,
            body: `${out}는 ${me}가 읽은 값을 고쳤고 ${me}는 ${into}가 읽은 값을 고쳤습니다. 한 번에 하나씩 차례로 실행했다면 나올 수 없는 조합입니다. PostgreSQL은 먼저 커밋한 쪽을 살리고 ${me}를 롤백합니다.`,
          });
          abort(tx, no);
          wake();
          return;
        }
      }
      const wrote = versions.some((v) => v.by === me);
      tx.status = 'committed';
      tx.endedAt = no;
      release(me);
      const body = wrote
        ? mode === 'locking'
          ? `${me}가 만든 버전이 확정되고 잡고 있던 잠금이 모두 풀립니다.`
          : mode === 'dirty'
            ? `${me}가 만든 버전이 확정됩니다.`
            : `${me}가 만든 버전이 확정됩니다. 지금부터 새로 찍는 사진에는 이 값이 들어갑니다.`
        : mode === 'locking'
          ? `${me}가 읽으면서 걸어 둔 공유 잠금이 모두 풀립니다.`
          : `${me}는 읽기만 했으므로 남기는 것이 없습니다.`;
      push({ outcome: 'ok', result: '확정', title: `${me}가 커밋합니다`, body });
      wake();
      return;
    }

    /* ---------- ROLLBACK ---------- */
    if (op.kind === 'rollback') {
      const mine = versions.filter((v) => v.by === me);
      const undone = last(mine);
      abort(tx, no);
      push({
        outcome: 'ok',
        result: '취소',
        title: `${me}가 롤백합니다`,
        body: undone
          ? `${me}가 만든 버전 ${josa(undone.value, '은', '는')} 없던 일이 됩니다. 한 번도 확정된 적이 없는 값입니다.`
          : `${me}가 한 일은 없던 일이 됩니다.`,
      });
      wake();
      return;
    }

    /* ---------- 잠금 확인 ---------- */
    const blocked = blockers(tx, op);
    if (blocked.length > 0) {
      const by = blocked[0]!;
      const intended = op.kind === 'writeBack' ? tx.lastRead.get(op.row)! - op.minus : null;
      const deadlock = blocked.some((name) => txs[name].pending !== null && txs[name].waitingFor.includes(me));
      if (deadlock) {
        push({
          outcome: 'error',
          result: '오류 → 롤백',
          sql: sqlOf(op, intended, false),
          error: pg ? null : 'ERROR 1213 (40001): Deadlock found when trying to get lock; try restarting transaction',
          title: `교착 상태: ${me}가 롤백됩니다`,
          body: `${by}는 ${me}의 잠금이 풀리기를 기다리는 중인데 ${me}도 ${by}의 잠금이 풀려야 진행할 수 있습니다. 기다려도 끝나지 않으므로 ${pg ? 'PostgreSQL이' : 'InnoDB가'} 한쪽을 롤백합니다. 그림에서는 교착을 완성한 ${me}를 골랐습니다.`,
        });
        abort(tx, no);
        wake();
        return;
      }
      tx.pending = line;
      tx.waitingFor = blocked;
      const reason =
        op.kind === 'insert'
          ? `${by}가 읽으면서 그 범위에 간격 잠금까지 걸어 두었습니다. 범위 안에 끼어드는 INSERT는 ${by}가 끝날 때까지 기다립니다.`
          : op.kind === 'add' || op.kind === 'writeBack'
            ? locks.some((l) => l.tx === by && l.row === op.row && l.mode === 'X')
              ? `${by}가 이 행을 먼저 고치고 아직 끝내지 않았습니다. 같은 행을 두 트랜잭션이 동시에 고칠 수는 없으므로 기다립니다.`
              : `${by}가 이 행을 읽으면서 공유 잠금을 걸어 두었습니다. 고치려면 배타 잠금이 필요하므로 ${by}가 끝날 때까지 기다립니다.`
            : `${by}가 고친 행에는 배타 잠금이 걸려 있습니다. InnoDB의 SERIALIZABLE에서는 읽기도 공유 잠금을 얻어야 하므로 ${by}가 끝날 때까지 기다립니다.`;
      push({
        outcome: 'wait',
        result: '잠금 대기',
        sql: sqlOf(op, intended, mode === 'locking'),
        title: `${me}의 ${STATEMENT[op.kind]}가 기다립니다`,
        body: reason,
      });
      return;
    }

    // PostgreSQL 의 REPEATABLE READ 와 SERIALIZABLE 은 읽기든 쓰기든 첫 문장에서 사진을 찍는다
    if (pg && oneSnapshot && !tx.snapshot) tx.snapshot = takeSnapshot(no);

    /* ---------- 읽기 ---------- */
    if (op.kind === 'read' || op.kind === 'count' || op.kind === 'sum') {
      let snap: Snapshot | null = null;
      if (mode === 'snapshot') {
        // InnoDB 의 REPEATABLE READ 는 첫 읽기에서 사진을 찍는다
        if (oneSnapshot) snap = tx.snapshot ??= takeSnapshot(no);
        else snap = takeSnapshot(no);
      }
      const pick = (row: number) =>
        mode === 'snapshot' ? visible(row, me, snap!) : mode === 'dirty' ? latestAny(row) : latestCommitted(row, me);

      if (mode === 'locking') {
        const scanned = op.kind === 'read' ? [op.row] : rowIds();
        for (const row of scanned) grant(me, row, 'S');
        if (op.kind === 'count') ranges.push({ tx: me, covers: (value) => value >= op.min });
        if (op.kind === 'sum') ranges.push({ tx: me, covers: () => true });
      }

      let picked: VersionRec[];
      let value: number;
      if (op.kind === 'read') {
        picked = [pick(op.row)!];
        value = picked[0]!.value;
        tx.lastRead.set(op.row, value);
      } else {
        const seen = rowIds()
          .map(pick)
          .filter((v): v is VersionRec => v !== null);
        picked = op.kind === 'count' ? seen.filter((v) => v.value >= op.min) : seen;
        value = op.kind === 'count' ? picked.length : picked.reduce((sum, v) => sum + v.value, 0);
        tx.lastTotal = value;
      }

      if (tracking) {
        if (op.kind === 'read') tx.readRows.add(op.row);
        else tx.readRanges.push(op.kind === 'count' ? (v) => v >= op.min : () => true);
        for (const w of versions) {
          if (w.by === null || w.by === me || !alive(w) || inSnapshot(w, me, snap!)) continue;
          const mattered =
            op.kind === 'read'
              ? w.row === op.row
              : op.kind === 'sum' || w.value >= op.min || (visible(w.row, me, snap!)?.value ?? -Infinity) >= op.min;
          if (mattered) addEdge(me, w.by);
        }
      }

      // 남이 만든 버전 가운데 이 읽기와 관계있는 것을 하나씩 짚는다
      const earlier = steps.filter((s) => s.tx === me && s.outcome === 'ok' && s.read !== null);
      const readBefore = earlier.length > 0;
      const lastReadAt = readBefore ? earlier[earlier.length - 1]!.no : 0;
      const facts: string[] = [];
      let dirty = false;
      for (const w of versions) {
        if (w.by === null || w.by === me) continue;
        if (op.kind === 'read' && w.row !== op.row) continue;
        const what = (closed: string, open: string) =>
          (op.kind === 'read' ? '' : `${w.row}번 계좌의 잔액 `) + josa(w.value, closed, open);
        const owner = txs[w.by];
        if (owner.status === 'aborted') {
          // 롤백 소식은 그 뒤 첫 읽기에서 한 번만 전한다
          if (owner.endedAt! > lastReadAt) facts.push(`${w.by}가 롤백했으므로 ${what('은', '는')} 어디에도 남아 있지 않습니다.`);
        } else if (picked.includes(w)) {
          if (owner.status === 'active') {
            dirty = true;
            facts.push(`${w.by}가 아직 커밋하지 않은 ${what('을', '를')} 그대로 읽었습니다.`);
          } else if (mode === 'snapshot') {
            facts.push(`${w.by}가 커밋한 ${what('이', '가')} 사진에 들어 있습니다.`);
          } else {
            facts.push(`${w.by}가 커밋한 ${what('이', '가')} 최신 버전입니다.`);
          }
        } else if (mode === 'snapshot' && !inSnapshot(w, me, snap!)) {
          facts.push(
            owner.status === 'active'
              ? `${w.by}가 쓴 ${what('은', '는')} 아직 커밋되지 않아 사진에 들어가지 않습니다.`
              : `${w.by}가 커밋한 ${what('은', '는')} 사진을 찍은 뒤에 생긴 버전이라 보이지 않습니다.`,
          );
        }
      }

      let how: string;
      if (mode === 'dirty') {
        how = readBefore
          ? '이번에도 사진 없이 행의 최신 버전을 읽습니다.'
          : 'READ UNCOMMITTED는 사진을 찍지 않습니다. 행에 지금 적혀 있는 최신 버전을 커밋 여부와 상관없이 읽습니다.';
      } else if (mode === 'locking') {
        how = readBefore
          ? '앞에서 공유 잠금을 걸어 둔 곳을 다시 읽습니다. 그 사이 아무도 고칠 수 없었습니다.'
          : `InnoDB의 SERIALIZABLE은 일반 SELECT를 SELECT ... FOR SHARE로 바꿔 실행합니다. ${
              op.kind === 'read' ? '읽은 행에' : '훑은 행과 그 사이 범위에'
            } 공유 잠금을 걸고 커밋된 최신 값을 읽습니다.`;
      } else if (!oneSnapshot) {
        how = readBefore
          ? '문장이 새로 시작되었으므로 사진도 새로 찍습니다.'
          : pg && level === 'RU'
            ? 'PostgreSQL은 READ UNCOMMITTED를 요청해도 READ COMMITTED로 움직입니다. 이 문장을 시작하면서 사진을 새로 찍습니다.'
            : 'READ COMMITTED는 문장을 시작할 때마다 사진을 새로 찍습니다.';
      } else if (snap!.takenAt === no) {
        how =
          level === 'SER'
            ? 'SERIALIZABLE도 REPEATABLE READ처럼 첫 문장에서 사진을 한 번 찍습니다. 여기에 더해 무엇을 읽었는지 적어 둡니다. 이 기록은 아무도 기다리게 하지 않습니다.'
            : `REPEATABLE READ는 트랜잭션의 ${pg ? '첫 문장' : '첫 읽기'}에서 사진을 한 번 찍고 끝날 때까지 그 사진만 봅니다.`;
      } else {
        how = `${snap!.takenAt}단계에서 찍어 둔 사진을 다시 봅니다.`;
      }

      const title =
        op.kind === 'read'
          ? `${me}가 ${op.row}번 계좌의 잔액을 읽습니다: ${fmt(value)}`
          : op.kind === 'count'
            ? `${me}가 잔액 ${op.min} 이상인 계좌를 셉니다: ${value}건`
            : `${me}가 두 계좌의 합계를 읽습니다: ${fmt(value)}`;

      push({
        outcome: 'ok',
        result: op.kind === 'count' ? `→ ${value}건` : `→ ${fmt(value)}`,
        sql: sqlOf(op, null, mode === 'locking'),
        read: { mode, snapshotAt: snap ? snap.takenAt : null, versions: picked.map((v) => v.id), value, dirty },
        title,
        body: [how, ...facts].join(' '),
      });
      return;
    }

    /* ---------- 쓰기 ---------- */
    if (op.kind === 'insert') {
      grant(me, op.row, 'X');
      const created: VersionRec = { id: versions.length, row: op.row, value: op.value, by: me, bornAt: no };
      versions.push(created);
      noteWrite(tx, created, null);
      push({
        outcome: 'ok',
        result: `잔액 = ${fmt(op.value)}`,
        wrote: created.id,
        title: `${me}가 ${op.row}번 계좌를 새로 넣습니다`,
        body:
          mode === 'dirty'
            ? `잔액 ${fmt(op.value)}인 행이 생깁니다. 아직 커밋 전이지만 READ UNCOMMITTED로 읽는 쪽에는 바로 보입니다.`
            : `잔액 ${fmt(op.value)}인 행이 생깁니다. 커밋하기 전까지는 다른 트랜잭션에게 보이지 않습니다.`,
      });
      return;
    }

    const target = latestCommitted(op.row, me)!;
    const value = op.kind === 'add' ? target.value + op.delta : tx.lastRead.get(op.row)! - op.minus;
    const why = line.why ? `${line.why({ read: tx.lastRead.get(op.row) ?? 0, total: tx.lastTotal, value })} ` : '';
    const changedBehind = target.by !== null && target.by !== me;

    // PostgreSQL REPEATABLE READ 이상: 사진을 찍은 뒤에 남이 고쳐 커밋한 행은 고칠 수 없다
    if (pg && oneSnapshot && changedBehind && !tx.snapshot!.sees.includes(target.by!)) {
      push({
        outcome: 'error',
        result: '오류 → 롤백',
        sql: sqlOf(op, value, false),
        error: 'ERROR:  could not serialize access due to concurrent update',
        title: `${me}의 UPDATE가 거절됩니다`,
        body: `${why}그런데 이 행은 ${me}가 사진을 찍은 뒤에 ${target.by}가 ${josaRo(target.value)} 바꿔 커밋했습니다. PostgreSQL의 ${LEVEL_TOPIC[level]} 이런 행을 고치지 못하게 합니다. ${me}는 롤백됩니다.`,
      });
      abort(tx, no);
      wake();
      return;
    }

    const opening = firstWrite();
    grant(me, op.row, 'X');
    const created: VersionRec = { id: versions.length, row: op.row, value, by: me, bornAt: no };
    versions.push(created);
    noteWrite(tx, created, target);

    let body = `${why}새 버전 ${josa(value, '이', '가')} 생기고 옛 버전 ${josa(target.value, '은', '는')} 지워지지 않고 남습니다.`;
    if (op.kind === 'writeBack' && changedBehind && tx.lastRead.get(op.row) !== target.value) {
      body = pg
        ? `${why}그 사이 ${target.by}가 ${josaRo(target.value)} 바꿔 커밋했지만 이 수준의 UPDATE는 최신 버전 위에 그대로 씁니다. ${target.by}가 뺀 금액은 새 값 ${fmt(value)}에 들어 있지 않습니다.`
        : `${why}그 사이 ${target.by}가 ${josaRo(target.value)} 바꿔 커밋했지만 InnoDB의 UPDATE는 언제나 최신 커밋 버전에 적용됩니다. 오류 없이 덮어쓰므로 ${target.by}가 뺀 금액은 새 값 ${fmt(value)}에 들어 있지 않습니다.`;
    } else if (opening) {
      body +=
        mode === 'dirty'
          ? ' 아직 커밋 전이지만 READ UNCOMMITTED로 읽는 쪽에는 바로 보입니다.'
          : mode === 'locking'
            ? ' 이 행에는 배타 잠금이 걸려서 FOR SHARE로 읽으려는 쪽은 기다려야 합니다.'
            : ' 커밋하기 전까지는 다른 트랜잭션의 사진에 들어가지 않습니다.';
    }

    push({
      outcome: 'ok',
      result: `잔액 = ${fmt(value)}`,
      sql: sqlOf(op, value, false),
      wrote: created.id,
      title:
        op.kind === 'add'
          ? `${me}가 ${op.row}번 계좌에서 ${josa(-op.delta, '을', '를')} 출금합니다`
          : `${me}가 잔액을 ${josaRo(value)} 바꿉니다`,
      body,
    });
  }

  /* ---- 대본을 차례로 실행 ---- */
  for (const line of scenario.script) {
    const tx = txs[line.tx];
    if (tx.status === 'committed' || tx.status === 'aborted') continue;
    // 잠금을 기다리는 동안 들어온 문장은 뒤로 밀린다
    if (tx.pending) tx.deferred.push(line);
    else exec(tx, line, null);
  }

  /* ---- 결과 정리 ---- */
  const endOf = (v: VersionRec, status: 'committed' | 'aborted') =>
    v.by !== null && txs[v.by].status === status ? txs[v.by].endedAt : null;
  const timeline: VersionInfo[] = versions.map((v) => {
    const newer = versions
      .filter((w) => w.row === v.row && w.id > v.id && w.by !== null && txs[w.by].status === 'committed')
      .map((w) => txs[w.by!].endedAt!);
    return {
      ...v,
      committedAt: v.by === null ? 0 : endOf(v, 'committed'),
      abortedAt: endOf(v, 'aborted'),
      supersededAt: newer.length > 0 ? Math.min(...newer) : null,
    };
  });

  const settledRows = [...new Set(versions.filter((v) => v.by === null || txs[v.by].status === 'committed').map((v) => v.row))];
  const final = settledRows.map((row) => ({
    row,
    value: last(versions.filter((v) => v.row === row && (v.by === null || txs[v.by].status === 'committed')))!.value,
  }));
  const ended: Record<TxName, 'committed' | 'aborted'> = {
    A: txs.A.status === 'committed' ? 'committed' : 'aborted',
    B: txs.B.status === 'committed' ? 'committed' : 'aborted',
  };

  const finished: Finished = { steps, final, ended, product };
  const judged = scenario.judge(finished);
  const cost: Verdict['cost'] = !judged.prevented
    ? 'none'
    : steps.some((s) => s.outcome === 'error')
      ? 'abort'
      : waited(finished)
        ? 'wait'
        : 'none';
  const verdict: Verdict = {
    ...judged,
    cost,
    mark: !judged.prevented ? '발생' : cost === 'abort' ? '막음 · 롤백' : cost === 'wait' ? '막음 · 대기' : '막음',
    title: !judged.prevented
      ? `막지 못했습니다 (${scenario.english})`
      : cost === 'abort'
        ? '막았습니다. 대신 한쪽이 롤백되었습니다'
        : cost === 'wait'
          ? '막았습니다. 대신 한쪽이 기다렸습니다'
          : '막았습니다',
  };

  return { scenario: scenarioId, level, product, steps, versions: timeline, final, ended, verdict };
}

/** 한 시나리오를 네 수준 모두로 돌린 결과 */
export function verdictsFor(scenario: ScenarioId, product: Product): Record<Level, Verdict> {
  return {
    RU: simulate(scenario, 'RU', product).verdict,
    RC: simulate(scenario, 'RC', product).verdict,
    RR: simulate(scenario, 'RR', product).verdict,
    SER: simulate(scenario, 'SER', product).verdict,
  };
}
