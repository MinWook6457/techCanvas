/**
 * 두 트랜잭션이 행 잠금을 잡는 순서에 따라 교착 상태가 생기거나 생기지 않는 과정을
 * 작은 잠금 관리자로 실제로 돌려서 장면(frame)의 목록으로 만든다.
 *
 * 규칙
 *  - UPDATE 는 그 행의 배타 잠금을 잡는다. 남이 쥐고 있으면 풀릴 때까지 기다린다.
 *  - 잠금은 COMMIT 이나 ROLLBACK 때 한꺼번에 풀린다.
 *  - 기다리기 시작할 때 "누가 누구를 기다리는가"를 따라가서 자기 자신으로 돌아오면 교착 상태다.
 *    이때 교착을 완성한 쪽(나중에 기다리기 시작한 쪽)을 롤백한다. 실제 데이터베이스가 어느 쪽을
 *    고를지는 정해져 있지 않다. IsolationLevels 그림과 같은 선택을 했다.
 *  - 롤백된 트랜잭션은 상대가 끝난 뒤 처음부터 다시 실행한다.
 *  - 기다리던 UPDATE 는 잠금이 풀리면 최신 커밋 값에 적용된다(READ COMMITTED, 그리고 InnoDB 의 기본 수준과 같은 동작).
 */

export type TxId = 'A' | 'B';
export type RowId = 1 | 2;
export type ScenarioId = 'cross' | 'ordered';

export type Op = { kind: 'update'; row: RowId; delta: number } | { kind: 'commit' };

export interface Scenario {
  id: ScenarioId;
  label: string;
  /** 각 트랜잭션이 하려는 일 한 줄 설명 */
  intent: Record<TxId, string>;
  programs: Record<TxId, Op[]>;
  /** 누가 다음 문장을 실행할 차례인지 */
  schedule: TxId[];
}

const update = (row: RowId, delta: number): Op => ({ kind: 'update', row, delta });
const COMMIT: Op = { kind: 'commit' };

export const INITIAL_BALANCE = 1000;

export const SCENARIOS: Record<ScenarioId, Scenario> = {
  cross: {
    id: 'cross',
    label: '엇갈린 순서',
    intent: { A: '1번 → 2번으로 100 이체', B: '2번 → 1번으로 200 이체' },
    programs: {
      A: [update(1, -100), update(2, +100), COMMIT],
      B: [update(2, -200), update(1, +200), COMMIT],
    },
    // 마지막 B 넷은 롤백된 뒤의 재시도(다시 시작 + 문장 셋)
    schedule: ['A', 'B', 'A', 'B', 'A', 'B', 'B', 'B', 'B'],
  },
  ordered: {
    id: 'ordered',
    label: '같은 순서 (번호가 작은 행부터)',
    intent: { A: '1번 → 2번으로 100 이체', B: '2번 → 1번으로 200 이체' },
    programs: {
      A: [update(1, -100), update(2, +100), COMMIT],
      B: [update(1, +200), update(2, -200), COMMIT],
    },
    schedule: ['A', 'B', 'A', 'A', 'B', 'B'],
  },
};

export type OpState = 'pending' | 'done' | 'waiting' | 'undone';
export type TxStatus = 'idle' | 'running' | 'waiting' | 'committed' | 'rolledback';
export type FrameKind = 'start' | 'run' | 'wait' | 'deadlock' | 'resume' | 'commit' | 'retry';

export interface TxView {
  status: TxStatus;
  ops: OpState[];
  /** 이 장면에서 움직인 문장 */
  active: number | null;
  /** 몇 번째 시도인지 (1부터) */
  attempt: number;
}

export interface Frame {
  kind: FrameKind;
  chip: string;
  title: string;
  body: string;
  tx: Record<TxId, TxView>;
  /** 행마다 잠금을 쥔 쪽과 기다리는 쪽 */
  locks: Record<RowId, { holder: TxId | null; waiter: TxId | null }>;
  /** 커밋된 잔액 */
  balance: Record<RowId, number>;
  /** 기다림 그래프의 화살표: from 이 to 를 기다린다 */
  waits: { from: TxId; to: TxId }[];
  deadlock: boolean;
  /** 지금까지 실행을 시도한 문장 수 (재시도 포함) */
  statements: number;
}

