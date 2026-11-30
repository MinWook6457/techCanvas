/**
 * vizlab 첫 화면: 왼쪽에서 그림을 고르고, 테마·화면 폭·속성을 바꿔 가며 오른쪽 iframe 에서 본다.
 * 주소에 상태가 남으므로 그대로 복사해 공유할 수 있다.
 *   /?c=spring/TransactionalProxy&theme=dark&w=375&props={"board":"propagation"}
 */
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import '@fontsource-variable/jetbrains-mono';
import '../src/styles/global.css';
import '../src/styles/viz.css';
import './vizlab.css';

import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { COMPONENT_IDS, USAGES } from './registry';

const WIDTHS = [
  { id: '375', label: '휴대폰 375' },
  { id: '768', label: '태블릿 768' },
  { id: '1100', label: '넓은 화면' },
] as const;

interface LabMessage {
  type: 'vizlab';
  id: string | null;
  status: 'loading' | 'ok' | 'error';
  errors: string[];
  ssr: string | null;
  height: number;
}

interface Query {
  c: string;
  theme: 'light' | 'dark';
  w: string;
  props: string;
}

function readQuery(): Query {
  const p = new URLSearchParams(location.search);
  return {
    c: p.get('c') ?? COMPONENT_IDS[0] ?? '',
    theme: p.get('theme') === 'dark' ? 'dark' : 'light',
    w: p.get('w') ?? '1100',
    props: p.get('props') ?? '',
  };
}

function frameUrl(q: Query) {
  const p = new URLSearchParams({ c: q.c, theme: q.theme });
  if (q.props) p.set('props', q.props);
  return `frame.html?${p}`;
}

function App() {
  const [q, setQ] = useState<Query>(readQuery);
  const [filter, setFilter] = useState('');
  const [draft, setDraft] = useState(q.props);
  const [draftError, setDraftError] = useState('');
  const [nonce, setNonce] = useState(0);
  const [lab, setLab] = useState<LabMessage | null>(null);

  const update = (patch: Partial<Query>) => setQ((prev) => ({ ...prev, ...patch }));

  useEffect(() => {
    const p = new URLSearchParams({ c: q.c, theme: q.theme, w: q.w });
    if (q.props) p.set('props', q.props);
    history.replaceState(null, '', `?${p}`);
    document.documentElement.dataset.theme = q.theme;
  }, [q]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'vizlab') setLab(e.data as LabMessage);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // 그림이나 속성이 바뀌면 이전 결과는 지운다
  useEffect(() => setLab(null), [q.c, q.props, q.theme, nonce]);

  const groups = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const id of COMPONENT_IDS) {
      if (filter && !id.toLowerCase().includes(filter.toLowerCase())) continue;
      const folder = id.split('/')[0]!;
      out.set(folder, [...(out.get(folder) ?? []), id]);
    }
    return out;
  }, [filter]);

  const usages = USAGES.filter((u) => u.component === q.c);
  const choose = (c: string) => {
    update({ c, props: '' });
    setDraft('');
    setDraftError('');
  };
  const applyProps = (text: string) => {
    if (text.trim()) {
      try {
        JSON.parse(text);
      } catch (e) {
        setDraftError(`JSON 이 아닙니다: ${e}`);
        return;
      }
    }
    setDraft(text);
    setDraftError('');
    update({ props: text.trim() });
  };

  const src = frameUrl(q);

  return (
    <div className="vl">
      <aside className="vl-side">
        <h1>
          viz<b>lab</b>
        </h1>
        <input
          className="vl-filter"
          type="search"
          placeholder="그림 이름으로 찾기"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        {[...groups].map(([folder, ids]) => (
          <section key={folder}>
            <h2>{folder}</h2>
            <ul>
              {ids.map((id) => {
                const count = USAGES.filter((u) => u.component === id).length;
                return (
                  <li key={id}>
                    <button type="button" aria-pressed={id === q.c} onClick={() => choose(id)}>
                      {id.split('/')[1]}
                      {count === 0 && <span className="vl-unused">글에서 안 씀</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </aside>

      <main className="vl-main">
        <div className="vl-bar">
          <strong className="vl-title">{q.c}</strong>
          <div className="viz-seg" role="group" aria-label="테마">
            <button type="button" aria-pressed={q.theme === 'light'} onClick={() => update({ theme: 'light' })}>
              밝게
            </button>
            <button type="button" aria-pressed={q.theme === 'dark'} onClick={() => update({ theme: 'dark' })}>
              어둡게
            </button>
          </div>
          <div className="viz-seg" role="group" aria-label="화면 폭">
            {WIDTHS.map((w) => (
              <button key={w.id} type="button" aria-pressed={q.w === w.id} onClick={() => update({ w: w.id })}>
                {w.label}
              </button>
            ))}
          </div>
          <button className="viz-btn" type="button" onClick={() => setNonce((n) => n + 1)}>
            처음부터 다시
          </button>
          <a className="viz-btn" href={src} target="_blank" rel="noreferrer">
            그림만 새 탭으로
          </a>
        </div>

        <div className="vl-props">
          <span className="vl-label">글에서 쓰는 모양</span>
          <button type="button" aria-pressed={!q.props} onClick={() => applyProps('')}>
            속성 없이
          </button>
          {usages.map((u, i) => (
            <button
              key={`${u.post}-${i}`}
              type="button"
              aria-pressed={!!q.props && q.props === JSON.stringify(u.props)}
              title={u.error ?? u.attrs}
              onClick={() => applyProps(Object.keys(u.props).length ? JSON.stringify(u.props) : '')}
            >
              {u.post}
              {u.attrs && <code>{u.attrs}</code>}
            </button>
          ))}
          <form
            className="vl-props__edit"
            onSubmit={(e) => {
              e.preventDefault();
              applyProps(draft);
            }}
          >
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder='속성 JSON 직접 입력. 예: {"size": 8}'
              aria-label="속성 JSON"
            />
            <button className="viz-btn" type="submit">
              적용
            </button>
          </form>
          {draftError && <p className="vl-error-line">{draftError}</p>}
        </div>

        <div className="vl-status" data-state={lab?.status ?? 'loading'}>
          {!lab && '불러오는 중…'}
          {lab && lab.status === 'ok' && '오류 없음'}
          {lab && lab.status === 'error' && `오류 ${lab.errors.length}건 (그림 위쪽 빨간 상자 참고)`}
          {lab?.ssr && (
            <span>
              서버 렌더:{' '}
              {lab.ssr === 'same'
                ? '두 번 그려도 같음'
                : lab.ssr === 'differs'
                  ? '두 번 그린 결과가 다름 (처음 화면에 무작위 값·시각을 쓰지 않았는지 확인)'
                  : lab.ssr}
            </span>
          )}
        </div>

        <div className="vl-stage">
          <iframe
            key={`${src}#${nonce}`}
            src={src}
            title={`${q.c} 미리보기`}
            style={{ width: q.w === '1100' ? '100%' : `${q.w}px`, height: Math.max(420, lab?.height ?? 760) }}
          />
        </div>
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
