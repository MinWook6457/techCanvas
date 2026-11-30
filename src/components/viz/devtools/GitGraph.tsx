import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import { COMMITS, ENDINGS, FORK_SCENE, scenesFor, type BranchName, type Ending } from './gitStory';
import './GitGraph.css';

const W = 720;
const H = 322;
const R = 18;
/** 이름표가 커밋에서 떨어진 거리. main 은 위쪽, feature 는 아래쪽에 붙는다. */
const TAG_GAP = 46;
const SIDE: Record<BranchName, 1 | -1> = { main: -1, feature: 1 };

/** 두 커밋의 원 테두리 사이를 잇는 선 */
function between(from: string, to: string) {
  const a = COMMITS[from]!;
  const b = COMMITS[to]!;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  return { x1: a.x + ux * (R + 3), y1: a.y + uy * (R + 3), x2: b.x - ux * (R + 3), y2: b.y - uy * (R + 3) };
}

const move = (x: number, y: number) => ({ transform: `translate(${x}px, ${y}px)` }) as CSSProperties;

interface Props {
  autoPlay?: boolean;
}

export default function GitGraph({ autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [ending, setEnding] = useState<Ending>('merge');
  // 처음 한 번은 머지를 끝까지 보여 준 뒤 저절로 리베이스로 넘어간다
  const [touring, setTouring] = useState(false);

  const scenes = useMemo(() => scenesFor(ending), [ending]);
  const stepper = useStepper(scenes.length, { interval: 4400 });
  useAutoStart(
    rootRef,
    () => {
      setTouring(true);
      stepper.restart();
    },
    autoPlay,
  );

  const scene = scenes[stepper.step]!;
  const finished = stepper.atEnd && !stepper.playing;

  useEffect(() => {
    if (!touring || !finished) return;
    if (ending === 'rebase') {
      setTouring(false);
      return;
    }
    const id = window.setTimeout(() => {
      setEnding('rebase');
      stepper.playFrom(FORK_SCENE);
    }, 2400);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touring, finished, ending]);

  const choose = (next: Ending) => {
    setTouring(false);
    setEnding(next);
    stepper.playFrom(FORK_SCENE);
  };

  const orphans = new Set(scene.orphans ?? []);
  const visible = scene.commits.map((id) => COMMITS[id]!);
  const head = COMMITS[scene.branches[scene.head]!]!;

  return (
    <div className="viz gg" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="합치는 방법">
          {(Object.keys(ENDINGS) as Ending[]).map((id) => (
            <button key={id} type="button" aria-pressed={ending === id} onClick={() => choose(id)}>
              {ENDINGS[id].label}
            </button>
          ))}
        </div>
        <ul className="viz-legend" aria-label="커밋 색의 뜻">
          <li>
            <i style={{ '--swatch': 'var(--s1)' } as CSSProperties} />
            main에서 만든 커밋
          </li>
          <li>
            <i style={{ '--swatch': 'var(--s2)' } as CSSProperties} />
            feature에서 만든 커밋
          </li>
          <li>
            <i style={{ '--swatch': 'var(--s3)' } as CSSProperties} />
            머지 커밋
          </li>
        </ul>
      </div>

      <div className="viz-stage viz-stage--scroll">
        <svg
          className="gg-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`커밋 그래프. ${scene.title}. 보이는 커밋: ${scene.commits.join(', ')}.`}
        >
          {visible.flatMap((commit) =>
            commit.parents.map((parent) => (
              <line
                key={`${parent}-${commit.id}`}
                className="gg-edge"
                data-orphan={orphans.has(commit.id) || orphans.has(parent) ? true : undefined}
                {...between(parent, commit.id)}
              />
            )),
          )}

          {visible.map((commit) => (
            <g
              key={commit.id}
              className="gg-commit"
              data-tone={commit.tone}
              data-orphan={orphans.has(commit.id) || undefined}
              transform={`translate(${commit.x} ${commit.y})`}
            >
              <circle r={R} />
              <text textAnchor="middle" dominantBaseline="central">
                {commit.id}
              </text>
            </g>
          ))}

          {(Object.keys(scene.branches) as BranchName[]).map((name) => {
            const at = COMMITS[scene.branches[name]!]!;
            return (
              <g key={name} className="gg-tag" data-branch={name} style={move(at.x, at.y + SIDE[name] * TAG_GAP)}>
                <path d={SIDE[name] < 0 ? 'M-6 11 L0 19 L6 11 Z' : 'M-6 -11 L0 -19 L6 -11 Z'} />
                <rect x="-34" y="-12" width="68" height="24" rx="7" />
                <text textAnchor="middle" dominantBaseline="central">
                  {name}
                </text>
              </g>
            );
          })}

          <g className="gg-head" style={move(head.x, head.y + SIDE[scene.head] * (TAG_GAP + 27))}>
            <rect x="-26" y="-10" width="52" height="20" rx="10" />
            <text textAnchor="middle" dominantBaseline="central">
              HEAD
            </text>
          </g>
        </svg>
      </div>

      <div className="viz-panel viz-step" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step__head">
          <code className="gg-command">$ {scene.command}</code>
        </div>
        <p className="viz-step__title">{scene.title}</p>
        <p className="viz-step__body">{scene.body}</p>
      </div>

      <StepControls stepper={stepper} labels={scenes.map((s) => s.title)} />
    </div>
  );
}
