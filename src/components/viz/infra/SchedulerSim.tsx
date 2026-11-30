import { useState } from 'react';
import {
  NODES,
  NODE_CPU,
  NODE_MEM,
  SIZES,
  addPod,
  createSim,
  fill,
  removePod,
  totalFree,
  usage,
  type Sim,
  type SizeId,
  type Strategy,
} from './schedulerModel';
import './SchedulerSim.css';

/** 파드를 하나씩 넣어 보며 스케줄러가 노드를 고르는 과정을 본다. 로직은 schedulerModel.ts. */

const STRATEGIES: { id: Strategy; label: string }[] = [
  { id: 'spread', label: '고르게 펴기' },
  { id: 'pack', label: '몰아 담기' },
];

const SIZE_IDS = Object.keys(SIZES) as SizeId[];
const sizeLabel = (id: SizeId) => `${SIZES[id].name} (CPU ${SIZES[id].cpu} · ${SIZES[id].mem}GB)`;

export default function SchedulerSim() {
  const [strategy, setStrategy] = useState<Strategy>('spread');
  const [sim, setSim] = useState<Sim>(createSim);

  const waiting = sim.pods.filter((p) => p.node === null);
  const free = totalFree(sim.pods);
  const last = sim.last;

  return (
    <div className="viz sc">
      <div className="viz-toolbar sc-toolbar">
        <div className="viz-seg" role="group" aria-label="노드를 고르는 기준">
          {STRATEGIES.map((s) => (
            <button key={s.id} type="button" aria-pressed={strategy === s.id} onClick={() => setStrategy(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="sc-add" role="group" aria-label="파드 추가">
          {SIZE_IDS.map((id) => (
            <button key={id} className="viz-btn" type="button" onClick={() => setSim((s) => addPod(s, id, strategy))}>
              + {sizeLabel(id)}
            </button>
          ))}
        </div>
      </div>

      <div className="viz-stage sc-stage">
        {Array.from({ length: NODES }, (_, node) => {
          const used = usage(sim.pods, node);
          const verdict = last?.nodes[node];
          return (
            <section
              key={node}
              className="sc-node"
              data-chosen={last?.chosen === node || undefined}
              aria-label={`노드 ${node + 1}: CPU ${used.cpu} / ${NODE_CPU}, 메모리 ${used.mem} / ${NODE_MEM}GB 요청됨`}
            >
              <h4>노드 {node + 1}</h4>
              <div className="sc-bar">
                <span>CPU</span>
                <i>
                  <b style={{ width: `${(used.cpu / NODE_CPU) * 100}%` }} />
                </i>
                <em>
                  {used.cpu} / {NODE_CPU}
                </em>
              </div>
              <div className="sc-bar">
                <span>메모리</span>
                <i>
                  <b data-kind="mem" style={{ width: `${(used.mem / NODE_MEM) * 100}%` }} />
                </i>
                <em>
                  {used.mem} / {NODE_MEM}GB
                </em>
              </div>
              <ul className="sc-pods">
                {sim.pods
                  .filter((p) => p.node === node)
                  .map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        data-size={p.size}
                        data-new={last?.podId === p.id || undefined}
                        onClick={() => setSim((s) => removePod(s, p.id, strategy))}
                        aria-label={`파드 ${p.id} (${sizeLabel(p.size)}) 지우기`}
                      >
                        {p.id}
                      </button>
                    </li>
                  ))}
              </ul>
              <p className="sc-verdict" data-fits={verdict ? verdict.fits : undefined}>
                {!verdict ? ' ' : verdict.fits ? `들어감 · 점수 ${verdict.score}` : `탈락 · ${verdict.reason}`}
              </p>
            </section>
          );
        })}
      </div>

      <div className="viz-panel sc-panel" aria-live="polite">
        <div className="sc-result" data-tone={!last ? undefined : last.chosen === null ? 'bad' : 'good'}>
          <p className="viz-step__title">
            {!last
              ? '파드를 추가해 보세요'
              : last.chosen === null
                ? `파드 ${last.podId}: 놓을 노드가 없어 대기`
                : `파드 ${last.podId}: 노드 ${last.chosen + 1}에 배치`}
          </p>
          <p className="viz-step__body">
            {!last
              ? '위쪽 버튼으로 크기를 골라 넣으면, 노드마다 들어갈 수 있는지와 점수가 아래에 나옵니다. 놓인 파드를 누르면 지워집니다.'
              : last.chosen === null
                ? `${SIZES[last.size].name} 파드는 CPU ${SIZES[last.size].cpu}, 메모리 ${SIZES[last.size].mem}GB를 한 노드 안에서 한꺼번에 받아야 합니다. 전체로는 CPU ${free.cpu}, 메모리 ${free.mem}GB가 남아 있지만 한 노드에 그만큼 남은 곳이 없습니다.`
                : `먼저 들어갈 수 없는 노드를 걸러 내고, 남은 노드 가운데 점수가 가장 높은 곳에 놓았습니다. ${
                    strategy === 'spread' ? '점수는 놓은 뒤에 남는 여유가 클수록 높습니다.' : '점수는 놓은 뒤에 더 꽉 찰수록 높습니다.'
                  } 점수가 같으면 번호가 앞선 노드입니다.`}
          </p>
        </div>
        <dl className="viz-readout">
          <div>
            <dt>놓인 파드</dt>
            <dd>{sim.pods.length - waiting.length}개</dd>
          </div>
          <div>
            <dt>대기 중인 파드</dt>
            <dd data-bad={waiting.length > 0 || undefined}>{waiting.length}개</dd>
          </div>
          <div>
            <dt>전체에 남은 양</dt>
            <dd>
              CPU {free.cpu} · {free.mem}GB
            </dd>
          </div>
        </dl>
      </div>

      <div className="viz-controls">
        <div className="viz-controls__buttons">
          <button className="viz-btn viz-btn--primary" type="button" onClick={() => setSim(fill(9, 'medium', strategy))}>
            보통 파드 9개로 채우기
          </button>
          <button className="viz-btn" type="button" onClick={() => setSim(createSim())}>
            처음부터
          </button>
        </div>
      </div>
    </div>
  );
}
