/**
 * 과적합 그림의 계산. 실제 곡선에 시드 있는 잡음을 섞은 점들에 다항식을 맞추고
 * 차수마다 학습 오차, 검증 오차, 테스트 오차를 잰다. 화면과 무관한 순수 함수만 둔다.
 *
 * 높은 차수에서도 수치가 흔들리지 않도록 x 를 -1부터 1 사이에 두고
 * 정규화한 르장드르 다항식을 기저로 쓰며, 최소 제곱 문제는 하우스홀더 QR 분해로 푼다.
 * 규제(릿지)는 흔히 쓰는 정의대로 1, x, x², … 거듭제곱 계수의 제곱합에 건다.
 */

export const SEED = 20277462;
export const MAX_DEGREE = 15;
/** 학습 데이터 수로 고를 수 있는 값 */
export const N_OPTIONS = [12, 25, 50, 100] as const;
export const DEFAULT_N = 25;
export const MAX_N = 100;
/** 검증 데이터 수 (학습 데이터 수와 상관없이 고정) */
export const N_VAL = 30;
/** 테스트 데이터 수. 화면에 점으로 그리지 않고 숫자로만 쓴다. */
export const N_TEST = 1000;
/** 잡음의 표준편차 */
export const NOISE = 0.3;
/** 잡음만으로 생기는 오차의 바닥. 아무리 잘 맞춰도 새 데이터에서 평균 제곱 오차가 대략 이만큼은 남는다. */
export const NOISE_FLOOR = NOISE * NOISE;
/** 규제 세기 λ 로 고를 수 있는 값. 0은 규제 없음. */
export const LAMBDAS = [0, 1e-6, 1e-5, 1e-4, 1e-3, 1e-2, 1e-1] as const;
/**
 * 학습 점보다 계수가 많을 때(차수 + 1 이 학습 데이터 수보다 클 때)도 풀리도록
 * 르장드르 계수에 항상 더하는 아주 작은 규제. 학습 점이 충분하면 결과에 영향이 없다.
 */
const LEGENDRE_FLOOR = 1e-20;

export interface Point {
  x: number;
  y: number;
}

export interface DataSet {
  /** 학습 점 MAX_N 개. 앞에서부터 n 개를 쓴다. */
  train: Point[];
  val: Point[];
  test: Point[];
}

