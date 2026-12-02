/**
 * 장난감 javac. 아래 메서드의 `int y = …;` 오른쪽 식 하나만 컴파일한다.
 *
 *   static int calc(int a, int b) {
 *       int y = <식>;
 *       return y;
 *   }
 *
 * 다루는 것: 정수·소수 리터럴, 이름, + - * / %, 단항 + -, 괄호.
 * 단계는 javac와 같은 순서로 나눈다: 어휘 분석 → 구문 분석 → 의미 분석 → 코드 생성.
 * 오류 문구와 바이트코드는 JDK 21 javac / javap 출력과 같게 맞췄다 (검산 스크립트로 대조).
 * 화면과 무관한 순수 함수만 둔다.
 */

export type Stage = 'lex' | 'parse' | 'check' | 'gen';
export const STAGES: Stage[] = ['lex', 'parse', 'check', 'gen'];
export const STAGE_NAME: Record<Stage, string> = {
  lex: '어휘 분석',
  parse: '구문 분석',
  check: '의미 분석',
  gen: '코드 생성',
};

/* ------------------------------------------------------------------ */
/* 어휘 분석                                                            */
/* ------------------------------------------------------------------ */

export type TokKind = 'name' | 'int' | 'double' | 'op' | 'paren';

export interface Token {
  kind: TokKind;
  text: string;
  start: number;
  end: number;
}

export interface Diagnostic {
  stage: Stage;
  /** javac 문구 그대로. outOfScope 이면 그림이 다루지 않는다는 안내 */
  message: string;
  /** 메시지 아래에 붙는 줄 (symbol:, location:) */
  detail?: string[];
  /** 식 안에서 ^ 를 찍을 글자 위치 */
  pos: number;
  /** javac 는 받아 주지만 이 장난감이 다루지 않는 입력 */
  outOfScope?: boolean;
}

const OPS = ['++', '--', '+', '-', '*', '/', '%'];
/** Java 에서는 뜻이 있지만 이 그림의 문법에는 없는 기호 */
const JAVA_PUNCT = new Set([...'=;,.[]{}<>!~?:&|^@\'"']);
const IDENT_START = /[\p{L}\p{Sc}_]/u;
const IDENT_PART = /[\p{L}\p{N}\p{Sc}_]/u;

