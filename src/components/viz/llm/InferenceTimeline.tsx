import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useAutoStart } from '../shared/useStepper';
import {
  CACHED_SHARE,
  DEFAULTS,
  READ_TPS,
  generatedTokens,
  timeline,
  visibleTokens,
  type Params,
} from './inferenceTimelineModel';
import './InferenceTimeline.css';

/** 이보다 오래 걸리는 응답은 빨리 감아서 이 시간(초) 안에 보여 준다 */
const MAX_PLAY = 12;
/** 화면에 흘려보낼 글자 수: 토큰 하나를 두 글자쯤으로 친다 */
const CHARS_PER_TOKEN = 2;

const SENTENCES = [
  '스트리밍은 답을 더 빨리 만들어 주지 않습니다. ',
  '서버가 토큰을 만드는 속도는 그대로이고, 만든 것을 모아 두지 않고 바로 보내 줄 뿐입니다. ',
  '그래서 전체 시간은 같지만 첫 글자가 보이는 때가 앞당겨집니다. ',
  '사람은 기다린 시간 전체보다 아무 일도 일어나지 않는 시간을 더 길게 느낍니다. ',
  '답이 길수록 이 차이는 커집니다. ',
  '출력 토큰은 하나씩 차례로 만들어야 하므로 길이가 곧 시간입니다. ',
  '입력이 길면 읽는 시간이 늘어 첫 글자가 늦어집니다. ',
];

function sampleText(tokens: number): string {
  const length = tokens * CHARS_PER_TOKEN;
  let text = '';
  for (let i = 0; text.length < length; i++) text += SENTENCES[i % SENTENCES.length];
  return text.slice(0, length);
}

const num = (n: number) => n.toLocaleString('ko-KR');
const secs = (n: number) => `${n.toFixed(1)}초`;

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Props {
  autoPlay?: boolean;
}

