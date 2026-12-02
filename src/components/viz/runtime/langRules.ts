/**
 * "같은 코드, 언어마다 다른 결과" 그림의 내용.
 * 같은 모양의 코드를 Java, Python, JavaScript로 적고 각 언어의 규칙대로 결과를 계산한다.
 * 결과는 Java 21.0.4, Python 3.13.1, Node 22.7.0 에서 실제로 돌린 출력과 같게 맞췄다 (검산 스크립트로 대조).
 * 화면과 무관한 순수 함수만 둔다.
 */

export type Lang = 'java' | 'python' | 'js';
export const LANGS: Lang[] = ['java', 'python', 'js'];
export const LANG_NAME: Record<Lang, string> = { java: 'Java', python: 'Python', js: 'JavaScript' };

export type TopicId = 'divide' | 'overflow' | 'string' | 'closure';
export const TOPICS: { id: TopicId; label: string }[] = [
  { id: 'divide', label: '음수 나눗셈' },
  { id: 'overflow', label: '정수가 넘칠 때' },
  { id: 'string', label: '문자열 비교' },
  { id: 'closure', label: '반복문 속 함수' },
];

export interface Run {
  /** 그림에 보이는 코드. Java 는 main 메서드 안쪽만 */
  code: string[];
  /** 표준 출력 줄들 */
  output: string[];
  /** 컴파일 오류 (javac 문구 그대로) */
  error?: { message: string; line: number };
  /** 눈여겨볼 코드 줄 번호 (0부터) */
  focus: number[];
  title: string;
  body: string;
}

/* ---- 숫자를 각 언어가 찍는 모양으로 ---- */

/** Python print(float) */
export function pyFloat(x: number): string {
  if (Object.is(x, -0)) return '-0.0';
  if (Number.isInteger(x)) return x.toFixed(1);
  return String(x);
}

/** Node console.log(number) */
export function jsLog(x: number): string {
  return Object.is(x, -0) ? '-0' : String(x);
}

/* ------------------------------------------------------------------ */
/* 1. 음수 나눗셈                                                       */
/* ------------------------------------------------------------------ */

export interface DivideView extends Run {
  /** 수학에서의 몫 */
  exact: number;
  /** % 가 기준으로 삼는 정수 몫 */
  q: number;
  r: number;
  rule: 'trunc' | 'floor';
  /** / 가 소수점 아래까지 그대로 냈는가 */
  slashIsExact: boolean;
}

export function divide(lang: Lang, a: number, b: number): DivideView {
  const exact = a / b;
  const trunc = Math.trunc(exact) + 0;
  const floor = Math.floor(exact) + 0;

  if (lang === 'java') {
    const r = a - b * trunc + 0;
    return {
      code: [`int a = ${a};`, `int b = ${b};`, 'System.out.println(a / b);', 'System.out.println(a % b);'],
      output: [String(trunc), String(r)],
      focus: [2, 3],
      exact,
      q: trunc,
      r,
      rule: 'trunc',
      slashIsExact: false,
      title: '정수끼리 나누면 0 쪽으로 자른다',
      body: `int끼리 나누면 몫도 int입니다. 수학의 몫 ${fmt(exact)}에서 소수점 아래를 0 쪽으로 버려 ${trunc}가 됩니다. 나머지는 a = b × 몫 + 나머지가 맞도록 ${r}입니다. 그래서 나머지의 부호는 나뉘는 수 a를 따릅니다.`,
    };
  }

  if (lang === 'python') {
    const r = a - b * floor + 0;
    return {
      code: [`a = ${a}`, `b = ${b}`, 'print(a / b)', 'print(a % b)'],
      output: [pyFloat(exact), String(r)],
      focus: [2, 3],
      exact,
      q: floor,
      r,
      rule: 'floor',
      slashIsExact: true,
      title: '/는 실수로 나누고 %는 내린 몫을 따른다',
      body: `Python 3의 /는 정수끼리라도 실수로 나눠 ${pyFloat(exact)}를 냅니다. %는 몫을 아래로 내린 ${floor}를 기준으로 계산해 ${r}이 됩니다. 그래서 나머지의 부호는 나누는 수 b를 따릅니다. 정수 몫이 필요하면 //를 씁니다.`,
    };
  }

  const r = a % b;
  return {
    code: [`const a = ${a};`, `const b = ${b};`, 'console.log(a / b);', 'console.log(a % b);'],
    output: [jsLog(exact), jsLog(r)],
    focus: [2, 3],
    exact,
    q: trunc,
    r,
    rule: 'trunc',
    slashIsExact: true,
    title: '/는 실수로 나누고 %는 0 쪽으로 자른 몫을 따른다',
    body:
      `JavaScript의 숫자는 모두 64비트 실수라서 /는 ${jsLog(exact)}를 냅니다. %는 Java처럼 몫을 0 쪽으로 자른 ${trunc}를 기준으로 계산해 ${jsLog(r)}입니다.` +
      (Object.is(r, -0) ? ' 나뉘는 수가 음수인데 나머지가 0이면 부호가 붙은 -0이 나옵니다.' : ''),
  };
}

