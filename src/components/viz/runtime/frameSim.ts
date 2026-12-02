/**
 * 스레드 하나의 JVM 스택과 힙을 흉내 낸다.
 *
 * 세 함수(재귀 팩토리얼, 반복문 팩토리얼, 재귀로 연결 리스트 만들기)를 JDK 21 javac가 만든
 * 바이트코드 그대로 한 명령씩 실행하면서, 프레임이 쌓이고 빠지는 순간마다 스택과 힙을 찍어 둔다.
 * 바이트코드와 max_locals, max_stack 은 javap -c -v 출력과 검산 스크립트로 대조했다.
 *
 * 프레임 크기는 칸(8바이트) 단위다. 이 PC(OpenJDK 21.0.4, Windows x64)에서 -Xint 로 잰 인터프리터
 * 프레임 크기가 8 × (max_locals + max_stack) + 72바이트와 맞아떨어져서, 고정 부분을 9칸으로 둔다.
 * 스택 크기(64·104·144칸)는 눈으로 셀 수 있게 줄인 장난감 값이다.
 *
 * 단순화: 생성자(Node.<init>, Object.<init>)를 부를 때 잠깐 생기는 프레임은 그리지 않는다.
 * 넘침은 새 프레임이 들어갈 자리가 없을 때 그 호출에서 난다고 본다.
 * 화면과 무관한 순수 함수만 둔다.
 */

export type FnKey = 'fact' | 'loop' | 'build';
export type MethodId = 'main' | 'fact' | 'factLoop' | 'build';

/** 프레임마다 붙는 고정 부분 (칸) */
export const FIXED_CELLS = 9;
export const CELL_BYTES = 8;
export const N_MIN = 1;
export const N_MAX = 10;
export const CAPACITIES = [64, 104, 144] as const;

/* ------------------------------------------------------------------ */
/* 소스와 바이트코드                                                     */
/* ------------------------------------------------------------------ */

/** 그림에 보여 주는 소스. 검산 스크립트가 이 글자 그대로 컴파일해 javap 출력과 대조한다 */
export const SOURCE: Record<FnKey, string[]> = {
  fact: ['static int fact(int n) {', '    if (n <= 1) return 1;', '    return n * fact(n - 1);', '}'],
  loop: [
    'static int factLoop(int n) {',
    '    int result = 1;',
    '    for (int i = 2; i <= n; i++) result *= i;',
    '    return result;',
    '}',
  ],
  build: [
    'static Node build(int n) {',
    '    Node node = new Node(n);',
    '    if (n > 1) node.next = build(n - 1);',
    '    return node;',
    '}',
  ],
};

/** build 가 쓰는 클래스 */
export const NODE_SOURCE = ['class Node {', '    int value; Node next;', '    Node(int v) { value = v; }', '}'];

export const CALLEE: Record<FnKey, Exclude<MethodId, 'main'>> = { fact: 'fact', loop: 'factLoop', build: 'build' };

/** main 의 한 줄. 'int r = fact(5);' */
export function mainLine(fn: FnKey, n: number): string {
  return fn === 'build' ? `Node head = build(${n});` : `int r = ${CALLEE[fn]}(${n});`;
}

/** javap -c 출력을 상수 풀 번호 없이 줄인 모양 */
const CODE_TEXT: Record<Exclude<MethodId, 'main'>, string[]> = {
  fact: [
    '0: iload_0',
    '1: iconst_1',
    '2: if_icmpgt 7',
    '5: iconst_1',
    '6: ireturn',
    '7: iload_0',
    '8: iload_0',
    '9: iconst_1',
    '10: isub',
    '11: invokestatic fact',
    '14: imul',
    '15: ireturn',
  ],
  factLoop: [
    '0: iconst_1',
    '1: istore_1',
    '2: iconst_2',
    '3: istore_2',
    '4: iload_2',
    '5: iload_0',
    '6: if_icmpgt 19',
    '9: iload_1',
    '10: iload_2',
    '11: imul',
    '12: istore_1',
    '13: iinc 2, 1',
    '16: goto 4',
    '19: iload_1',
    '20: ireturn',
  ],
  build: [
    '0: new Node',
    '3: dup',
    '4: iload_0',
    '5: invokespecial Node.<init>',
    '8: astore_1',
    '9: iload_0',
    '10: iconst_1',
    '11: if_icmple 24',
    '14: aload_1',
    '15: iload_0',
    '16: iconst_1',
    '17: isub',
    '18: invokestatic build',
    '21: putfield Node.next',
    '24: aload_1',
    '25: areturn',
  ],
};