export default function InferenceTimeline({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [params, setParams] = useState<Params>(DEFAULTS);
  const [rawElapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  // 한 번이라도 재생했으면, 값을 바꿀 때마다 처음부터 다시 보여 준다
  const started = useRef(false);

  const t = timeline(params);
  const elapsed = Math.min(rawElapsed, t.total);
  const done = elapsed >= t.total - 1e-9;
  const speed = Math.max(1, t.total / MAX_PLAY);

  const speedRef = useRef(speed);
  speedRef.current = speed;

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      // 탭이 가려졌다 돌아왔을 때 한꺼번에 건너뛰지 않게 한 번에 0.1초까지만 진행한다
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setElapsed((e) => e + dt * speedRef.current);
      raf = window.requestAnimationFrame(frame);
    };
    raf = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(raf);
  }, [playing]);

  // 끝까지 갔으면 멈춘다
  useEffect(() => {
    if (playing && done) setPlaying(false);
  }, [playing, done]);

  const play = () => {
    started.current = true;
    if (done) setElapsed(0);
    setPlaying(true);
  };

  useAutoStart(rootRef, play, autoPlay);

  const set = (patch: Partial<Params>) => {
    setParams((p) => ({ ...p, ...patch }));
    setElapsed(0);
    if (started.current && !reducedMotion()) setPlaying(true);
  };

  const text = useMemo(() => sampleText(params.output), [params.output]);
  const made = generatedTokens(params, elapsed);
  const shown = visibleTokens(params, elapsed);

  let phase: string;
  if (elapsed === 0 && !playing) phase = '재생을 누르면 요청을 보냅니다';
  else if (done) phase = '답이 끝났습니다';
  else if (elapsed < t.queue) phase = '대기열에서 차례를 기다리는 중';
  else if (elapsed < t.ttft) phase = `입력 ${num(params.input)}토큰을 읽는 중`;
  else phase = `출력을 만드는 중 · ${num(made)} / ${num(params.output)}토큰`;

  const seenAt = (t.firstSeen / t.total) * 100;

  return (
    <div className="viz it" ref={rootRef}>
      <div className="viz-toolbar it-toolbar">
        <label className="viz-field">
          입력 토큰
          <input
            className="viz-range"
            type="range"
            min={200}
            max={20000}
            step={200}
            value={params.input}
            onChange={(e) => set({ input: Number(e.target.value) })}
          />
          <output>{num(params.input)}</output>
        </label>
        <label className="viz-field">
          출력 토큰
          <input
            className="viz-range"
            type="range"
            min={50}
            max={2000}
            step={50}
            value={params.output}
            onChange={(e) => set({ output: Number(e.target.value) })}
          />
          <output>{num(params.output)}</output>
        </label>
        <label className="viz-field">
          초당 토큰 수
          <input
            className="viz-range"
            type="range"
            min={10}
            max={200}
            step={5}
            value={params.tps}
            onChange={(e) => set({ tps: Number(e.target.value) })}
          />
          <output>{params.tps}</output>
        </label>
        <label className="viz-field">
          대기 시간
          <input
            className="viz-range"
            type="range"
            min={0}
            max={5}
            step={0.1}
            value={params.queue}
            onChange={(e) => set({ queue: Number(e.target.value) })}
          />
          <output>{secs(params.queue)}</output>
        </label>
        <label className="it-check">
          <input type="checkbox" checked={params.streaming} onChange={(e) => set({ streaming: e.target.checked })} />
          스트리밍으로 받기
        </label>
        <label className="it-check">
          <input type="checkbox" checked={params.cache} onChange={(e) => set({ cache: e.target.checked })} />
          프롬프트 캐싱 (입력 앞부분 {CACHED_SHARE * 100}%를 재사용)
        </label>
      </div>

      <div
        className="viz-stage it-stage"
        role="img"
        aria-label={`요청 하나의 시간표. 대기 ${secs(t.queue)}, 입력 읽기 ${secs(t.read)}, 출력 생성 ${secs(t.generate)}. 첫 토큰까지 ${secs(
          t.ttft,
        )}, 전체 ${secs(t.total)}. 사용자는 ${secs(t.firstSeen)}에 첫 글자를 봅니다. 지금 ${secs(elapsed)} 지남, 화면에 보이는 토큰 ${num(
          shown,
        )}개.`}
      >
        <section>
          <h4>
            서버에서 일어나는 일 <b>{phase}</b>
          </h4>
          <div className="it-bar">
            <div className="it-bar__track">
              {t.queue > 0 && <span data-kind="queue" style={{ flexGrow: t.queue }} />}
              <span data-kind="read" style={{ flexGrow: t.read }} />
              <span data-kind="generate" style={{ flexGrow: t.generate }} />
            </div>
            <span className="it-bar__head" style={{ left: `${(elapsed / t.total) * 100}%` }} />
            <span className="it-bar__seen" data-side={seenAt > 50 ? 'left' : 'right'} style={{ left: `${seenAt}%` }}>
              <span>첫 글자가 보임 · {secs(t.firstSeen)}</span>
            </span>
          </div>
          <p className="it-bar__axis">
            <span>0초</span>
            <span>{secs(t.total)}</span>
          </p>
          <ul className="viz-legend">
            <li>
              <i style={{ '--swatch': 'var(--neutral-fill)' } as CSSProperties} />
              대기 {secs(t.queue)}
            </li>
            <li>
              <i style={{ '--swatch': 'var(--s7)' } as CSSProperties} />
              입력 읽기 {secs(t.read)}
            </li>
            <li>
              <i style={{ '--swatch': 'var(--s1)' } as CSSProperties} />
              출력 생성 {secs(t.generate)}
            </li>
          </ul>
        </section>

        <section>
          <h4>
            사용자 화면 <b>{secs(elapsed)}</b> 지남
            {speed > 1.001 && <span className="it-speed"> {speed.toFixed(1)}배 빠르게 재생 중</span>}
          </h4>
          <div className="it-screen" data-empty={shown === 0 || undefined}>
            {shown === 0 ? (
              <p className="it-screen__wait" data-active={(playing && !done) || undefined}>
                {elapsed === 0 && !playing ? '아직 아무것도 보내지 않았습니다' : '빈 화면 · 답을 기다리는 중'}
                <span aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              </p>
            ) : (
              <p className="it-screen__text">
                {text.slice(0, shown * CHARS_PER_TOKEN)}
                {!done && <span className="it-screen__caret" aria-hidden="true" />}
              </p>
            )}
          </div>
        </section>
      </div>

      <div className="viz-panel it-panel">
        <dl className="viz-readout">
          <div>
            <dt>첫 토큰까지의 시간</dt>
            <dd>{secs(t.ttft)}</dd>
          </div>
          <div>
            <dt>출력 생성</dt>
            <dd>{secs(t.generate)}</dd>
          </div>
          <div>
            <dt>전체 시간</dt>
            <dd>{secs(t.total)}</dd>
          </div>
          <div>
            <dt>빈 화면을 보는 시간</dt>
            <dd data-bad={!params.streaming || undefined}>{secs(t.firstSeen)}</dd>
          </div>
        </dl>
        <p className="it-formula">
          <span>전체 시간</span>{' '}
          <code>
            {secs(t.ttft)} + {num(params.output)} ÷ {params.tps} = {secs(t.total)}
          </code>
        </p>
        <p className="it-note">
          숫자는 모두 감을 잡기 위한 예시입니다. 입력은 1초에 {num(READ_TPS)}토큰씩 읽고, 캐싱을 켜면 재사용되는 부분은 열 배 빨리 지나간다고
          가정했습니다.
        </p>
      </div>

      <div className="viz-controls">
        <div className="viz-controls__buttons it-buttons">
          <button
            className="viz-btn viz-btn--primary"
            type="button"
            onClick={() => (playing ? setPlaying(false) : play())}
          >
            {playing ? '일시정지' : '재생'}
          </button>
          <button
            className="viz-btn"
            type="button"
            onClick={() => {
              started.current = true;
              setElapsed(0);
              setPlaying(true);
            }}
          >
            처음부터
          </button>
          <button
            className="viz-btn"
            type="button"
            onClick={() => {
              setParams(DEFAULTS);
              setPlaying(false);
              setElapsed(0);
            }}
          >
            기본 설정으로
          </button>
        </div>
      </div>
    </div>
  );
}
