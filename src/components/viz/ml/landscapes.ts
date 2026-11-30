/**
 * 경사하강법 그림의 수학 부분. three.js 와 무관한 순수 함수만 둔다.
 * 좌표 (x, y) 는 매개변수 두 개, f(x, y) 는 그때의 손실이다.
 */

/** 그리는 범위: x, y ∈ [-DOMAIN, DOMAIN] */
export const DOMAIN = 3;
export const MAX_STEPS = 60;

export type LandscapeId = 'valley' | 'bumpy';

export interface Minimum {
  x: number;
  y: number;
  label: string;
  global: boolean;
}

export interface Landscape {
  id: LandscapeId;
  name: string;
  f: (x: number, y: number) => number;
  /** 처음 공을 놓는 자리 */
  start: [number, number];
  minima: Minimum[];
}

const well = (x: number, y: number, cx: number, cy: number, depth: number, width: number) =>
  -depth * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / width);

const valleyF = (x: number, y: number) => 0.2 * x * x + 0.9 * y * y;
// 넓고 깊은 웅덩이 하나, 좁고 얕은 웅덩이 하나.
// 좁은 쪽이 더 "뾰족"해서 학습률을 키우면 그 안에 머물지 못하고 튕겨 나온다(0.8 근처).
const bumpyF = (x: number, y: number) =>
  0.15 * (x * x + y * y) + well(x, y, 1.4, 1.0, 1.8, 1.8) + well(x, y, -1.5, -1.2, 0.9, 0.35);

export function gradient(f: Landscape['f'], x: number, y: number): [number, number] {
  const h = 1e-4;
  return [(f(x + h, y) - f(x - h, y)) / (2 * h), (f(x, y + h) - f(x, y - h)) / (2 * h)];
}

/** 근처의 최솟값 위치를 아주 작은 보폭으로 정밀하게 찾는다 (라벨을 붙일 자리) */
function settle(f: Landscape['f'], x: number, y: number): [number, number] {
  for (let i = 0; i < 2000; i++) {
    const [gx, gy] = gradient(f, x, y);
    x -= 0.02 * gx;
    y -= 0.02 * gy;
  }
  return [x, y];
}

const [gx0, gy0] = settle(bumpyF, 1.4, 1.0);
const [lx0, ly0] = settle(bumpyF, -1.5, -1.2);

export const LANDSCAPES: Record<LandscapeId, Landscape> = {
  valley: {
    id: 'valley',
    name: '길쭉한 골짜기',
    f: valleyF,
    start: [-2.6, 1.7],
    minima: [{ x: 0, y: 0, label: '최솟값', global: true }],
  },
  bumpy: {
    id: 'bumpy',
    name: '웅덩이가 둘인 지형',
    f: bumpyF,
    start: [-2.5, -2.3],
    minima: [
      { x: gx0, y: gy0, label: '가장 낮은 곳', global: true },
      { x: lx0, y: ly0, label: '얕은 웅덩이', global: false },
    ],
  },
};

export interface PathPoint {
  x: number;
  y: number;
  loss: number;
}

export type Outcome = 'converged' | 'trapped' | 'diverged' | 'unfinished';

export interface DescentPath {
  points: PathPoint[];
  outcome: Outcome;
  /** 진행 방향이 뒤집힌 횟수. 크면 골짜기 양쪽 벽을 오갔다는 뜻 */
  reversals: number;
}