/** main 의 바이트코드. n 의 크기에 따라 상수를 올리는 명령과 그 뒤의 위치가 달라진다 */
export function mainCodeText(fn: FnKey, n: number): string[] {
  const push = n <= 5 ? { text: `iconst_${n}`, size: 1 } : { text: `bipush ${n}`, size: 2 };
  const at = push.size;
  return [`0: ${push.text}`, `${at}: invokestatic ${CALLEE[fn]}`, `${at + 3}: ${fn === 'build' ? 'astore_1' : 'istore_1'}`, `${at + 4}: return`];
}

export interface MethodDef {
  id: MethodId;
  maxLocals: number;
  maxStack: number;
  localNames: string[];
}

/** javap -v 의 stack=, locals= */
export const METHODS: Record<MethodId, MethodDef> = {
  main: { id: 'main', maxLocals: 2, maxStack: 1, localNames: ['args', 'r'] },
  fact: { id: 'fact', maxLocals: 1, maxStack: 3, localNames: ['n'] },
  factLoop: { id: 'factLoop', maxLocals: 3, maxStack: 2, localNames: ['n', 'result', 'i'] },
  build: { id: 'build', maxLocals: 2, maxStack: 3, localNames: ['n', 'node'] },
};

export const frameCells = (m: MethodId) => FIXED_CELLS + METHODS[m].maxLocals + METHODS[m].maxStack;

export const codeTextOf = (m: Exclude<MethodId, 'main'>) => CODE_TEXT[m];

interface Ins {
  pc: number;
  op: string;
  args: string[];
}

function parseCode(lines: string[]): Ins[] {
  return lines.map((line) => {
    const m = /^(\d+): (\S+)(?: (.*))?$/.exec(line)!;
    return { pc: Number(m[1]), op: m[2]!, args: m[3] ? m[3].split(/,\s*/) : [] };
  });
}

/* ------------------------------------------------------------------ */
/* 실행                                                                 */
/* ------------------------------------------------------------------ */

export type Val = { t: 'int'; v: number } | { t: 'ref'; id: number };

export interface HeapObj {
  id: number;
  kind: 'array' | 'node';
  /** 'String[]', 'N3' */
  label: string;
  value?: number;
  next?: number | null;
  /** 만들어질 때 그 프레임이 스택에서 차지하던 칸의 가운데 (스택 바닥에서부터). 힙에 그릴 높이로 쓴다 */
  row: number;
  /** build 프레임 몇 번째에서 만들어졌나 (1부터). 배열은 0 */
  depth: number;
}

export interface FrameSnap {
  method: MethodId;
  /** 'fact(5)' */
  label: string;
  cells: number;
  /** 아래에 깔린 프레임들의 칸 수 합 */
  bottom: number;
  localNames: string[];
  locals: (Val | null)[];
  stack: Val[];
}

export interface ObjSnap extends HeapObj {
  /** 스택 어디에서도 닿지 않는다 */
  garbage: boolean;
}

export type EventKind = 'start' | 'call' | 'init' | 'iter' | 'return' | 'store' | 'overflow' | 'unwind' | 'dead';

export interface Snapshot {
  kind: EventKind;
  frames: FrameSnap[];
  heap: ObjSnap[];
  used: number;
  /** 이 장면을 만든 명령. '11: invokestatic' */
  ins?: string;
  /** 넘침: 들어가지 못한 프레임 */
  ghost?: { label: string; cells: number; bottom: number };
  /** 예외가 지나가는 중 */
  unwinding: boolean;
  title: string;
  body: string;
}

export interface Trace {
  fn: FnKey;
  n: number;
  capacity: number;
  snaps: Snapshot[];
  overflow: boolean;
  /** 넘친 장면의 번호 */
  overflowStep: number | null;
  /** 가장 깊을 때 */
  maxFrames: number;
  maxUsed: number;
  /** 값이 바뀌었을 때 먼저 보여 줄 장면 */
  focus: number;
  /** 끝까지 갔을 때 main 이 받은 값 (build 는 null) */
  result: number | null;
}

interface RtFrame {
  m: MethodId;
  code: Ins[];
  index: number;
  locals: (Val | null)[];
  stack: Val[];
  arg: number | null;
  bottom: number;
}

const int = (v: number): Val => ({ t: 'int', v });
const ref = (id: number): Val => ({ t: 'ref', id });

