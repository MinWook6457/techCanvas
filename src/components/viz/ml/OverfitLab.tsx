import { useMemo, useState } from 'react';
import {
  DEFAULT_N,
  LAMBDAS,
  MAX_DEGREE,
  NOISE_FLOOR,
  N_OPTIONS,
  N_VAL,
  SEED,
  bestDegree,
  curve,
  fit,
  makeData,
  sweep,
  truth,
} from './polyFit';
import './OverfitLab.css';

// 왼쪽: 맞춘 곡선
const L = { x0: 44, x1: 352, y0: 26, y1: 256 };
const Y_MIN = -2.5;
const Y_MAX = 2.5;
const lx = (x: number) => L.x0 + ((x + 1) / 2) * (L.x1 - L.x0);
const ly = (y: number) => {
  const c = Math.max(-60, Math.min(60, y));
  return L.y1 - ((c - Y_MIN) / (Y_MAX - Y_MIN)) * (L.y1 - L.y0);
};

// 오른쪽: 차수별 오차 (로그 눈금)
const R = { x0: 428, x1: 704, y0: 26, y1: 256 };
const LOG_MIN = -2; // 0.01
const LOG_MAX = 2; // 100
const rx = (d: number) => R.x0 + ((d - 1) / (MAX_DEGREE - 1)) * (R.x1 - R.x0);
const ry = (v: number) => {
  const l = Math.max(LOG_MIN, Math.min(LOG_MAX, Math.log10(Math.max(v, 1e-12))));
  return R.y1 - ((l - LOG_MIN) / (LOG_MAX - LOG_MIN)) * (R.y1 - R.y0);
};

const SUP: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
const sup = (n: number) => String(n).split('').map((c) => SUP[c] ?? c).join('');

function lambdaLabel(l: number): string {
  if (l === 0) return '0 (규제 없음)';
  return `10${sup(Math.round(Math.log10(l)))}`;
}

/** 오차 숫자: 작으면 소수 셋째 자리, 크면 10의 거듭제곱 */
function fmt(v: number): string {
  if (v >= 1000) {
    const e = Math.floor(Math.log10(v));
    return `${(v / 10 ** e).toFixed(1)}×10${sup(e)}`;
  }
  if (v >= 10) return v.toFixed(1);
  return v.toFixed(3);
}

const TRUTH_PATH = curvePath(Array.from({ length: 121 }, (_, i) => {
  const x = -1 + i / 60;
  return { x, y: truth(x) };
}));