function fmt(x: number): string {
  return Number.isInteger(x) ? String(x) : String(Math.round(x * 1000) / 1000);
}

/* ------------------------------------------------------------------ */
/* 2. 정수가 넘칠 때                                                    */
/* ------------------------------------------------------------------ */

export type OverflowId = 'max' | 'square' | 'big';

interface OverflowCase {
  label: string;
  x: bigint;
  /** x + 1 이거나 x * x */
  op: '+1' | 'square';
  /** Java 에서 쓰는 타입 (int 에 담을 수 없는 리터럴이면 long) */
  javaType: 'int' | 'long';
}

export const OVERFLOW_CASES: Record<OverflowId, OverflowCase> = {
  max: { label: '2147483647 + 1', x: 2147483647n, op: '+1', javaType: 'int' },
  square: { label: '100000 × 100000', x: 100000n, op: 'square', javaType: 'int' },
  big: { label: '2의 53제곱 + 1', x: 9007199254740992n, op: '+1', javaType: 'long' },
};
export const OVERFLOW_IDS = Object.keys(OVERFLOW_CASES) as OverflowId[];

export type Bits =
  /** 2의 보수 정수. exact 는 수학에서의 값의 2진수, kept 는 남은 width 비트 */
  | { kind: 'twos'; width: 32 | 64; exact: string; kept: string }
  /** IEEE 754 배정밀도: 부호 1 + 지수 11 + 가수 52 */
  | { kind: 'double'; bits: string; exactFits: boolean }
  /** CPython 정수: 30비트 칸들, 높은 칸부터 */
  | { kind: 'digits'; digits: string[] };

export interface OverflowView extends Run {
  exact: bigint;
  bits: Bits;
}

export const PY_DIGIT_BITS = 30;

function doubleBits(x: number): string {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  let s = '';
  for (let i = 0; i < 8; i++) s += view.getUint8(i).toString(2).padStart(8, '0');
  return s;
}

export function overflow(lang: Lang, id: OverflowId): OverflowView {
  const c = OVERFLOW_CASES[id];
  const exact = c.op === '+1' ? c.x + 1n : c.x * c.x;
  const expr = c.op === '+1' ? 'x + 1' : 'x * x';
  const exactBin = exact.toString(2);

  if (lang === 'java') {
    const width = c.javaType === 'int' ? 32 : 64;
    const result = BigInt.asIntN(width, exact);
    const kept = BigInt.asUintN(width, exact).toString(2).padStart(width, '0');
    const dropped = Math.max(0, exactBin.length - width);
    const lit = `${c.x}${c.javaType === 'long' ? 'L' : ''}`;
    let body: string;
    if (width === 64) {
      body = `${c.x}는 int에 담을 수 없어서 리터럴부터 long으로 적었습니다. long은 64비트 정수라 ${exact}가 정확히 나옵니다. long도 최댓값을 넘으면 int와 같은 방식으로 넘칩니다.`;
    } else {
      body =
        `${expr}의 정확한 값 ${exact}를 2진수로 쓰면 ${exactBin.length}비트입니다. int에는 아래쪽 32비트만 남는데 ` +
        (dropped > 0 ? `위의 ${dropped}비트가 버려지고 남은 32비트를 읽으면 ${result}입니다.` : `맨 앞의 부호 비트가 1이 되어 음수 ${result}로 읽힙니다.`) +
        ' Java는 넘쳤다는 사실을 따로 알리지 않습니다.';
    }
    return {
      code: [`${c.javaType} x = ${lit};`, `System.out.println(${expr});`],
      output: [String(result)],
      focus: [1],
      exact,
      bits: { kind: 'twos', width, exact: exactBin, kept },
      title: width === 64 ? 'long은 64비트라 넉넉하다' : '32비트를 넘친 자리는 버려진다',
      body,
    };
  }

  if (lang === 'python') {
    const digits: string[] = [];
    for (let rest = exact; rest > 0n; rest >>= BigInt(PY_DIGIT_BITS)) {
      digits.unshift((rest & ((1n << BigInt(PY_DIGIT_BITS)) - 1n)).toString(2).padStart(PY_DIGIT_BITS, '0'));
    }
    return {
      code: [`x = ${c.x}`, `print(${expr})`],
      output: [String(exact)],
      focus: [1],
      exact,
      bits: { kind: 'digits', digits },
      title: '정수는 필요한 만큼 칸을 늘린다',
      body: `Python의 int에는 크기 제한이 없습니다. CPython은 정수를 30비트짜리 칸 여러 개로 저장하고 값이 커지면 칸을 늘립니다. ${exact}는 ${exactBin.length}비트라서 칸 ${digits.length}개를 씁니다.`,
    };
  }

  const xn = Number(c.x);
  const result = c.op === '+1' ? xn + 1 : xn * xn;
  const exactFits = BigInt(result) === exact;
  return {
    code: [`const x = ${c.x};`, `console.log(${expr});`],
    output: [jsLog(result)],
    focus: [1],
    exact,
    bits: { kind: 'double', bits: doubleBits(result), exactFits },
    title: exactFits ? '53비트 안이라 정확하다' : '53비트를 넘어 가까운 값으로 반올림된다',
    body:
      'JavaScript의 숫자는 64비트 실수입니다. 가수 52비트에 숨은 1비트를 더한 53비트까지는 정수를 정확히 담고 그 끝이 Number.MAX_SAFE_INTEGER(9007199254740991)입니다. ' +
      (exactFits
        ? `${exact}는 이 안에 들어가 그대로 나옵니다.`
        : `${exact}는 이 범위를 넘어서 담을 수 있는 가장 가까운 값 ${jsLog(result)}로 바뀝니다. 오류는 나지 않습니다.`),
  };
}