function labelOf(f: RtFrame): string {
  return f.m === 'main' ? 'main' : `${f.m}(${f.arg})`;
}

/** 값을 글로 */
export function show(v: Val | null | undefined, heap: { id: number; label: string }[]): string {
  if (!v) return '–';
  if (v.t === 'int') return String(v.v);
  return heap.find((o) => o.id === v.id)?.label ?? '?';
}

/* ---- 조사: 숫자, 'fact(3)', 'N4', 'main' 뒤에 붙는 조사를 소리에 맞춘다 ---- */

type Pair = '을/를' | '은/는' | '이/가' | '와/과' | '로/으로';

/** 끝소리. 0 받침 없음, 1 받침, 2 ㄹ 받침 */
function coda(word: string): 0 | 1 | 2 {
  let w = word.trim();
  // 'fact(3)' 의 괄호는 읽지 않는다
  while (w.endsWith(')') && w.includes('(')) w = w.slice(0, w.lastIndexOf('('));
  if (w.endsWith('[]')) w = w.slice(0, -2);
  const ch = w.charAt(w.length - 1);
  if (/[0-9]/.test(ch)) {
    if (ch === '0') return 1; // 영, 십, 백, 천, 만
    return ({ 1: 2, 3: 1, 6: 1, 7: 2, 8: 2 } as Record<string, 0 | 1 | 2>)[ch] ?? 0;
  }
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const c = (code - 0xac00) % 28;
    return c === 0 ? 0 : c === 8 ? 2 : 1;
  }
  const lower = w.toLowerCase();
  if (lower.length === 1) return ({ l: 2, r: 2, m: 1, n: 1 } as Record<string, 0 | 1 | 2>)[lower] ?? 0;
  if (/(n|m|ng)$/.test(lower)) return 1;
  if (/l$/.test(lower)) return 2;
  return 0; // fact(팩트), build(빌드), node(노드), head(헤드)
}

export function josa(word: string, pair: Pair): string {
  const c = coda(word);
  switch (pair) {
    case '을/를':
      return word + (c ? '을' : '를');
    case '은/는':
      return word + (c ? '은' : '는');
    case '이/가':
      return word + (c ? '이' : '가');
    case '와/과':
      return word + (c ? '과' : '와');
    case '로/으로':
      return word + (c === 1 ? '으로' : '로');
  }
}

/* ---- 실행 ---- */

