import { useRef, useState, type CSSProperties } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import {
  DROPS,
  KIND_NAME,
  RESOLVERS,
  RESOLVER_INFO,
  SCENARIOS,
  SCENARIO_ORDER,
  STATIONS,
  STOPS,
  STOP_NAME,
  isStop,
  trackAt,
  type Place,
  type Resolver,
  type ScenarioId,
  type Shape,
  type StationId,
  type Stop,
} from './dispatchModel';
import './DispatcherInternals.css';

/* ---- 그림 안의 자리 ---- */
const W = 760;
const H = 292;
/** 본선의 높이 */
const TY = 152;
/** 예외가 모이는 길 */
const CY = 188;
/** 예외 처리기 칸의 가운데 */
const RY = 236;
/** 처리기에서 응답으로 나가는 길 */
const EY = 272;

const STOP_X: Record<Stop, number> = {
  in: 30,
  find: 119,
  pick: 224,
  read: 284,
  valid: 344,
  call: 449,
  nego: 560,
  write: 620,
  out: 716,
};

const BOX: Record<StationId, { x: number; w: number }> = {
  mapping: { x: 64, w: 110 },
  args: { x: 190, w: 188 },
  invoke: { x: 392, w: 114 },
  ret: { x: 520, w: 140 },
};
const BOX_Y = 58;
const BOX_H = 74;

/** DispatcherServlet 전체와, 그 안에서 HandlerAdapter 가 맡는 구간 */
const REGION = { x: 54, y: 8, w: 624, h: 276 };
const ADAPTER = { x: 182, y: 34, w: 486, h: 136 };

/** 예외가 사슬로 들어가는 세로 길 */
const ENTRY_X = 190;
const CELL_X: Record<Resolver, number> = { handler: 204, status: 356, standard: 508 };
const CELL_W = 142;
const CELL_Y = 214;
const CELL_H = 44;
const cellMid = (id: Resolver) => CELL_X[id] + CELL_W / 2;

const position = (place: Place): [number, number] => (isStop(place) ? [STOP_X[place], TY] : [CELL_X[place], RY]);

function ShapeCard({ role, shape }: { role: string; shape: Shape }) {
  return (
    <div className="ds-card" data-kind={shape.kind}>
      <p className="ds-card__head">
        <span className="ds-card__role">{role}</span>
        <span className="ds-card__kind">{KIND_NAME[shape.kind]}</span>
        <span className="ds-card__label">{shape.label}</span>
      </p>
      <div className="ds-card__lines">
        {shape.lines.map((line, i) => (
          <span key={i} data-mark={line.mark}>
            {line.text || ' '}
          </span>
        ))}
      </div>
    </div>
  );
}

interface Props {
  /** 처음 보여 줄 시나리오 */
  scenario?: ScenarioId;
  autoPlay?: boolean;
}