/* ------------------------------------------------------------------ */
/* 3. 문자열 비교                                                       */
/* ------------------------------------------------------------------ */

export type StringId = 'runtime' | 'constant';
export const STRING_LABEL: Record<StringId, string> = { runtime: '실행 중에 이어 붙이기', constant: '상수끼리 이어 붙이기' };

export interface StringView extends Run {
  /** reference: 변수에 참조가 들고 객체는 따로. value: 변수에 값 자체 */
  model: 'reference' | 'value';
  /** s 와 t 가 같은 객체를 가리키는가 */
  same: boolean;
}

export function strings(lang: Lang, id: StringId): StringView {
  const rt = id === 'runtime';
  if (lang === 'java') {
    return {
      code: [
        ...(rt ? ['String a = "hel";', 'String s = a + "lo";'] : ['String s = "hel" + "lo";']),
        'String t = "hello";',
        'System.out.println(s == t);',
        'System.out.println(s.equals(t));',
      ],
      output: rt ? ['false', 'true'] : ['true', 'true'],
      focus: rt ? [3] : [2],
      model: 'reference',
      same: !rt,
      title: rt ? '==는 같은 객체인지를 본다' : '상수끼리 이으면 같은 객체가 된다',
      body: rt
        ? 'Java의 ==는 두 변수가 같은 객체를 가리키는지 봅니다. a + "lo"는 실행 중에 새 String 객체를 만들고 t는 문자열 리터럴 "hello"의 객체를 가리켜서 false입니다. 내용을 비교하는 것은 equals입니다.'
        : '"hel" + "lo"는 컴파일할 때 "hello"로 접히는 상수 식입니다. Java는 같은 내용의 문자열 리터럴과 상수 식을 String 객체 하나로 함께 씁니다. 그래서 이번에는 ==도 true입니다.',
    };
  }
  if (lang === 'python') {
    return {
      code: [...(rt ? ['a = "hel"', 's = a + "lo"'] : ['s = "hel" + "lo"']), 't = "hello"', 'print(s == t)', 'print(s is t)'],
      output: rt ? ['True', 'False'] : ['True', 'True'],
      focus: rt ? [3, 4] : [2, 3],
      model: 'reference',
      same: !rt,
      title: rt ? '==는 내용을, is는 객체를 본다' : '상수끼리 이으면 is도 True',
      body: rt
        ? 'Python의 ==는 내용을 비교해 True입니다. Java의 ==에 해당하는 것은 is입니다. 실행 중에 이어 붙인 문자열은 새 객체라서 is는 False입니다.'
        : 'CPython은 "hel" + "lo"를 미리 "hello"로 계산해 두고 같은 상수를 객체 하나로 씁니다. 그래서 is도 True입니다. 다만 같은 값에 같은 객체를 쓸지는 구현이 정하는 일이라 버전에 따라 달라질 수 있습니다.',
    };
  }
  return {
    code: [
      ...(rt ? ['const a = "hel";', 'const s = a + "lo";'] : ['const s = "hel" + "lo";']),
      'const t = "hello";',
      'console.log(s === t);',
      'console.log(Object.is(s, t));',
    ],
    output: ['true', 'true'],
    focus: rt ? [3, 4] : [2, 3],
    model: 'value',
    same: true,
    title: '문자열은 값으로 비교된다',
    body: 'JavaScript의 문자열은 원시 값입니다. ===는 두 문자열의 글자가 같은 순서로 같은지 보므로 어떻게 만들었든 true입니다. Object.is도 같은 답을 냅니다.',
  };
}