export function simulate(fn: FnKey, n: number, capacity: number): Trace {
  const callee = CALLEE[fn];
  const heap: HeapObj[] = [];
  const snaps: Snapshot[] = [];
  const mainNames = ['args', fn === 'build' ? 'head' : 'r'];

  heap.push({ id: 0, kind: 'array', label: 'String[]', row: frameCells('main') / 2, depth: 0 });
  const frames: RtFrame[] = [
    { m: 'main', code: parseCode(mainCodeText(fn, n)), index: 0, locals: [ref(0), null], stack: [], arg: null, bottom: 0 },
  ];

  const used = () => frames.reduce((s, f) => s + frameCells(f.m), 0);
  const top = () => frames[frames.length - 1]!;
  const lbl = (v: Val | null | undefined) => show(v, heap);
  let maxFrames = 1;
  let maxUsed = used();

  const reachable = (): Set<number> => {
    const seen = new Set<number>();
    const visit = (v: Val | null | undefined) => {
      if (!v || v.t !== 'ref' || seen.has(v.id)) return;
      seen.add(v.id);
      const o = heap.find((h) => h.id === v.id)!;
      if (o.next != null) visit(ref(o.next));
    };
    for (const f of frames) {
      f.locals.forEach(visit);
      f.stack.forEach(visit);
    }
    return seen;
  };

  const snap = (kind: EventKind, title: string, body: string, extra: Partial<Snapshot> = {}) => {
    const live = reachable();
    const u = used();
    maxFrames = Math.max(maxFrames, frames.length);
    maxUsed = Math.max(maxUsed, u);
    snaps.push({
      kind,
      frames: frames.map((f) => ({
        method: f.m,
        label: labelOf(f),
        cells: frameCells(f.m),
        bottom: f.bottom,
        localNames: f.m === 'main' ? mainNames : METHODS[f.m].localNames,
        locals: [...f.locals],
        stack: [...f.stack],
      })),
      heap: heap.map((o) => ({ ...o, garbage: !live.has(o.id) })),
      used: u,
      unwinding: false,
      title,
      body,
      ...extra,
    });
  };

  const usage = () => `지금 프레임 ${frames.length}개, 스택 ${capacity}칸 가운데 ${used()}칸을 씁니다.`;
  const cellsText = `${callee} 프레임은 ${frameCells(callee)}칸(고정 ${FIXED_CELLS}, 지역 변수 ${METHODS[callee].maxLocals}, 피연산자 스택 ${METHODS[callee].maxStack})입니다.`;

  snap(
    'start',
    'main이 실행 중',
    `스레드 main의 스택에는 main의 프레임 하나가 있습니다. 지역 변수 0번 args는 힙에 있는 String[] 배열을 가리킵니다. 이제 ${josa(`${callee}(${n})`, '을/를')} 부릅니다.`,
    { ins: '시작' },
  );

  let result: number | null = null;
  let overflowStep: number | null = null;
  let guard = 0;

  run: while (guard++ < 10000) {
    const f = top();
    const ins = f.code[f.index]!;
    const insText = `${ins.pc}: ${ins.op}`;
    f.index++;
    const jump = (pc: number) => {
      f.index = f.code.findIndex((c) => c.pc === pc);
    };
    const popInt = () => (f.stack.pop() as { t: 'int'; v: number }).v;

    switch (ins.op) {
      case 'iload_0':
      case 'iload_1':
      case 'iload_2':
      case 'aload_1':
        f.stack.push(f.locals[Number(ins.op.slice(-1))]!);
        break;
      case 'istore_1':
      case 'istore_2':
      case 'astore_1': {
        const slot = Number(ins.op.slice(-1));
        f.locals[slot] = f.stack.pop()!;
        if (f.m === 'factLoop' && slot === 2) {
          snap('init', 'result = 1, i = 2로 시작', `지역 변수 1번 result와 2번 i에 처음 값이 들어갔습니다. 반복문이 몇 번을 돌든 이 두 칸을 고쳐 쓰기만 합니다. ${usage()}`, {
            ins: insText,
          });
        }
        if (f.m === 'build' && slot === 1) {
          const caller = frames[frames.length - 2]!;
          const node = lbl(f.locals[1]);
          const wait =
            caller.m === 'main'
              ? `main이 ${josa(labelOf(f), '을/를')} 불렀습니다.`
              : `${josa(labelOf(caller), '은/는')} 자기 객체 ${josa(lbl(caller.locals[1]), '을/를')} 피연산자 스택에 올려 둔 채 멈춰 있습니다. 돌아올 값을 받아 next에 넣으려고 기다리는 중입니다.`;
          snap(
            'call',
            `${labelOf(f)}의 프레임이 쌓이고 힙에 ${josa(node, '이/가')} 생겼다`,
            `${wait} 새 프레임의 첫 명령 new가 힙에 ${josa(node, '을/를')} 만들고 그 참조를 지역 변수 1번 node에 넣었습니다. 객체는 힙에 있고 프레임은 가리키기만 합니다. ${usage()}`,
            { ins: insText },
          );
        }
        if (f.m === 'main') {
          const v = f.locals[1]!;
          if (fn === 'build') {
            const count = heap.filter((o) => o.kind === 'node').length;
            snap(
              'store',
              `head = ${lbl(v)}`,
              `astore_1이 피연산자 스택의 참조를 지역 변수 1번 head에 넣었습니다. build의 프레임은 모두 빠졌지만 head에서 next를 따라가면 객체 ${count}개에 모두 닿습니다. 가장 깊을 때 프레임은 ${maxFrames}개, 스택은 ${maxUsed}칸이었습니다.`,
              { ins: insText },
            );
          } else {
            result = (v as { t: 'int'; v: number }).v;
            const tail =
              fn === 'loop'
                ? `반복문은 n이 얼마든 프레임 ${maxFrames}개, ${maxUsed}칸에서 끝납니다.`
                : `fact의 프레임 ${n}개가 모두 빠지고 main만 남았습니다. 가장 깊을 때 프레임은 ${maxFrames}개, 스택은 ${maxUsed}칸이었습니다.`;
            snap('store', `r = ${result}`, `istore_1이 피연산자 스택의 값을 지역 변수 1번 r에 넣었습니다. ${tail}`, { ins: insText });
          }
        }
        break;
      }
      case 'iconst_1':
      case 'iconst_2':
      case 'iconst_3':
      case 'iconst_4':
      case 'iconst_5':
        f.stack.push(int(Number(ins.op.slice(-1))));
        break;
      case 'bipush':
        f.stack.push(int(Number(ins.args[0])));
        break;
      case 'if_icmpgt':
      case 'if_icmple': {
        const r = popInt();
        const l = popInt();
        if (ins.op === 'if_icmpgt' ? l > r : l <= r) jump(Number(ins.args[0]));
        break;
      }
      case 'isub': {
        const r = popInt();
        f.stack.push(int((popInt() - r) | 0));
        break;
      }
      case 'imul': {
        const r = popInt();
        f.stack.push(int(Math.imul(popInt(), r)));
        break;
      }
      case 'iinc': {
        const slot = Number(ins.args[0]);
        const i = (f.locals[slot] as { t: 'int'; v: number }).v;
        f.locals[slot] = int(i + Number(ins.args[1]));
        snap(
          'iter',
          `i = ${i}: result = ${lbl(f.locals[1])}`,
          `result에 i를 곱하고 i를 하나 올렸습니다. 같은 프레임의 칸을 고쳐 썼을 뿐이라 새 프레임은 생기지 않습니다. ${usage()}`,
          { ins: insText },
        );
        break;
      }
      case 'goto':
        jump(Number(ins.args[0]));
        break;
      case 'new': {
        const id = heap.length;
        heap.push({ id, kind: 'node', label: `N${f.arg}`, value: 0, next: null, row: f.bottom + frameCells(f.m) / 2, depth: frames.length - 1 });
        f.stack.push(ref(id));
        break;
      }
      case 'dup':
        f.stack.push(f.stack[f.stack.length - 1]!);
        break;
      case 'invokespecial': {
        // Node(int v) { value = v; } 의 프레임은 그리지 않는다
        const v = popInt();
        const o = f.stack.pop() as { t: 'ref'; id: number };
        heap.find((h) => h.id === o.id)!.value = v;
        break;
      }
      case 'putfield': {
        const v = f.stack.pop()!;
        const o = f.stack.pop() as { t: 'ref'; id: number };
        heap.find((h) => h.id === o.id)!.next = v.t === 'ref' ? v.id : null;
        break;
      }
      case 'invokestatic': {
        const m = ins.args[0] as Exclude<MethodId, 'main'>;
        const arg = popInt();
        const cells = frameCells(m);
        const bottom = used();
        if (bottom + cells > capacity) {
          const lab = `${m}(${arg})`;
          snap(
            'overflow',
            'StackOverflowError',
            `${lab}의 프레임 ${cells}칸이 들어갈 자리가 없습니다. 스택은 이미 ${capacity}칸 가운데 ${bottom}칸을 쓰고 있습니다. JVM은 새 프레임을 만들지 못하고 StackOverflowError를 던집니다.`,
            { ins: insText, ghost: { label: lab, cells, bottom }, unwinding: true },
          );
          overflowStep = snaps.length - 1;
          // 어느 프레임에도 catch 가 없다. 하나씩 값을 돌려주지 못한 채 빠진다
          while (frames.length > 1) {
            const gone = frames.pop()!;
            const live = reachable();
            const own = gone.m === 'build' ? gone.locals[1] : null;
            const orphan = own && own.t === 'ref' && !live.has(own.id) ? lbl(own) : null;
            const orphanText = orphan ? ` ${josa(orphan, '을/를')} 가리키던 것은 이 프레임의 지역 변수와 피연산자 스택뿐이었습니다. 이제 아무도 ${josa(orphan, '을/를')} 가리키지 않습니다.` : '';
            snap(
              'unwind',
              `${labelOf(gone)}의 프레임이 빠졌다`,
              `${labelOf(gone)}에는 이 예외를 잡는 catch가 없습니다. 값을 돌려주지 못한 채 프레임이 빠지고 예외는 아래 프레임으로 내려갑니다.${orphanText} 남은 프레임 ${frames.length}개.`,
              { ins: '예외 전파', unwinding: true },
            );
          }
          frames.pop();
          snap(
            'dead',
            '스레드가 끝났다',
            `main에도 catch가 없어서 main의 프레임까지 빠졌습니다. 스레드는 Exception in thread "main" java.lang.StackOverflowError를 남기고 끝납니다. 힙에 남은 객체 ${heap.length}개는 이제 아무도 가리키지 않습니다. 이런 객체를 치우는 일은 가비지 컬렉터가 맡습니다.`,
            { ins: '스레드 종료', unwinding: true },
          );
          break run;
        }
        const nf: RtFrame = { m, code: parseCode(CODE_TEXT[m]), index: 0, locals: Array<Val | null>(METHODS[m].maxLocals).fill(null), stack: [], arg, bottom };
        nf.locals[0] = int(arg);
        frames.push(nf);
        if (m === 'build') break; // new 와 astore_1 까지 가서 한 장면으로 찍는다
        const title = `${m}(${arg})의 프레임이 쌓였다`;
        if (m === 'factLoop') {
          snap('call', title, `main이 ${josa(`${m}(${arg})`, '을/를')} 불렀습니다. 넘긴 값은 새 프레임의 지역 변수 0번 n에 들어갑니다. 반복문은 이 프레임 하나 안에서 돕니다. ${cellsText} ${usage()}`, {
            ins: insText,
          });
        } else if (f.m === 'main') {
          snap('call', title, `main이 ${josa(`${m}(${arg})`, '을/를')} 불렀습니다. 넘긴 값은 새 프레임의 지역 변수 0번 n에 들어갑니다. ${cellsText} ${usage()}`, { ins: insText });
        } else {
          snap(
            'call',
            title,
            `${josa(labelOf(f), '은/는')} n * fact(n - 1)을 계산하다가 곱하기 전에 멈췄습니다. 곱할 n의 값은 피연산자 스택에 남겨 두었습니다. 넘긴 n - 1은 새 프레임의 지역 변수 0번 n이 됐습니다. ${usage()}`,
            { ins: insText },
          );
        }
        break;
      }
      case 'ireturn':
      case 'areturn': {
        const v = f.stack.pop()!;
        frames.pop();
        const caller = top();
        caller.stack.push(v);
        const who = labelOf(f);
        const to = labelOf(caller);
        let body: string;
        if (f.m === 'factLoop') {
          body = `프레임이 빠지면서 n, result, i도 함께 사라졌습니다. 돌려준 값만 main의 피연산자 스택에 올라갑니다.`;
        } else if (f.m === 'fact') {
          body =
            f.arg === 1
              ? `n이 1이라 더 부르지 않고 1을 돌려줍니다. 프레임이 빠지고 돌려준 값은 ${to}의 피연산자 스택에서 기다리던 값 위에 올라갑니다.`
              : `기다리던 n과 돌아온 값을 imul로 곱해 돌려주고 프레임이 빠졌습니다. 돌려준 값은 ${to}의 피연산자 스택에 올라갑니다.`;
        } else {
          const child = heap.find((o) => o.id === (v as { t: 'ref'; id: number }).id)!;
          const next = child.next != null ? heap.find((o) => o.id === child.next)!.label : null;
          body = !next
            ? `n이 1이라 더 부르지 않고 자기 객체를 돌려줍니다. 프레임은 빠졌지만 ${josa(child.label, '은/는')} 힙에 그대로 있습니다. 지금은 ${to}의 피연산자 스택이 이 객체를 쥐고 있습니다.`
            : `돌아온 ${josa(next, '을/를')} putfield로 ${child.label}.next에 넣고 자기 객체를 돌려준 뒤 프레임이 빠졌습니다. ${josa(next, '을/를')} 만든 프레임은 이미 없지만 ${child.label}.next가 가리키므로 ${josa(next, '은/는')} 살아 있습니다.`;
        }
        snap('return', `${josa(who, '이/가')} ${josa(lbl(v), '을/를')} 돌려줬다`, `${body} ${usage()}`, { ins: insText });
        break;
      }
      case 'return':
        // main 이 끝나는 장면은 그리지 않는다
        break run;
      default:
        throw new Error(`다루지 않는 명령: ${ins.op}`);
    }
  }

  let focus: number;
  if (overflowStep !== null) {
    focus = overflowStep;
  } else if (fn === 'loop') {
    const marks = snaps.map((s, i) => (s.kind === 'iter' || s.kind === 'init' ? i : -1)).filter((i) => i >= 0);
    focus = marks[marks.length - 1]!;
  } else {
    focus = snaps.findIndex((s) => s.frames.length === maxFrames);
  }
  return { fn, n, capacity, snaps, overflow: overflowStep !== null, overflowStep, maxFrames, maxUsed, focus, result };
}

/** 넘치지 않고 끝까지 가는 가장 큰 n (N_MAX 까지 본다) */
export function deepestOk(fn: FnKey, capacity: number): number {
  let ok = 0;
  for (let n = N_MIN; n <= N_MAX; n++) if (!simulate(fn, n, capacity).overflow) ok = n;
  return ok;
}