export default function DispatcherInternals({ scenario: initial = 'ok', autoPlay = true }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [id, setId] = useState<ScenarioId>(initial);
  const scenario = SCENARIOS[id];
  const stepper = useStepper(scenario.frames.length, { interval: 4400 });
  useAutoStart(rootRef, stepper.restart, autoPlay);

  const frame = scenario.frames[stepper.step]!;
  const track = trackAt(scenario, stepper.step);
  const onChain = !isStop(frame.at);
  const [tokenX, tokenY] = position(frame.at);
  const errorResponse = track.done && scenario.status >= 400;
  const tone = frame.failed || onChain || errorResponse ? 'error' : track.done ? 'ok' : 'go';

  const choose = (next: ScenarioId) => {
    setId(next);
    stepper.restart();
  };

  const stationState = (stops: Stop[]) => {
    if (track.failedAt && stops.includes(track.failedAt)) return 'fail';
    if (!track.dropped && isStop(frame.at) && stops.includes(frame.at)) return 'now';
    return STOPS.indexOf(stops[0]!) <= track.reached ? 'seen' : 'idle';
  };
  const stopState = (stop: Stop) => {
    if (track.failedAt === stop) return 'fail';
    // 예외 길을 돌아서 닿은 응답도 지나간 것으로 친다
    if (stop === 'out' && track.done) return 'seen';
    return STOPS.indexOf(stop) <= track.reached ? 'seen' : 'idle';
  };
  const cellState = (index: number) => {
    if (!track.dropped || track.chain < 0) return 'idle';
    if (index < track.chain) return 'passed';
    return index === track.chain ? 'resolved' : 'idle';
  };

  const bendX = scenario.bend ? STOP_X[scenario.bend] : 0;
  const resolvedBy = scenario.resolvedBy;

  return (
    <div className="viz ds" ref={rootRef}>
      <div className="viz-toolbar">
        <div className="viz-seg" role="group" aria-label="보낼 요청">
          {SCENARIO_ORDER.map((key) => (
            <button key={key} type="button" aria-pressed={id === key} onClick={() => choose(key)}>
              {SCENARIOS[key].label}
            </button>
          ))}
        </div>
        <p className="ds-twist">{scenario.twist}</p>
      </div>

      <div className="viz-stage viz-stage--scroll">
        <svg
          className="ds-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`DispatcherServlet 안의 처리 단계. 본선에 메서드 찾기, 인자 채우기(고르기, 읽기, 검증), 메서드 호출, 반환값 처리(형식, 쓰기)가 차례로 놓여 있고 그 아래에 예외 처리기 세 칸이 있다. 보낸 요청: ${scenario.label}. 현재 단계: ${frame.chip}, ${frame.title}.${track.done ? ` 응답 상태 ${scenario.status}.` : ''}`}
        >
          {/* 바깥 테두리: DispatcherServlet, 그 안의 HandlerAdapter */}
          <rect className="ds-region" x={REGION.x} y={REGION.y} width={REGION.w} height={REGION.h} rx="16" />
          <text className="ds-region__name" x={REGION.x + 12} y={REGION.y + 18}>
            DispatcherServlet.doDispatch()
          </text>
          <rect className="ds-region ds-region--inner" x={ADAPTER.x} y={ADAPTER.y} width={ADAPTER.w} height={ADAPTER.h} rx="12" />
          <text className="ds-region__name" x={ADAPTER.x + 12} y={ADAPTER.y + 16}>
            HandlerAdapter.handle()
          </text>

          {/* 본선 */}
          <line className="ds-rail" x1={STOP_X.in} y1={TY} x2={STOP_X.out} y2={TY} />
          {STOPS.slice(1).map((stop, i) => (
            <line
              key={stop}
              className="ds-rail ds-rail--on"
              data-on={track.reached >= i + 1 || undefined}
              x1={STOP_X[STOPS[i]!]}
              y1={TY}
              x2={STOP_X[stop]}
              y2={TY}
            />
          ))}

          {/* 갈림길: 단계마다 아래로 떨어지는 길과 이름표 */}
          {DROPS.map((drop) => {
            const x = STOP_X[drop.stop];
            const on = track.dropped && scenario.bend === drop.stop;
            return (
              <g key={drop.stop} className="ds-drop" data-on={on || undefined}>
                <line x1={x} y1={TY + 8} x2={x} y2={CY} />
                <text x={x + 6} y={CY - 5}>
                  {drop.label}
                </text>
              </g>
            );
          })}

          {/* 예외가 모여 사슬로 들어가는 길 */}
          <path className="ds-side" d={`M${STOP_X.nego} ${CY} H${ENTRY_X} V${RY} H${CELL_X.handler}`} />
          {track.dropped && scenario.bend && (
            <path className="ds-side ds-side--on" d={`M${bendX} ${TY} V${CY} H${ENTRY_X} V${RY} H${CELL_X.handler}`} />
          )}
          <path className="ds-arrow" data-on={track.dropped || undefined} d={`M${CELL_X.handler - 7} ${RY - 4} l6 4 l-6 4`} />

          {/* 사슬의 칸과 칸 사이 */}
          {RESOLVERS.slice(1).map((resolver, i) => (
            <line
              key={resolver}
              className="ds-side"
              data-on={(track.dropped && track.chain > i) || undefined}
              x1={CELL_X[RESOLVERS[i]!] + CELL_W}
              y1={RY}
              x2={CELL_X[resolver]}
              y2={RY}
            />
          ))}

          {/* 처리기에서 응답으로 나가는 길 */}
          {RESOLVERS.map((resolver) => (
            <line key={resolver} className="ds-side" x1={cellMid(resolver)} y1={CELL_Y + CELL_H} x2={cellMid(resolver)} y2={EY} />
          ))}
          <path className="ds-side" d={`M${cellMid('handler')} ${EY} H${STOP_X.out} V${TY + 9}`} />
          {track.exited && resolvedBy && (
            <path className="ds-side ds-side--on" d={`M${cellMid(resolvedBy)} ${CELL_Y + CELL_H} V${EY} H${STOP_X.out} V${TY + 9}`} />
          )}
          <path className="ds-arrow" data-on={track.exited || undefined} d={`M${STOP_X.out - 4} ${TY + 17} l4 -6 l4 6`} />

          {/* 본선 위의 네 가지 일 */}
          {STATIONS.map((station) => {
            const box = BOX[station.id];
            return (
              <g key={station.id} className="ds-box" data-state={stationState(station.stops)}>
                <rect x={box.x} y={BOX_Y} width={box.w} height={BOX_H} rx="12" />
                <text className="ds-box__title" x={box.x + 10} y={BOX_Y + 22}>
                  {station.title}
                </text>
                <text className="ds-box__code" x={box.x + 10} y={BOX_Y + 40}>
                  {station.code}
                </text>
                {station.stops.map((stop) => (
                  <g key={stop}>
                    <text className="ds-box__stop" x={STOP_X[stop]} y={BOX_Y + BOX_H - 10} textAnchor="middle">
                      {STOP_NAME[stop]}
                    </text>
                    <line className="ds-stem" x1={STOP_X[stop]} y1={BOX_Y + BOX_H} x2={STOP_X[stop]} y2={TY - 7} />
                  </g>
                ))}
              </g>
            );
          })}

          {/* 정거장 */}
          {STOPS.map((stop) => {
            const state = stopState(stop);
            return (
              <g key={stop} className="ds-stop" data-state={state} transform={`translate(${STOP_X[stop]} ${TY})`}>
                <circle r={state === 'fail' ? 8 : 5.5} />
                {state === 'fail' && <path d="M-3 -3 L3 3 M3 -3 L-3 3" />}
              </g>
            );
          })}
          <text className="ds-end" x={STOP_X.in} y={TY - 18} textAnchor="middle">
            {STOP_NAME.in}
          </text>
          <text className="ds-end" x={STOP_X.out} y={TY - 18} textAnchor="middle">
            {STOP_NAME.out}
          </text>
          {track.done && (
            <text className="ds-status" data-tone={errorResponse ? 'error' : 'ok'} x={STOP_X.out} y={TY - 36} textAnchor="middle">
              {scenario.status}
            </text>
          )}

          {/* 예외 처리기 사슬 */}
          <text className="ds-note ds-note--strong" x={REGION.x + 12} y={RY - 4}>
            예외가 나면
          </text>
          <text className="ds-note" x={REGION.x + 12} y={RY + 12}>
            한곳으로 모인다
          </text>
          <text className="ds-note" x={CELL_X.handler} y={CELL_Y - 7}>
            <tspan className="ds-note__code">HandlerExceptionResolver</tspan> 사슬: 앞에서부터 차례로 묻는다
          </text>
          {RESOLVERS.map((resolver, i) => {
            const info = RESOLVER_INFO[resolver];
            return (
              <g key={resolver} className="ds-cell" data-state={cellState(i)}>
                <rect x={CELL_X[resolver]} y={CELL_Y} width={CELL_W} height={CELL_H} rx="10" />
                <text className="ds-cell__title" x={CELL_X[resolver] + 16} y={CELL_Y + 19}>
                  {i + 1}. {info.title}
                </text>
                <text className="ds-cell__note" x={CELL_X[resolver] + 16} y={CELL_Y + 35}>
                  {info.note}
                </text>
              </g>
            );
          })}

          {/* 지금 요청이 있는 자리 */}
          <g className="ds-token" data-tone={tone} style={{ transform: `translate(${tokenX}px, ${tokenY}px)` } as CSSProperties}>
            <circle r="10" />
            {tone === 'error' ? (
              <path d="M0 -5 V1 M0 4.6 V5" />
            ) : tone === 'ok' ? (
              <path d="M-4 0 L-1 3.2 L4.2 -3" />
            ) : (
              <path d="M-3 -4 L3 0 L-3 4" />
            )}
          </g>
        </svg>
      </div>

      {/* key 를 바꿔 장면마다 카드가 새로 나타나게 한다 */}
      <div
        key={`${id}-${stepper.step}`}
        className="ds-shapes"
        data-single={frame.from ? undefined : ''}
        role="group"
        aria-label="이 단계에 들어간 것과 나온 것"
      >
        {frame.from && <ShapeCard role="들어간 것" shape={frame.from} />}
        {frame.from && (
          <span className="ds-shapes__arrow" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 12h15M13 6l6 6-6 6" />
            </svg>
          </span>
        )}
        <ShapeCard role={frame.from ? '나온 것' : '지금 모양'} shape={frame.to} />
      </div>

      <div className="viz-panel viz-step" aria-live={stepper.playing ? 'off' : 'polite'}>
        <div className="viz-step__head">
          <span className="viz-chip" data-tone={frame.failed ? 'error' : undefined}>
            {frame.chip}
          </span>
          <p className="viz-step__title">{frame.title}</p>
        </div>
        <p className="viz-step__body">{frame.body}</p>
      </div>

      <StepControls stepper={stepper} labels={scenario.frames.map((f) => f.title)} />
    </div>
  );
}