/* ------------------------------------------------------------------ */
/* 4. 반복문 속 함수                                                     */
/* ------------------------------------------------------------------ */

export type ClosureId = 'before' | 'after';
export const CLOSURE_LABEL: Record<ClosureId, string> = { before: '고치기 전', after: '고친 뒤' };

export interface ClosureView extends Run {
  /** 함수들이 붙잡은 칸 */
  cells: { name: string; value: string }[];
  /** 함수 세 개가 각각 가리키는 칸의 번호 */
  links: [number, number, number];
}

export const LAMBDA_ERROR = 'local variables referenced from a lambda expression must be final or effectively final';

export function closures(lang: Lang, id: ClosureId): ClosureView {
  const fixed = id === 'after';
  const own: ClosureView['links'] = [0, 1, 2];
  const shared: ClosureView['links'] = [0, 0, 0];

  if (lang === 'java') {
    const code = [
      'List<Supplier<Integer>> fs = new ArrayList<>();',
      'for (int i = 0; i < 3; i++) {',
      ...(fixed ? ['    int j = i;', '    fs.add(() -> j);'] : ['    fs.add(() -> i);']),
      '}',
      'for (Supplier<Integer> f : fs) System.out.println(f.get());',
    ];
    return fixed
      ? {
          code,
          output: ['0', '1', '2'],
          focus: [2, 3],
          cells: [0, 1, 2].map((v) => ({ name: 'j', value: String(v) })),
          links: own,
          title: '반복마다 새로 선언한 변수는 넣을 수 있다',
          body: 'j는 반복마다 새로 선언되고 다시 바뀌지 않으니 사실상 final입니다. 람다마다 그때의 j인 0, 1, 2를 갖고 갑니다.',
        }
      : {
          code,
          output: [],
          error: { message: LAMBDA_ERROR, line: 2 },
          focus: [2],
          cells: [{ name: 'i', value: '0→1→2→3' }],
          links: shared,
          title: '값이 바뀌는 변수는 람다에 넣지 못한다',
          body: 'Java는 람다 안에서 쓰는 바깥 지역 변수가 final이거나 사실상 final이어야 한다고 정해 둡니다. i는 i++로 계속 바뀌니 javac가 컴파일을 거부하고 실행해 볼 기회도 없습니다.',
        };
  }

  if (lang === 'python') {
    return {
      code: ['fs = []', 'for i in range(3):', fixed ? '    fs.append(lambda i=i: i)' : '    fs.append(lambda: i)', 'for f in fs:', '    print(f())'],
      output: fixed ? ['0', '1', '2'] : ['2', '2', '2'],
      focus: [2],
      cells: fixed ? [0, 1, 2].map((v) => ({ name: 'i (기본값)', value: String(v) })) : [{ name: 'i', value: '2' }],
      links: fixed ? own : shared,
      title: fixed ? '기본값은 만드는 순간에 정해진다' : '람다는 부를 때 i를 찾는다',
      body: fixed
        ? 'i=i처럼 기본값을 주면 람다를 만드는 순간의 i가 람다마다 따로 저장됩니다. 그래서 0, 1, 2가 나옵니다.'
        : '람다 안의 i는 만들 때가 아니라 부를 때 값을 찾습니다. 세 람다가 모두 같은 변수 i를 보는데 반복이 끝났을 때 i는 2라서 2가 세 번 나옵니다.',
    };
  }

  return {
    code: ['const fs = [];', `for (${fixed ? 'let' : 'var'} i = 0; i < 3; i++) {`, '  fs.push(() => i);', '}', 'for (const f of fs) console.log(f());'],
    output: fixed ? ['0', '1', '2'] : ['3', '3', '3'],
    focus: [1],
    cells: fixed ? [0, 1, 2].map((v) => ({ name: 'i', value: String(v) })) : [{ name: 'i', value: '3' }],
    links: fixed ? own : shared,
    title: fixed ? 'let은 반복마다 새 i를 만든다' : 'var로 만든 i는 하나뿐이다',
    body: fixed
      ? 'let으로 바꾸면 반복마다 새 i가 생기고 함수마다 자기 i를 붙잡습니다. 그래서 0, 1, 2가 나옵니다.'
      : 'var로 만든 i는 반복 전체에 하나뿐이라 세 함수가 같은 i를 봅니다. 반복이 끝날 때 i는 3입니다. i < 3을 검사하려고 i가 한 번 더 늘기 때문이고 Python이 2를 내는 것과 다른 점입니다.',
  };
}
