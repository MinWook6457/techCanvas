import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import { QUERIES, TOPICS, search, type TopicId } from './embeddings';
import './EmbeddingSpace.css';

// three.js 는 무겁다. 그림이 화면에 들어온 뒤에야 내려받는다.
const Scene = lazy(() => import('./EmbeddingSpaceScene'));

const TOPIC_SWATCH: Record<TopicId, string> = {
  leave: 'var(--s1)',
  device: 'var(--s3)',
  expense: 'var(--neutral-fill)',
};

interface Props {
  autoPlay?: boolean;
}

export default function EmbeddingSpace({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // 질문을 차례로 넘겨 가며 보여 준다. 직접 고르면 자동 넘김은 멈춘다.
  const stepper = useStepper(QUERIES.length, { interval: 5200 });
  useAutoStart(rootRef, stepper.restart, autoPlay);
  const query = QUERIES[stepper.step]!;
  const matches = useMemo(() => search(query, 3), [query]);

  return (
    <div className="viz es" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="es-queries" role="group" aria-label="질문 고르기">
          {QUERIES.map((q, i) => (
            <button key={q.id} type="button" aria-pressed={stepper.step === i} onClick={() => stepper.goTo(i)}>
              {q.text}
            </button>
          ))}
        </div>
      </div>

      <div className="viz-stage viz-canvas">
        {mounted ? (
          <Suspense fallback={<div className="viz-loading">3D 장면을 불러오는 중…</div>}>
            <Scene query={query} matches={matches} />
          </Suspense>
        ) : (
          <div className="viz-loading">3D 장면을 불러오는 중…</div>
        )}
        <ul className="viz-legend es-legend" aria-label="점 색의 뜻">
          <li>
            <i style={{ '--swatch': 'var(--s2)' } as CSSProperties} />
            질문
          </li>
          {(Object.keys(TOPICS) as TopicId[]).map((id) => (
            <li key={id}>
              <i style={{ '--swatch': TOPIC_SWATCH[id] } as CSSProperties} />
              {TOPICS[id].name}
            </li>
          ))}
        </ul>
        <p className="viz-hint">끌어서 회전 · 점을 가리키면 내용</p>
      </div>

      <div className="viz-panel es-panel" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div>
          <p className="es-panel__label">질문과 가장 가까운 조각 3개</p>
          <ol className="es-results">
            {matches.map((m, i) => (
              <li key={m.chunk.id}>
                <span className="es-results__rank">{i + 1}</span>
                <span className="es-results__text">
                  {m.chunk.text}
                  <small>
                    <i style={{ background: TOPIC_SWATCH[m.chunk.topic] }} />
                    {TOPICS[m.chunk.topic].name}
                  </small>
                </span>
                <span className="es-results__bar">
                  <span style={{ width: `${Math.max(0, m.similarity) * 100}%` }} />
                </span>
                <span className="es-results__score">{m.similarity.toFixed(2)}</span>
              </li>
            ))}
          </ol>
        </div>
        <p className="viz-step__body es-note">{query.note}</p>
      </div>

      <StepControls stepper={stepper} labels={QUERIES.map((q) => q.text)} />
    </div>
  );
}
