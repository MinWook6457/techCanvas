/**
 * 그림 하나를 글 페이지와 같은 글꼴·색·폭으로 띄운다.
 *   frame.html?c=spring/ConnectionPoolSim&theme=dark&props={"size":8}
 *
 * 확인 결과는 window.__vizlab 에 담기고, 바깥(index.html)에도 postMessage 로 알린다.
 *   status: loading | ok | error
 *   errors: 화면에 나기까지 생긴 오류들
 *   ssr:    서버 렌더를 두 번 했을 때 결과가 같은지 (same | differs | error: …)
 */
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import '@fontsource-variable/jetbrains-mono';
import '../src/styles/global.css';
import '../src/styles/viz.css';
import './vizlab.css';

import { Component, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { COMPONENTS } from './registry';

interface LabState {
  id: string | null;
  status: 'loading' | 'ok' | 'error';
  errors: string[];
  ssr: string | null;
  height: number;
}

declare global {
  interface Window {
    __vizlab: LabState;
  }
}

const params = new URLSearchParams(location.search);
const id = params.get('c');
document.documentElement.dataset.theme = params.get('theme') === 'dark' ? 'dark' : 'light';

const state: LabState = { id, status: 'loading', errors: [], ssr: null, height: 0 };
window.__vizlab = state;

function report() {
  state.height = document.documentElement.scrollHeight;
  if (window.parent !== window) window.parent.postMessage({ type: 'vizlab', ...state }, '*');
  renderErrors();
}

function fail(message: string) {
  state.errors.push(message);
  state.status = 'error';
  report();
}

window.addEventListener('error', (e) => fail(e.error?.stack ?? e.message));
window.addEventListener('unhandledrejection', (e) => fail(String(e.reason?.stack ?? e.reason)));

const errorBox = document.createElement('pre');
errorBox.className = 'vizlab-errors';
errorBox.hidden = true;
document.body.prepend(errorBox);
function renderErrors() {
  errorBox.hidden = state.errors.length === 0;
  errorBox.textContent = state.errors.join('\n\n');
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    fail(`${error.stack ?? error.message}\n${info.componentStack ?? ''}`);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

async function main() {
  const root = createRoot(document.getElementById('root')!);
  const load = id ? COMPONENTS[id] : undefined;
  if (!load) {
    fail(id ? `그림을 찾지 못했습니다: ${id}` : '주소에 ?c=폴더/컴포넌트 를 적어 주세요.');
    return;
  }

  let props: Record<string, unknown> = {};
  try {
    props = JSON.parse(params.get('props') || '{}');
  } catch (e) {
    fail(`props 가 올바른 JSON 이 아닙니다: ${e}`);
  }

  const Viz: ComponentType<Record<string, unknown>> = (await load()).default;

  // Astro 는 그림을 서버에서 한 번 그린 뒤 브라우저에서 이어받는다. 두 번 그린 결과가 다르면 화면이 어긋날 수 있다.
  try {
    state.ssr = renderToString(<Viz {...props} />) === renderToString(<Viz {...props} />) ? 'same' : 'differs';
  } catch (e) {
    state.ssr = `error: ${e}`;
  }

  root.render(
    <main className="shell vizlab-shell">
      <div className="prose">
        <figure className="figure">
          <Boundary>
            <Viz {...props} />
          </Boundary>
        </figure>
      </div>
    </main>,
  );

  if (state.status === 'loading') state.status = 'ok';
  new ResizeObserver(report).observe(document.documentElement);
  report();
}

main().catch((e) => fail(String(e?.stack ?? e)));
