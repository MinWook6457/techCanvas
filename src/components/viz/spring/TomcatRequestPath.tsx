import { useRef, useState, type CSSProperties } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import { BOX_NAME, SETUPS, STAGES, type Box, type Setup, type UrlPart } from './tomcatPath';
import './TomcatRequestPath.css';

const W = 760;
const H = 366;
/** 요청이 지나가는 가로선의 높이 */
const LINE_Y = 232;

/** 겹겹이 들어 있는 상자들. 바깥 것부터. */
const SHELLS: { id: Box; x: number; y: number; w: number; h: number }[] = [
  { id: 'engine', x: 176, y: 26, w: 568, h: 326 },
  { id: 'host', x: 208, y: 70, w: 522, h: 268 },
  { id: 'context', x: 240, y: 114, w: 476, h: 210 },
  { id: 'wrapper', x: 272, y: 158, w: 430, h: 152 },
];
const CONNECTOR = { x: 24, y: 172, w: 126, h: 120 };
const INNER: { id: Box; x: number; w: number }[] = [
  { id: 'dispatcher', x: 304, w: 180 },
  { id: 'controller', x: 512, w: 176 },
];
const INNER_Y = 198;
const INNER_H = 68;

/** 요청이 각 상자에서 멈추는 자리 (가로 좌표) */
const STOP: Record<Box, number> = {
  connector: 87,
  engine: 192,
  host: 224,
  context: 256,
  wrapper: 288,
  dispatcher: 324,
  controller: 532,
};
const ORDER: Box[] = ['connector', 'engine', 'host', 'context', 'wrapper', 'dispatcher', 'controller'];
const URL_PARTS: UrlPart[] = ['scheme', 'host', 'port', 'context', 'rest'];

interface Props {
  /** 처음 보여 줄 구성 */
  setup?: Setup;
  autoPlay?: boolean;
}

export default function TomcatRequestPath({ setup: initial = 'war', autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [setup, setSetup] = useState<Setup>(initial);
  const stepper = useStepper(STAGES.length, { interval: 4600 });
  useAutoStart(rootRef, stepper.restart, autoPlay);

  const info = SETUPS[setup];
  const stage = STAGES[stepper.step]!;
  const reads = new Set(stage.reads);

  // 지금까지 들어간 가장 깊은 곳. 응답이 돌아가는 중이면 끝까지 갔다 온 것이다.
  const deepest = stage.returning ? ORDER.length - 1 : stage.at ? ORDER.indexOf(stage.at) : -1;
  const visited = new Set(ORDER.slice(0, deepest + 1));
  const tokenX = stage.at ? STOP[stage.at] : -24;
  const state = (id: Box) => (stage.at === id && !stage.returning ? 'now' : visited.has(id) ? 'seen' : 'idle');

  return (
    <div className="viz tp" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="서버 구성">
          {(Object.keys(SETUPS) as Setup[]).map((id) => (
            <button key={id} type="button" aria-pressed={setup === id} onClick={() => setSetup(id)}>
              {SETUPS[id].label}
            </button>
          ))}
        </div>
        <p className="tp-url" aria-label={`요청 주소 ${URL_PARTS.map((p) => info.url[p]).join('')}`}>
          {URL_PARTS.filter((part) => info.url[part]).map((part) => (
            <span key={part} data-part={part} data-on={reads.has(part) || undefined}>
              {info.url[part]}
            </span>
          ))}
        </p>
      </div>

      <div className="viz-stage viz-stage--scroll">
        <svg
          className="tp-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`Tomcat의 구조: Connector 옆에 Engine, 그 안에 Host, Context, Wrapper가 차례로 들어 있고 가장 안쪽에 DispatcherServlet과 컨트롤러가 있다. 현재 단계: ${stage.title}`}
        >
          <g className="tp-box" data-state={state('connector')}>
            <rect x={CONNECTOR.x} y={CONNECTOR.y} width={CONNECTOR.w} height={CONNECTOR.h} rx="14" />
            <text className="tp-box__name" x={CONNECTOR.x + CONNECTOR.w / 2} y={CONNECTOR.y + 26} textAnchor="middle">
              {BOX_NAME.connector}
            </text>
            <text className="tp-box__detail" x={CONNECTOR.x + CONNECTOR.w / 2} y={CONNECTOR.y + CONNECTOR.h - 16} textAnchor="middle">
              {info.detail.connector}
            </text>
          </g>

          {SHELLS.map((box) => (
            <g key={box.id} className="tp-box" data-state={state(box.id)}>
              <rect x={box.x} y={box.y} width={box.w} height={box.h} rx="16" />
              <text className="tp-box__name" x={box.x + 16} y={box.y + 26}>
                {BOX_NAME[box.id]}
              </text>
              <text className="tp-box__detail" x={box.x + box.w - 16} y={box.y + 26} textAnchor="end">
                {info.detail[box.id]}
              </text>
            </g>
          ))}

          {INNER.map((box) => (
            <g key={box.id} className="tp-box tp-box--spring" data-state={state(box.id)}>
              <rect x={box.x} y={INNER_Y} width={box.w} height={INNER_H} rx="12" />
              <text className="tp-box__name" x={box.x + 40} y={INNER_Y + 22}>
                {BOX_NAME[box.id]}
              </text>
              <text className="tp-box__detail" x={box.x + 40} y={INNER_Y + 57}>
                {info.detail[box.id]}
              </text>
            </g>
          ))}

          {/* 지나온 길과, 지금 요청이 있는 자리 */}
          {deepest >= 0 && (
            <rect
              className="tp-trail"
              data-returning={stage.returning || undefined}
              x={-10}
              y={LINE_Y - 1.5}
              height="3"
              rx="1.5"
              style={{ width: `${STOP[ORDER[deepest]!] + 10}px` } as CSSProperties}
            />
          )}
          <g className="tp-token" style={{ transform: `translate(${tokenX}px, ${LINE_Y}px)` } as CSSProperties}>
            <circle r="10" data-returning={stage.returning || undefined} />
            <path d={stage.returning ? 'M3 -4 L-3 0 L3 4' : 'M-3 -4 L3 0 L-3 4'} />
          </g>
        </svg>
      </div>

      <div className="viz-panel viz-step" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step__head">
          <span className="viz-chip">{stage.chip}</span>
          <p className="viz-step__title">{stage.title}</p>
        </div>
        <p className="viz-step__body">{stage.body[setup]}</p>
      </div>

      <StepControls stepper={stepper} labels={STAGES.map((s) => s.title)} />
    </div>
  );
}