/** 점을 만든 실제 곡선 */
export function truth(x: number): number {
  return Math.sin(3.2 * x) + 0.4 * x;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 표준 정규 분포 (박스-뮬러) */
function gauss(rnd: () => number): number {
  const u = Math.max(rnd(), 1e-12);
  const v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function sample(seed: number, n: number): Point[] {
  const rnd = mulberry32(seed);
  return Array.from({ length: n }, () => {
    const x = rnd() * 2 - 1;
    return { x, y: truth(x) + NOISE * gauss(rnd) };
  });
}

/** 학습·검증·테스트 점을 서로 다른 난수 흐름에서 뽑는다. 시드가 같으면 언제 만들어도 같다. */
export function makeData(seed: number = SEED): DataSet {
  return {
    train: sample(seed, MAX_N),
    val: sample(seed + 7919, N_VAL),
    test: sample(seed + 104729, N_TEST),
  };
}

/** 정규화한 르장드르 기저 값 φ0(x)…φd(x). -1부터 1까지 고르게 놓인 x 에서 각 기저의 제곱 평균이 1이다. */
export function basis(x: number, degree: number): number[] {
  const p: number[] = [1, x];
  for (let k = 1; k < degree; k++) p.push(((2 * k + 1) * x * p[k]! - k * p[k - 1]!) / (k + 1));
  return p.slice(0, degree + 1).map((v, k) => v * Math.sqrt(2 * k + 1));
}

/** T[k][j] = φk 를 거듭제곱으로 풀었을 때 x^j 의 계수 */
function legendreToPower(degree: number): number[][] {
  const P: number[][] = [[1], [0, 1]];
  for (let k = 1; k < degree; k++) {
    const next = new Array<number>(k + 2).fill(0);
    P[k]!.forEach((c, j) => (next[j + 1] = next[j + 1]! + ((2 * k + 1) * c) / (k + 1)));
    P[k - 1]!.forEach((c, j) => (next[j] = next[j]! - (k * c) / (k + 1)));
    P.push(next);
  }
  return P.slice(0, degree + 1).map((row, k) => {
    const full = new Array<number>(degree + 1).fill(0);
    row.forEach((c, j) => (full[j] = c * Math.sqrt(2 * k + 1)));
    return full;
  });
}

/** 르장드르 계수 w 를 1, x, x², … 의 계수로 바꾼다 */
export function toPower(w: number[]): number[] {
  const T = legendreToPower(w.length - 1);
  return w.map((_, j) => w.reduce((s, wk, k) => s + wk * T[k]![j]!, 0));
}

/** 하우스홀더 QR 분해로 ||A w - b|| 를 가장 작게 하는 w */
function lstsq(A: number[][], b: number[]): number[] {
  const m = A.length;
  const p = A[0]!.length;
  const R = A.map((r) => r.slice());
  const y = b.slice();
  for (let k = 0; k < p; k++) {
    let norm = 0;
    for (let i = k; i < m; i++) norm += R[i]![k]! ** 2;
    norm = Math.sqrt(norm);
    if (norm === 0) continue;
    const alpha = R[k]![k]! > 0 ? -norm : norm;
    const v = new Array<number>(m).fill(0);
    for (let i = k; i < m; i++) v[i] = R[i]![k]!;
    v[k] = v[k]! - alpha;
    let vv = 0;
    for (let i = k; i < m; i++) vv += v[i]! ** 2;
    if (vv === 0) continue;
    for (let j = k; j < p; j++) {
      let s = 0;
      for (let i = k; i < m; i++) s += v[i]! * R[i]![j]!;
      s = (2 * s) / vv;
      for (let i = k; i < m; i++) R[i]![j] = R[i]![j]! - s * v[i]!;
    }
    let s = 0;
    for (let i = k; i < m; i++) s += v[i]! * y[i]!;
    s = (2 * s) / vv;
    for (let i = k; i < m; i++) y[i] = y[i]! - s * v[i]!;
  }
  const w = new Array<number>(p).fill(0);
  for (let k = p - 1; k >= 0; k--) {
    let s = y[k]!;
    for (let j = k + 1; j < p; j++) s -= R[k]![j]! * w[j]!;
    const d = R[k]![k]!;
    w[k] = d === 0 ? 0 : s / d;
  }
  return w;
}

/**
 * 차수 degree 다항식을 맞추고 르장드르 계수를 돌려준다. 최소화하는 값은
 *   (1/n) Σ (y - ŷ)²  +  λ (c1² + c2² + … + cd²)
 * 이고 c 는 1, x, x², … 의 계수다. 상수항 c0 에는 규제를 걸지 않는다.
 * [Φ/√n ; √λ T' ; 작은 바닥] w = [y/√n ; 0 ; 0] 을 QR 로 푼다.
 */
export function fit(points: Point[], degree: number, lambda: number): number[] {
  const n = points.length;
  const s = 1 / Math.sqrt(n);
  const A: number[][] = points.map((pt) => basis(pt.x, degree).map((v) => v * s));
  const b: number[] = points.map((pt) => pt.y * s);
  if (lambda > 0) {
    const T = legendreToPower(degree);
    const r = Math.sqrt(lambda);
    for (let j = 1; j <= degree; j++) {
      A.push(T.map((row) => row[j]! * r));
      b.push(0);
    }
  }
  const f = Math.sqrt(LEGENDRE_FLOOR);
  for (let k = 1; k <= degree; k++) {
    const row = new Array<number>(degree + 1).fill(0);
    row[k] = f;
    A.push(row);
    b.push(0);
  }
  return lstsq(A, b);
}

export function predict(w: number[], x: number): number {
  const phi = basis(x, w.length - 1);
  return w.reduce((sum, wk, k) => sum + wk * phi[k]!, 0);
}

/** 평균 제곱 오차 */
export function mse(w: number[], points: Point[]): number {
  return points.reduce((s, pt) => s + (predict(w, pt.x) - pt.y) ** 2, 0) / points.length;
}

export interface DegreeError {
  degree: number;
  train: number;
  val: number;
  test: number;
}

/** 차수 1부터 MAX_DEGREE 까지 맞춰 보고 오차를 잰다 */
export function sweep(data: DataSet, n: number, lambda: number): DegreeError[] {
  const train = data.train.slice(0, n);
  return Array.from({ length: MAX_DEGREE }, (_, i) => {
    const degree = i + 1;
    const w = fit(train, degree, lambda);
    return { degree, train: mse(w, train), val: mse(w, data.val), test: mse(w, data.test) };
  });
}

/** 검증 오차가 가장 작은 차수 */
export function bestDegree(errs: DegreeError[]): number {
  let best = errs[0]!;
  for (const e of errs) if (e.val < best.val) best = e;
  return best.degree;
}

/** 곡선을 그릴 점들. x 를 -1부터 1까지 steps 칸으로 나눈다. */
export function curve(w: number[], steps = 160): Point[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const x = -1 + (2 * i) / steps;
    return { x, y: predict(w, x) };
  });
}