export function lex(src: string): { tokens: Token[]; error: Diagnostic | null } {
  const tokens: Token[] = [];
  let i = 0;
  const outOfScope = (message: string): { tokens: Token[]; error: Diagnostic } => ({
    tokens,
    error: { stage: 'lex', message, pos: i, outOfScope: true },
  });

  while (i < src.length) {
    const ch = src[i]!;
    // Java 의 공백은 스페이스, 탭, 폼 피드, 줄 바꿈뿐이다. 웹에서 복사해 온 \u00a0 은 공백이 아니다
    if (/[ \t\f\r\n]/.test(ch)) {
      i++;
      continue;
    }
    if (src.startsWith('//', i) || src.startsWith('/*', i)) {
      return outOfScope('주석은 이 그림이 다루지 않습니다.');
    }

    // 숫자: 1, 25, 2.5, 2., .5
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(?:[0-9]+(\.[0-9]*)?|\.[0-9]+)/.exec(src.slice(i))!;
      const text = m[0];
      const next = src[i + text.length] ?? '';
      const after = src[i + text.length + 1] ?? '';
      const suffix =
        (text === '0' && /[xXbB]/.test(next)) ||
        (/[lLfFdD]/.test(next) && !IDENT_PART.test(after)) ||
        (/[eE]/.test(next) && /[0-9+-]/.test(after)) ||
        (next === '_' && /[0-9]/.test(after));
      if (suffix) return outOfScope('16진수, 접미사(L, f, d), 지수, 밑줄이 붙은 숫자는 이 그림이 다루지 않습니다.');
      const isDouble = text.includes('.');
      tokens.push({ kind: isDouble ? 'double' : 'int', text, start: i, end: i + text.length });
      i += text.length;
      continue;
    }

    if (IDENT_START.test(ch)) {
      let j = i + 1;
      while (j < src.length && IDENT_PART.test(src[j]!)) j++;
      tokens.push({ kind: 'name', text: src.slice(i, j), start: i, end: j });
      i = j;
      continue;
    }

    // 가장 긴 것부터 맞춰 본다: "--" 는 "-" 두 개가 아니라 토큰 하나다
    const op = OPS.find((o) => src.startsWith(o, i));
    if (op) {
      tokens.push({ kind: 'op', text: op, start: i, end: i + op.length });
      i += op.length;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ kind: 'paren', text: ch, start: i, end: i + 1 });
      i++;
      continue;
    }
    if (JAVA_PUNCT.has(ch)) {
      return outOfScope(`'${ch}'는 Java에 있는 기호지만 이 그림의 작은 문법에는 없습니다.`);
    }
    // javac 는 ASCII 밖의 글자를 × 처럼 적는다
    const shown = ch.charCodeAt(0) < 128 ? ch : `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
    return { tokens, error: { stage: 'lex', message: `illegal character: '${shown}'`, pos: i } };
  }
  return { tokens, error: null };
}

/* ------------------------------------------------------------------ */
/* 구문 분석                                                            */
/* ------------------------------------------------------------------ */

export type BinOp = '+' | '-' | '*' | '/' | '%';

export type Node =
  | { id: number; kind: 'name'; name: string; pos: number }
  | { id: number; kind: 'int'; value: number; text: string; pos: number }
  | { id: number; kind: 'double'; text: string; pos: number }
  | { id: number; kind: 'unary'; op: '+' | '-'; operand: Node; pos: number }
  | { id: number; kind: 'binary'; op: BinOp; left: Node; right: Node; pos: number };

const INT_MAX = 2147483647;

class ParseError extends Error {
  diag: Diagnostic;
  constructor(diag: Diagnostic) {
    super(diag.message);
    this.diag = diag;
  }
}

/**
 * 재귀 하강 파서. 우선순위가 낮은 것부터 위층 함수가 맡는다.
 *   식   := 항 (('+' | '-') 항)*
 *   항   := 단항 (('*' | '/' | '%') 단항)*
 *   단항 := ('+' | '-') 단항 | 기본
 *   기본 := 이름 | 숫자 | '(' 식 ')'
 */
export function parse(tokens: Token[], srcLength: number): { ast: Node | null; error: Diagnostic | null } {
  let k = 0;
  let nextId = 0;
  const peek = () => tokens[k];
  // 식이 끝난 자리는 원래 코드의 ';' 자리다
  const startOf = (t: Token | undefined) => (t ? t.start : srcLength);
  const prevEnd = () => (k > 0 ? tokens[k - 1]!.end : 0);
  const fail = (diag: Omit<Diagnostic, 'stage'>): never => {
    throw new ParseError({ stage: 'parse', ...diag });
  };
  const checkScope = (t: Token | undefined) => {
    if (t && (t.text === '++' || t.text === '--')) {
      fail({ message: `${t.text}는 이 그림이 다루지 않습니다. 다만 한 토큰으로 읽혔다는 점은 볼 수 있습니다.`, pos: t.start, outOfScope: true });
    }
  };

  function expr(): Node {
    let left = term();
    for (let t = peek(); t && (t.text === '+' || t.text === '-'); t = peek()) {
      k++;
      left = { id: nextId++, kind: 'binary', op: t.text, left, right: term(), pos: t.start };
    }
    return left;
  }

  function term(): Node {
    let left = unary();
    for (let t = peek(); t && (t.text === '*' || t.text === '/' || t.text === '%'); t = peek()) {
      k++;
      left = { id: nextId++, kind: 'binary', op: t.text as BinOp, left, right: unary(), pos: t.start };
    }
    return left;
  }

  function unary(): Node {
    const t = peek();
    checkScope(t);
    if (t && (t.text === '+' || t.text === '-')) {
      k++;
      // -2147483648 은 단항 마이너스 바로 뒤에서만 쓸 수 있다
      const n = peek();
      if (t.text === '-' && n?.kind === 'int' && Number(n.text) === INT_MAX + 1) {
        k++;
        return {
          id: nextId++,
          kind: 'unary',
          op: '-',
          operand: { id: nextId++, kind: 'int', value: -(INT_MAX + 1), text: n.text, pos: n.start },
          pos: t.start,
        };
      }
      return { id: nextId++, kind: 'unary', op: t.text, operand: unary(), pos: t.start };
    }
    return primary();
  }

  function primary(): Node {
    const t = peek();
    checkScope(t);
    if (!t || t.kind === 'op' || t.text === ')') {
      return fail({ message: 'illegal start of expression', pos: startOf(t) });
    }
    k++;
    if (t.kind === 'name') return { id: nextId++, kind: 'name', name: t.text, pos: t.start };
    if (t.kind === 'double') return { id: nextId++, kind: 'double', text: t.text, pos: t.start };
    if (t.kind === 'int') {
      const value = Number(t.text);
      if (value > INT_MAX) fail({ message: 'integer number too large', pos: t.start });
      return { id: nextId++, kind: 'int', value, text: t.text, pos: t.start };
    }
    // '(' 식 ')'
    const inner = expr();
    const close = peek();
    checkScope(close);
    if (close?.text !== ')') fail({ message: "')' expected", pos: prevEnd() });
    k++;
    return inner;
  }

  try {
    const ast = expr();
    const rest = peek();
    checkScope(rest);
    if (rest) fail({ message: "';' expected", pos: prevEnd() });
    return { ast, error: null };
  } catch (e) {
    if (e instanceof ParseError) return { ast: null, error: e.diag };
    throw e;
  }
}

/* ------------------------------------------------------------------ */
/* 의미 분석                                                            */
/* ------------------------------------------------------------------ */

export type ValueType = 'int' | 'double';

export interface NodeInfo {
  /** 이름을 찾지 못하면 null */
  type: ValueType | null;
  /** 컴파일할 때 값이 정해지는 int 식이면 그 값 */
  constant?: number;
  /** 상수로 접힌 식의 안쪽 노드 (코드가 만들어지지 않는다) */
  foldedAway?: boolean;
  /** 지역 변수 번호 */
  slot?: number;
  error?: boolean;
}

/** 매개변수 a, b 는 지역 변수 0, 1번. 선언 중인 y 는 2번 */
export const LOCALS = ['a', 'b', 'y'] as const;

const toInt = (v: number) => v | 0;

function foldInt(op: BinOp, l: number, r: number): number | undefined {
  switch (op) {
    case '+':
      return toInt(l + r);
    case '-':
      return toInt(l - r);
    case '*':
      return Math.imul(l, r);
    case '/':
      return r === 0 ? undefined : toInt(Math.trunc(l / r));
    case '%':
      return r === 0 ? undefined : toInt(l % r);
  }
}

export function check(ast: Node): { info: Record<number, NodeInfo>; errors: Diagnostic[]; warnings: Diagnostic[] } {
  const info: Record<number, NodeInfo> = {};
  const errors: Diagnostic[] = [];
  const warnings: Diagnostic[] = [];

  const markFolded = (n: Node) => {
    info[n.id] = { ...info[n.id]!, foldedAway: true };
    if (n.kind === 'unary') markFolded(n.operand);
    if (n.kind === 'binary') {
      markFolded(n.left);
      markFolded(n.right);
    }
  };

  function visit(n: Node): NodeInfo {
    let result: NodeInfo;
    switch (n.kind) {
      case 'int':
        result = { type: 'int', constant: n.value };
        break;
      case 'double':
        result = { type: 'double' };
        break;
      case 'name': {
        if (n.name === 'a' || n.name === 'b') {
          result = { type: 'int', slot: n.name === 'a' ? 0 : 1 };
        } else if (n.name === 'y') {
          errors.push({ stage: 'check', message: 'variable y might not have been initialized', pos: n.pos });
          result = { type: 'int', slot: 2, error: true };
        } else {
          errors.push({
            stage: 'check',
            message: 'cannot find symbol',
            detail: [`symbol:   variable ${n.name}`, 'location: class Calc'],
            pos: n.pos,
          });
          result = { type: null, error: true };
        }
        break;
      }
      case 'unary': {
        const o = visit(n.operand);
        result = { type: o.type };
        if (o.constant !== undefined) {
          result.constant = n.op === '-' ? toInt(-o.constant) : o.constant;
          markFolded(n.operand);
        }
        break;
      }
      case 'binary': {
        const l = visit(n.left);
        const r = visit(n.right);
        const type = l.type === null || r.type === null ? null : l.type === 'double' || r.type === 'double' ? 'double' : 'int';
        result = { type };
        if (type === 'int' && (n.op === '/' || n.op === '%') && r.constant === 0) {
          warnings.push({ stage: 'check', message: 'warning: [divzero] division by zero', pos: n.right.pos });
        }
        if (type === 'int' && l.constant !== undefined && r.constant !== undefined) {
          const v = foldInt(n.op, l.constant, r.constant);
          if (v !== undefined) {
            result.constant = v;
            markFolded(n.left);
            markFolded(n.right);
          }
        }
        break;
      }
    }
    info[n.id] = { ...result, ...(info[n.id]?.foldedAway ? { foldedAway: true } : {}) };
    return result;
  }

  const root = visit(ast);
  if (root.type === 'double') {
    errors.push({ stage: 'check', message: 'incompatible types: possible lossy conversion from double to int', pos: ast.pos });
    info[ast.id] = { ...info[ast.id]!, error: true };
  }
  return { info, errors, warnings };
}

/* ------------------------------------------------------------------ */
/* 코드 생성                                                            */
/* ------------------------------------------------------------------ */

export interface Instr {
  /** javap 가 왼쪽에 찍는 바이트 위치 */
  offset: number;
  op: string;
  arg?: string;
  /** 이 명령을 만든 트리 노드. 식 바깥의 명령이면 null */
  node: number | null;
}

const BIN_INSTR: Record<BinOp, string> = { '+': 'iadd', '-': 'isub', '*': 'imul', '/': 'idiv', '%': 'irem' };

function pushConst(v: number): { op: string; arg?: string; size: number } {
  if (v >= -1 && v <= 5) return { op: v === -1 ? 'iconst_m1' : `iconst_${v}`, size: 1 };
  if (v >= -128 && v <= 127) return { op: 'bipush', arg: String(v), size: 2 };
  if (v >= -32768 && v <= 32767) return { op: 'sipush', arg: String(v), size: 3 };
  // 실제로는 상수 풀의 번호가 붙는다 (javap: ldc #7 // int 100000)
  return { op: 'ldc', arg: String(v), size: 2 };
}

export function generate(ast: Node, info: Record<number, NodeInfo>): Instr[] {
  const code: Instr[] = [];
  let offset = 0;
  const emit = (op: string, size: number, node: number | null, arg?: string) => {
    code.push({ offset, op, arg, node });
    offset += size;
  };

  function gen(n: Node) {
    const c = info[n.id]?.constant;
    if (c !== undefined) {
      const p = pushConst(c);
      emit(p.op, p.size, n.id, p.arg);
      return;
    }
    switch (n.kind) {
      case 'name':
        emit(`iload_${info[n.id]!.slot}`, 1, n.id);
        return;
      case 'unary':
        gen(n.operand);
        if (n.op === '-') emit('ineg', 1, n.id);
        return;
      case 'binary':
        gen(n.left);
        gen(n.right);
        emit(BIN_INSTR[n.op], 1, n.id);
        return;
      default:
        throw new Error('상수가 아닌 리터럴은 없다');
    }
  }

  gen(ast);
  emit('istore_2', 1, null);
  emit('iload_2', 1, null);
  emit('ireturn', 1, null);
  return code;
}

/* ------------------------------------------------------------------ */
/* 한 번에                                                              */
/* ------------------------------------------------------------------ */

export interface CompileResult {
  tokens: Token[];
  ast: Node | null;
  info: Record<number, NodeInfo>;
  /** 멈춘 단계의 오류들. 비어 있으면 끝까지 통과 */
  errors: Diagnostic[];
  warnings: Diagnostic[];
  code: Instr[] | null;
  /** 오류로 멈춘 단계. 끝까지 갔으면 null */
  stoppedAt: Stage | null;
}

export function compile(src: string): CompileResult {
  const empty = { ast: null, info: {}, warnings: [], code: null };
  const lexed = lex(src);
  if (lexed.error) return { ...empty, tokens: lexed.tokens, errors: [lexed.error], stoppedAt: 'lex' };

  const parsed = parse(lexed.tokens, src.length);
  if (!parsed.ast) return { ...empty, tokens: lexed.tokens, errors: [parsed.error!], stoppedAt: 'parse' };

  const checked = check(parsed.ast);
  if (checked.errors.length) {
    return { ...empty, tokens: lexed.tokens, ast: parsed.ast, info: checked.info, warnings: checked.warnings, errors: checked.errors, stoppedAt: 'check' };
  }

  return {
    tokens: lexed.tokens,
    ast: parsed.ast,
    info: checked.info,
    errors: [],
    warnings: checked.warnings,
    code: generate(parsed.ast, checked.info),
    stoppedAt: null,
  };
}

/* ------------------------------------------------------------------ */
/* 실행: JVM 의 피연산자 스택을 흉내 낸다                                  */
/* ------------------------------------------------------------------ */

export interface Frame {
  /** 방금 실행한 명령의 번호. 실행 전이면 -1 */
  pc: number;
  stack: number[];
  locals: (number | null)[];
  /** 실행 중에 던져진 예외 */
  thrown?: string;
  returned?: number;
  /** 이 명령이 한 일 */
  note: string;
}

const LOCAL_LABEL = (i: number) => `지역 변수 ${i}번(${LOCALS[i]})`;

export function run(code: Instr[], a: number, b: number): Frame[] {
  const frames: Frame[] = [{ pc: -1, stack: [], locals: [a, b, null], note: `calc(${a}, ${b})가 불렸습니다. 매개변수 a와 b는 지역 변수 0번과 1번에 들어 있고 피연산자 스택은 비어 있습니다.` }];
  let stack: number[] = [];
  const locals: (number | null)[] = [a, b, null];

  for (let pc = 0; pc < code.length; pc++) {
    const ins = code[pc]!;
    let note: string;
    let thrown: string | undefined;
    let returned: number | undefined;
    const pop2 = () => {
      const r = stack.pop()!;
      const l = stack.pop()!;
      return [l, r] as const;
    };

    if (ins.op.startsWith('iconst') || ins.op === 'bipush' || ins.op === 'sipush' || ins.op === 'ldc') {
      const v = ins.op === 'iconst_m1' ? -1 : ins.op.startsWith('iconst_') ? Number(ins.op.slice(7)) : Number(ins.arg);
      stack.push(v);
      note =
        ins.op === 'ldc'
          ? `상수 ${v}는 명령 안에 넣기에 커서 클래스 파일의 상수 풀에 두고 꺼내 옵니다.`
          : `상수 ${v}를 스택에 올립니다.`;
    } else if (ins.op.startsWith('iload_')) {
      const slot = Number(ins.op.slice(6));
      stack.push(locals[slot]!);
      note = `${LOCAL_LABEL(slot)}의 값 ${locals[slot]}를 스택에 올립니다.`;
    } else if (ins.op === 'istore_2') {
      const v = stack.pop()!;
      locals[2] = v;
      note = `맨 위 값 ${v}를 꺼내 ${LOCAL_LABEL(2)}에 넣습니다. 식 하나가 끝났습니다.`;
    } else if (ins.op === 'ineg') {
      const v = stack.pop()!;
      stack.push(toInt(-v));
      note = `맨 위 값 ${v}를 꺼내 부호를 바꾼 ${toInt(-v)}를 올립니다.`;
    } else if (ins.op === 'ireturn') {
      returned = stack.pop()!;
      note = `맨 위 값 ${returned}를 돌려주고 메서드를 끝냅니다.`;
    } else {
      const [l, r] = pop2();
      const sym = { iadd: '+', isub: '-', imul: '*', idiv: '/', irem: '%' }[ins.op] as BinOp;
      if ((sym === '/' || sym === '%') && r === 0) {
        thrown = 'java.lang.ArithmeticException: / by zero';
        note = `두 값 ${l}과 ${r}를 꺼냈는데 나누는 수가 0입니다. 컴파일은 통과했지만 실행하는 이 순간 예외가 던져집니다.`;
      } else {
        const v = foldInt(sym, l, r)!;
        stack.push(v);
        note = `두 값 ${l}과 ${r}를 꺼내 ${l} ${sym} ${r} = ${v}를 올립니다.`;
      }
    }

    frames.push({ pc, stack: [...stack], locals: [...locals], thrown, returned, note });
    if (thrown) break;
  }
  return frames;
}