export function descend(landscape: Landscape, start: [number, number], learningRate: number): DescentPath {
  const { f } = landscape;
  let [x, y] = start;
  const points: PathPoint[] = [{ x, y, loss: f(x, y) }];
  let outcome: Outcome = 'unfinished';
  let reversals = 0;
  let prev: [number, number] | null = null;

  const nearestMinimum = () =>
    landscape.minima.reduce((a, b) => (Math.hypot(a.x - x, a.y - y) < Math.hypot(b.x - x, b.y - y) ? a : b));

  for (let i = 0; i < MAX_STEPS; i++) {
    const [gx, gy] = gradient(f, x, y);
    // 기울기가 거의 0 이고 실제 바닥 근처일 때만 "도착"으로 친다.
    // (웅덩이 사이의 평평한 고갯마루에서도 기울기는 0 에 가깝다)
    if (Math.hypot(gx, gy) < 0.02) {
      const m = nearestMinimum();
      if (Math.hypot(m.x - x, m.y - y) < 0.3) {
        outcome = m.global ? 'converged' : 'trapped';
        break;
      }
    }

    // 경사하강법의 전부: 기울기의 반대 방향으로, 학습률만큼.
    const dx = -learningRate * gx;
    const dy = -learningRate * gy;
    if (prev && dx * prev[0] + dy * prev[1] < 0) reversals++;
    prev = [dx, dy];

    const nx = x + dx;
    const ny = y + dy;
    if (Math.abs(nx) > DOMAIN || Math.abs(ny) > DOMAIN) {
      // 그림 밖으로 나가면 경계에서 멈춘다
      const tx = dx === 0 ? 1 : (Math.sign(dx) * DOMAIN - x) / dx;
      const ty = dy === 0 ? 1 : (Math.sign(dy) * DOMAIN - y) / dy;
      const t = Math.max(0, Math.min(1, tx, ty));
      x += dx * t;
      y += dy * t;
      points.push({ x, y, loss: f(x, y) });
      outcome = 'diverged';
      break;
    }

    x = nx;
    y = ny;
    points.push({ x, y, loss: f(x, y) });
  }

  return { points, outcome, reversals };
}

export interface Verdict {
  tone: 'good' | 'warn' | 'bad';
  title: string;
  body: string;
}

/** 결과를 사람이 읽을 말로 풀어 준다 */
export function describe(path: DescentPath): Verdict {
  const steps = path.points.length - 1;
  const zigzag = path.reversals >= 3;

  switch (path.outcome) {
    case 'converged':
      return zigzag
        ? {
            tone: 'warn',
            title: `${steps}걸음 만에 도착, 하지만 지그재그`,
            body: '가파른 방향으로는 보폭이 너무 커서 매번 맞은편 벽까지 넘어갔습니다. 도착은 했지만 걸음을 많이 낭비했습니다.',
          }
        : {
            tone: 'good',
            title: `${steps}걸음 만에 바닥에 도착`,
            body: '매 걸음 손실이 꾸준히 줄었습니다. 바닥에 가까워질수록 기울기가 완만해져 걸음도 저절로 짧아집니다.',
          };
    case 'trapped':
      return {
        tone: 'warn',
        title: '얕은 웅덩이에 갇힘',
        body: '여기서는 어느 방향을 봐도 오르막입니다. 경사하강법은 발밑의 기울기만 보기 때문에 더 깊은 곳이 따로 있다는 것을 알 방법이 없습니다.',
      };
    case 'diverged':
      return {
        tone: 'bad',
        title: '발산: 밖으로 튕겨 나감',
        body: '보폭이 너무 큽니다. 골짜기를 건너뛸 때마다 출발한 곳보다 더 높은 데 떨어지고, 그래서 다음 걸음은 더 커집니다.',
      };
    case 'unfinished':
      return zigzag
        ? {
            tone: 'warn',
            title: `${MAX_STEPS}걸음으로도 도착하지 못함`,
            body: '보폭이 커서 바닥에 내려앉지 못하고 양쪽 벽 사이를 오가기만 했습니다.',
          }
        : {
            tone: 'warn',
            title: `${MAX_STEPS}걸음으로도 도착하지 못함`,
            body: '기울기가 완만한 곳에서는 한 걸음이 아주 짧아집니다. 거의 제자리걸음을 하다 걸음을 다 썼습니다.',
          };
  }
}

/** 범위 안에서 무작위 시작점 하나 */
export function randomStart(): [number, number] {
  const pick = () => (Math.random() * 2 - 1) * (DOMAIN - 0.4);
  return [pick(), pick()];
}