const other = (t: TxId): TxId => (t === 'A' ? 'B' : 'A');
const signed = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);
const change = (n: number) => (n > 0 ? `${n} 늘립니다` : `${Math.abs(n)} 줄입니다`);

export function opLabel(op: Op): string {
  return op.kind === 'commit' ? 'COMMIT' : `UPDATE ${op.row}번 행 (${signed(op.delta)})`;
}

interface TxState {
  status: TxStatus;
  pc: number;
  ops: OpState[];
  /** 아직 커밋하지 않은 변경 */
  pending: Partial<Record<RowId, number>>;
  waitingFor: RowId | null;
  attempt: number;
}

export function buildFrames(scenario: Scenario): Frame[] {
  const txs: Record<TxId, TxState> = {
    A: { status: 'idle', pc: 0, ops: scenario.programs.A.map(() => 'pending'), pending: {}, waitingFor: null, attempt: 1 },
    B: { status: 'idle', pc: 0, ops: scenario.programs.B.map(() => 'pending'), pending: {}, waitingFor: null, attempt: 1 },
  };
  const holder: Record<RowId, TxId | null> = { 1: null, 2: null };
  const balance: Record<RowId, number> = { 1: INITIAL_BALANCE, 2: INITIAL_BALANCE };
  const frames: Frame[] = [];
  let statements = 0;

  const waits = () =>
    (['A', 'B'] as TxId[]).flatMap((t) => {
      const row = txs[t].waitingFor;
      const h = row ? holder[row] : null;
      return h && h !== t ? [{ from: t, to: h }] : [];
    });

  const snap = (
    kind: FrameKind,
    chip: string,
    title: string,
    body: string,
    active: Partial<Record<TxId, number>> = {},
    deadlock = false,
  ) => {
    const view = (t: TxId): TxView => ({
      status: txs[t].status,
      ops: [...txs[t].ops],
      active: active[t] ?? null,
      attempt: txs[t].attempt,
    });
    const lock = (row: RowId) => ({
      holder: holder[row],
      waiter: (['A', 'B'] as TxId[]).find((t) => txs[t].waitingFor === row) ?? null,
    });
    frames.push({
      kind,
      chip,
      title,
      body,
      tx: { A: view('A'), B: view('B') },
      locks: { 1: lock(1), 2: lock(2) },
      balance: { ...balance },
      waits: waits(),
      deadlock,
      statements,
    });
  };

  const release = (t: TxId) => {
    for (const row of [1, 2] as RowId[]) if (holder[row] === t) holder[row] = null;
  };

  /** 잠금을 잡고 변경을 적어 둔다 */
  const acquire = (t: TxId, row: RowId, delta: number) => {
    holder[row] = t;
    txs[t].pending[row] = (txs[t].pending[row] ?? 0) + delta;
    txs[t].ops[txs[t].pc] = 'done';
    txs[t].pc += 1;
    txs[t].status = 'running';
    txs[t].waitingFor = null;
  };

  /** t 가 잠금을 놓은 뒤, 기다리던 상대가 있으면 그 문장을 이어서 실행한다 */
  const wake = (released: TxId) => {
    const w = other(released);
    const row = txs[w].waitingFor;
    if (!row || holder[row]) return;
    const op = scenario.programs[w][txs[w].pc]!;
    if (op.kind !== 'update') return;
    const at = txs[w].pc;
    acquire(w, row, op.delta);
    snap(
      'resume',
      '대기 끝',
      `${w}가 기다리던 ${row}번 행의 잠금을 얻는다`,
      `${released}의 잠금이 풀렸으므로 ${w}의 UPDATE가 이어서 실행됩니다. ${w}는 그동안 아무 일도 못 하고 커넥션 하나를 쥔 채 서 있었습니다.`,
      { [w]: at },
    );
  };

  snap(
    'start',
    '시작',
    '두 트랜잭션이 동시에 이체를 시작한다',
    `계좌 두 개에 ${INITIAL_BALANCE}씩 들어 있습니다. A는 ${scenario.intent.A}, B는 ${scenario.intent.B}하려 합니다. 두 트랜잭션 모두 행 두 개를 고쳐야 끝납니다.`,
  );

  for (const t of scenario.schedule) {
    const me = txs[t];
    const you = other(t);

    // 롤백된 트랜잭션의 차례가 오면 처음부터 다시 시작한다
    if (me.status === 'rolledback') {
      me.status = 'idle';
      me.pc = 0;
      me.ops = me.ops.map(() => 'pending');
      me.pending = {};
      me.attempt += 1;
      snap(
        'retry',
        '재시도',
        `${t}를 처음부터 다시 실행한다`,
        `롤백된 ${t}는 실패한 문장 하나만 다시 보내서는 안 됩니다. 앞서 잡았던 잠금과 변경이 모두 사라졌으므로 트랜잭션 전체를 처음부터 다시 실행합니다. 이 재시도는 애플리케이션이 해야 합니다.`,
      );
      continue;
    }
    if (me.status === 'waiting' || me.status === 'committed') continue;

    const at = me.pc;
    const op = scenario.programs[t][at]!;
    statements += 1;
    me.status = 'running';

    if (op.kind === 'commit') {
      for (const row of [1, 2] as RowId[]) balance[row] += me.pending[row] ?? 0;
      me.pending = {};
      me.ops[at] = 'done';
      me.pc += 1;
      me.status = 'committed';
      release(t);
      snap(
        'commit',
        '커밋',
        `${t}가 커밋하고 잠금을 모두 놓는다`,
        `${t}의 변경이 확정되어 잔액은 1번 ${balance[1]}, 2번 ${balance[2]}입니다. 행 잠금은 문장이 끝날 때가 아닌 트랜잭션이 끝날 때 풀립니다.`,
        { [t]: at },
      );
      wake(t);
      continue;
    }

    const held = holder[op.row];
    if (held === null || held === t) {
      acquire(t, op.row, op.delta);
      snap(
        'run',
        '잠금 획득',
        `${t}가 ${op.row}번 행을 잠그고 고친다`,
        `${op.row}번 행은 아무도 잠그지 않았으므로 ${t}가 배타 잠금을 잡고 잔액을 ${change(op.delta)}. 아직 커밋 전이라 이 잠금은 계속 ${t}의 것입니다.`,
        { [t]: at },
      );
      continue;
    }

    // 남이 쥐고 있다: 기다린다
    me.status = 'waiting';
    me.waitingFor = op.row;
    me.ops[at] = 'waiting';
    const cycle = txs[you].waitingFor !== null && holder[txs[you].waitingFor!] === t;

    if (!cycle) {
      snap(
        'wait',
        '대기',
        `${t}가 ${op.row}번 행 앞에서 기다린다`,
        `${op.row}번 행은 ${you}가 잠그고 있습니다. ${t}의 UPDATE는 오류 없이 그 자리에서 멈춥니다. ${you}는 아무것도 기다리지 않고 있으므로 ${you}가 끝나면 풀리는 평범한 대기입니다.`,
        { [t]: at },
      );
      continue;
    }

    snap(
      'wait',
      '교착 상태',
      `${t}도 기다리기 시작한다. 이제 아무도 못 움직인다`,
      `${t}는 ${you}가 쥔 ${op.row}번 행을 기다리고, ${you}는 ${t}가 쥔 ${txs[you].waitingFor}번 행을 기다립니다. 잠금은 커밋해야 풀리는데 둘 다 커밋까지 갈 수 없습니다. 시간이 지나도 저절로 풀리지 않습니다.`,
      { [t]: at },
      true,
    );

    // 교착을 완성한 쪽을 롤백한다
    me.status = 'rolledback';
    me.waitingFor = null;
    me.pending = {};
    me.ops = me.ops.map((s) => (s === 'pending' ? 'pending' : 'undone'));
    release(t);
    snap(
      'deadlock',
      '감지와 롤백',
      `데이터베이스가 고리를 찾아 ${t}를 롤백한다`,
      `데이터베이스는 누가 누구를 기다리는지를 따라가다 처음으로 되돌아오는 고리를 찾습니다. 고리를 끊으려면 한쪽을 희생시켜야 합니다. 그림에서는 교착을 완성한 ${t}를 골랐습니다. ${t}는 오류를 받고, 잡았던 잠금과 변경은 모두 취소됩니다.`,
      { [t]: at },
    );
    wake(t);
  }

  return frames;
}
