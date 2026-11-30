import { useState } from 'react';
import { BITS, COUNT, quantize } from './quantModel';
import './Quantization.css';

/** 가중치 64개를 비트 수에 맞는 눈금으로 반올림해 보는 그림. 로직은 quantModel.ts 에 있다. */

const W = 760;
const H = 210;
const LEFT = 118;
const RIGHT = 24;
const TOP_Y = 62;
const BOTTOM_Y = 150;

function verdict(relError: number, bits: number): { tone: 'good' | 'warn' | 'bad'; title: string; body: string } {
  if (bits >= 32) return { tone: 'good', title: '줄이기 전', body: '가중치 하나에 32비트를 씁니다. 값이 원래 그대로 저장됩니다.' };
  if (relError < 1)
    return { tone: 'good', title: '거의 차이 없음', body: '눈금이 촘촘해서 반올림해도 값이 거의 그대로입니다. 크기만 줄었습니다.' };
  if (relError < 10)
    return { tone: 'good', title: '조금 어긋나지만 쓸 만함', body: '값마다 조금씩 어긋나지만 전체 모양은 남아 있습니다. 실제로 가장 많이 쓰는 구간입니다.' };
  if (relError < 40)
    return { tone: 'warn', title: '눈에 띄게 달라짐', body: '눈금이 성겨서 서로 다르던 값들이 같은 눈금으로 뭉칩니다. 작은 값은 0이 되어 사라지기 시작합니다.' };
  return { tone: 'bad', title: '원래 모양을 잃음', body: '쓸 수 있는 값이 몇 가지뿐입니다. 대부분의 가중치가 0이 되었고, 이 상태의 모델은 제대로 답하지 못합니다.' };
}

export default function Quantization() {
  const [bitIndex, setBitIndex] = useState(0);
  const [outlier, setOutlier] = useState(false);
  const r = quantize(BITS[bitIndex]!, outlier);
  const status = verdict(r.relError, r.bits);

  const x = (v: number) => LEFT + ((v + r.range) / (2 * r.range)) * (W - LEFT - RIGHT);
  const half = (r.levels - 1) / 2;
  // 눈금이 너무 많으면 선을 그려도 한 덩어리로 보이므로 생략한다
  const grid = r.levels <= 63 ? Array.from({ length: r.levels }, (_, i) => (i - half) * r.stepSize) : [];

  return (
    <div className="viz qz">
      <div className="viz-toolbar">
        <label className="viz-field qz-bits">
          가중치 하나에 쓰는 비트 수
          <input
            className="viz-range"
            type="range"
            min={0}
            max={BITS.length - 1}
            step={1}
            value={bitIndex}
            onChange={(e) => setBitIndex(Number(e.target.value))}
          />
          <output>{r.bits}비트</output>
        </label>
        <label className="qz-check">
          <input type="checkbox" checked={outlier} onChange={(e) => setOutlier(e.target.checked)} />
          유난히 큰 값 하나 넣기
        </label>
      </div>

      <div className="viz-stage viz-stage--scroll">
        <svg
          className="qz-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`가중치 ${COUNT}개를 ${r.bits}비트로 저장한 모습. 서로 다른 값 ${r.used}가지, 평균 오차 ${r.relError.toFixed(1)}퍼센트, 0이 된 가중치 ${r.zeros}개.`}
        >
          {grid.map((g, i) => (
            <line key={i} className="qz-grid" x1={x(g)} x2={x(g)} y1={TOP_Y + 18} y2={BOTTOM_Y + 16} />
          ))}
          <line className="qz-axis" x1={LEFT} x2={W - RIGHT} y1={TOP_Y} y2={TOP_Y} />
          <line className="qz-axis" x1={LEFT} x2={W - RIGHT} y1={BOTTOM_Y} y2={BOTTOM_Y} />
          <line className="qz-zero" x1={x(0)} x2={x(0)} y1={28} y2={H - 30} />

          {r.original.map((v, i) => (
            <line key={i} className="qz-snap" x1={x(v)} y1={TOP_Y} x2={x(r.quantized[i]!)} y2={BOTTOM_Y} />
          ))}
          {r.original.map((v, i) => (
            <circle key={i} className="qz-dot" cx={x(v)} cy={TOP_Y} r="4" />
          ))}
          {r.quantized.map((v, i) => (
            <circle key={i} className="qz-dot qz-dot--q" data-zero={v === 0 || undefined} cx={x(v)} cy={BOTTOM_Y} r="4" />
          ))}

          <text className="qz-label" x="14" y={TOP_Y} dominantBaseline="central">
            원래 값
          </text>
          <text className="qz-label" x="14" y={BOTTOM_Y} dominantBaseline="central">
            저장된 값
          </text>
          <text className="qz-tick" x={LEFT} y={H - 10} textAnchor="middle">
            −{r.range.toFixed(2)}
          </text>
          <text className="qz-tick" x={x(0)} y={H - 10} textAnchor="middle">
            0
          </text>
          <text className="qz-tick" x={W - RIGHT} y={H - 10} textAnchor="end">
            +{r.range.toFixed(2)}
          </text>
          <text className="qz-tick" x={W - RIGHT} y="18" textAnchor="end">
            {r.levels <= 63 ? `세로선이 쓸 수 있는 눈금 ${r.levels}개` : `눈금 ${r.levels.toLocaleString('ko-KR')}개 (촘촘해서 그리지 않음)`}
          </text>
        </svg>
      </div>

      <div className="viz-panel qz-panel">
        <dl className="viz-readout">
          <div>
            <dt>가중치 70억 개짜리 모델의 크기</dt>
            <dd>{Number(r.sizeGb.toFixed(2))}GB</dd>
          </div>
          <div>
            <dt>실제로 쓰인 서로 다른 값</dt>
            <dd>
              {r.used}가지 <small>/ {COUNT}개</small>
            </dd>
          </div>
          <div>
            <dt>평균 오차 (값의 평균 크기 대비)</dt>
            <dd>{r.relError.toFixed(1)}%</dd>
          </div>
          <div>
            <dt>0이 되어 버린 가중치</dt>
            <dd>{r.zeros}개</dd>
          </div>
        </dl>
        <div className="qz-verdict" data-tone={status.tone}>
          <p className="viz-step__title">{status.title}</p>
          <p className="viz-step__body">{status.body}</p>
        </div>
      </div>
    </div>
  );
}