function curvePath(pts: { x: number; y: number }[]): string {
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${lx(p.x).toFixed(1)} ${ly(p.y).toFixed(1)}`).join(' ');
}

function explain(degree: number, n: number, best: number, val: number, minVal: number, train: number, lambda: number) {
  const params = degree + 1;
  if (params >= n && lambda === 0) {
    return {
      title: '계수가 학습 점만큼 많다',
      body: `계수가 ${params}개이고 학습 점은 ${n}개입니다. 곡선이 학습 점을 모두 지나갈 수 있어 학습 오차는 ${fmt(train)}이지만 점과 점 사이에서 크게 출렁여 검증 오차는 ${fmt(val)}입니다. 규제를 올려 보세요.`,
    };
  }
  if (degree < best && val > minVal * 1.3) {
    return {
      title: '아직 덜 맞췄다 (과소적합)',
      body: `곡선이 너무 단순해서 학습 점의 굽이도 따라가지 못합니다. 학습 오차와 검증 오차가 둘 다 큽니다. 차수를 올리면 둘이 같이 내려갑니다.`,
    };
  }
  if (val <= minVal * 1.3) {
    return {
      title: '알맞게 맞췄다',
      body: `검증 오차 ${fmt(val)}이 가장 낮은 값 근처입니다. 잡음 때문에 생기는 바닥이 ${NOISE_FLOOR.toFixed(2)}쯤이라 여기서 더 내려가기는 어렵습니다.${lambda > 0 ? ' 규제가 계수를 눌러 높은 차수에서도 곡선이 출렁이지 않습니다.' : ''}`,
    };
  }
  return {
    title: '학습 점을 외우기 시작했다 (과적합)',
    body: `학습 오차는 ${fmt(train)}로 계속 줄었지만 검증 오차는 ${fmt(val)}로 올랐습니다. 곡선이 학습 점의 잡음까지 따라가느라 점이 없는 곳에서 엉뚱한 값을 냅니다. 학습 데이터를 늘리거나 규제를 올려 보세요.`,
  };
}

interface Props {
  initialDegree?: number;
}

export default function OverfitLab({ initialDegree = 3 }: Props) {
  const [degree, setDegree] = useState(initialDegree);
  const [n, setN] = useState<number>(DEFAULT_N);
  const [li, setLi] = useState(0);
  const [seed, setSeed] = useState(SEED);
  const lambda = LAMBDAS[li]!;

  const data = useMemo(() => makeData(seed), [seed]);
  const train = useMemo(() => data.train.slice(0, n), [data, n]);
  const errs = useMemo(() => sweep(data, n, lambda), [data, n, lambda]);
  const best = bestDegree(errs);
  const w = useMemo(() => fit(train, degree, lambda), [train, degree, lambda]);
  const fitPath = useMemo(() => curvePath(curve(w, 240)), [w]);

  const cur = errs[degree - 1]!;
  const bestErr = errs[best - 1]!;
  const note = explain(degree, n, best, cur.val, bestErr.val, cur.train, lambda);

  const line = (key: 'train' | 'val') =>
    errs.map((e, i) => `${i === 0 ? 'M' : 'L'}${rx(e.degree).toFixed(1)} ${ry(e[key]).toFixed(1)}`).join(' ');

  return (
    <div className="viz of">
      <div className="viz-toolbar of-toolbar">
        <label className="viz-field">
          차수
          <input
            className="viz-range"
            type="range"
            min={1}
            max={MAX_DEGREE}
            step={1}
            value={degree}
            onChange={(e) => setDegree(Number(e.target.value))}
          />
          <output>{degree}차</output>
        </label>
        <div className="viz-seg" role="group" aria-label="학습 데이터 수">
          {N_OPTIONS.map((v) => (
            <button key={v} type="button" aria-pressed={n === v} onClick={() => setN(v)}>
              학습 {v}개
            </button>
          ))}
        </div>
        <label className="viz-field">
          규제 λ
          <input
            className="viz-range"
            type="range"
            min={0}
            max={LAMBDAS.length - 1}
            step={1}
            value={li}
            onChange={(e) => setLi(Number(e.target.value))}
          />
          <output>{lambdaLabel(lambda)}</output>
        </label>
        <button type="button" className="viz-btn" onClick={() => setSeed((s) => s + 101)}>
          점 다시 뽑기
        </button>
      </div>

      <div className="viz-stage viz-stage--scroll of-stage">
        <svg
          viewBox="0 0 740 300"
          role="img"
          aria-label={`학습 점 ${n}개에 ${degree}차 다항식을 맞춘 결과. 규제 ${lambdaLabel(lambda)}. 학습 오차 ${fmt(cur.train)}, 검증 오차 ${fmt(cur.val)}. 검증 오차가 가장 작은 차수는 ${best}차.`}
        >
          {/* 왼쪽 판 */}
          <text x={L.x0} y={16} className="of-title">
            맞춘 곡선
          </text>
          <rect x={L.x0} y={L.y0} width={L.x1 - L.x0} height={L.y1 - L.y0} className="of-frame" />
          {[-2, -1, 0, 1, 2].map((v) => (
            <g key={v}>
              <line x1={L.x0} y1={ly(v)} x2={L.x1} y2={ly(v)} className="of-grid" data-zero={v === 0 || undefined} />
              <text x={L.x0 - 6} y={ly(v) + 4} className="of-tick of-tick--y">
                {v}
              </text>
            </g>
          ))}
          {[-1, -0.5, 0, 0.5, 1].map((v) => (
            <text key={v} x={lx(v)} y={L.y1 + 16} className="of-tick">
              {v}
            </text>
          ))}
          <text x={(L.x0 + L.x1) / 2} y={L.y1 + 34} className="of-axis-label">
            x
          </text>
          <svg x={L.x0} y={L.y0} width={L.x1 - L.x0} height={L.y1 - L.y0} viewBox={`${L.x0} ${L.y0} ${L.x1 - L.x0} ${L.y1 - L.y0}`}>
            <path d={TRUTH_PATH} className="of-truth" />
            <path d={fitPath} className="of-fit" />
            {data.val.map((p, i) => {
              const cx = lx(p.x);
              const cy = ly(p.y);
              return <path key={`v${i}`} d={`M${cx} ${cy - 4.5}l4.5 4.5l-4.5 4.5l-4.5 -4.5z`} className="of-val" />;
            })}
            {train.map((p, i) => (
              <circle key={`t${i}`} cx={lx(p.x)} cy={ly(p.y)} r={3.5} className="of-train" />
            ))}
          </svg>

          {/* 오른쪽 판 */}
          <text x={R.x0} y={16} className="of-title">
            차수에 따른 평균 제곱 오차 (로그 눈금)
          </text>
          <rect x={R.x0} y={R.y0} width={R.x1 - R.x0} height={R.y1 - R.y0} className="of-frame" />
          {[0.01, 0.1, 1, 10, 100].map((v) => (
            <g key={v}>
              <line x1={R.x0} y1={ry(v)} x2={R.x1} y2={ry(v)} className="of-grid" />
              <text x={R.x0 - 6} y={ry(v) + 4} className="of-tick of-tick--y">
                {v}
              </text>
            </g>
          ))}
          {errs.map((e) => (
            <text key={e.degree} x={rx(e.degree)} y={R.y1 + 16} className="of-tick">
              {e.degree}
            </text>
          ))}
          <text x={(R.x0 + R.x1) / 2} y={R.y1 + 34} className="of-axis-label">
            차수
          </text>
          <line x1={R.x0} y1={ry(NOISE_FLOOR)} x2={R.x1} y2={ry(NOISE_FLOOR)} className="of-floor" />
          <text x={R.x1 + 4} y={ry(NOISE_FLOOR) - 2} className="of-floor-label">
            잡음
          </text>
          <text x={R.x1 + 4} y={ry(NOISE_FLOOR) + 11} className="of-floor-label">
            {NOISE_FLOOR.toFixed(2)}
          </text>
          <line x1={rx(degree)} y1={R.y0} x2={rx(degree)} y2={R.y1} className="of-now" />
          <path d={line('train')} className="of-line of-line--train" />
          <path d={line('val')} className="of-line of-line--val" />
          {errs.map((e) => (
            <g key={e.degree}>
              <circle cx={rx(e.degree)} cy={ry(e.train)} r={3} className="of-train" />
              <rect x={rx(e.degree) - 3} y={ry(e.val) - 3} width={6} height={6} className="of-val-mark" />
            </g>
          ))}
          <circle cx={rx(best)} cy={ry(bestErr.val)} r={8} className="of-best" />
          <text
            x={rx(best)}
            y={ry(bestErr.val) - 14}
            className="of-best-label"
            textAnchor={best > 12 ? 'end' : best < 3 ? 'start' : 'middle'}
          >
            검증 최소 {best}차
          </text>
        </svg>
      </div>

      <div className="viz-panel of-panel">
        <ul className="viz-legend">
          <li>
            <svg width="12" height="12" aria-hidden="true">
              <circle cx="6" cy="6" r="4" className="of-train" />
            </svg>
            학습 점과 학습 오차
          </li>
          <li>
            <svg width="12" height="12" aria-hidden="true">
              <path d="M6 1.5l4.5 4.5l-4.5 4.5l-4.5 -4.5z" className="of-val" />
            </svg>
            검증 점({N_VAL}개)과 검증 오차
          </li>
          <li>
            <svg width="18" height="12" aria-hidden="true">
              <line x1="1" y1="6" x2="17" y2="6" className="of-fit" />
            </svg>
            맞춘 곡선
          </li>
          <li>
            <svg width="18" height="12" aria-hidden="true">
              <line x1="1" y1="6" x2="17" y2="6" className="of-truth" />
            </svg>
            점을 만든 실제 곡선
          </li>
        </ul>
        <dl className="viz-readout">
          <div>
            <dt>학습 오차 ({degree}차)</dt>
            <dd>{fmt(cur.train)}</dd>
          </div>
          <div>
            <dt>검증 오차 ({degree}차)</dt>
            <dd>{fmt(cur.val)}</dd>
          </div>
          <div>
            <dt>검증 오차가 가장 작은 차수</dt>
            <dd>
              {best}차 ({fmt(bestErr.val)})
            </dd>
          </div>
          <div>
            <dt>그 차수의 테스트 오차</dt>
            <dd>{fmt(bestErr.test)}</dd>
          </div>
        </dl>
        <div>
          <p className="viz-step__title">{note.title}</p>
          <p className="viz-step__body">{note.body}</p>
        </div>
      </div>
    </div>
  );
}
