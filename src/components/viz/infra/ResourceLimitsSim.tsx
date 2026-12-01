import { useId, useMemo, useRef, useState } from 'react';
import StepControls from '../shared/StepControls';
import { useAutoStart, useStepper } from '../shared/useStepper';
import {
  BASE_LATENCY,
  B_CPU_REQ,
  B_MEM_REQ,
  CFS_PERIOD,
  CPU_LIMIT_OPTIONS,
  CPU_REQ_OPTIONS,
  DT,
  DURATION,
  EVICT_AVAILABLE,
  FRAMES,
  MEM_LIMIT_OPTIONS,
  MEM_REQ_OPTIONS,
  NODE_CPU,
  NODE_MEM,
  SURGE_FROM,
  SURGE_TO,
  cfsPeriod,
  cpuFrames,
  fits,
  fmtCores,
  fmtCpu,
  fmtMem,
  memFrames,
  qosClass,
  type Limit,
  type Settings,
} from './resourceModel';
import './ResourceLimitsSim.css';

type View = 'cpu' | 'mem';

const X0 = 52;
const PX = 19.5; // 1초당 픽셀
const TOP = 40;
const BOT = 176;
const LT = 212;
const LB = 272;
const MAX_CPU = NODE_CPU;
const MAX_MEM = 2560;
const MAX_LAT = 140;
const GW = 176; // 오른쪽 막대 폭
const x = (t: number) => X0 + t * PX;
const yCpu = (v: number) => BOT - (Math.min(v, MAX_CPU) / MAX_CPU) * (BOT - TOP);
const yMem = (v: number) => BOT - (Math.min(v, MAX_MEM) / MAX_MEM) * (BOT - TOP);
const yLat = (v: number) => LB - (Math.min(v, MAX_LAT) / MAX_LAT) * (LB - LT);
const r0 = (v: number) => Math.round(v);

function nextLimit(req: number, options: readonly Limit[], cur: Limit): Limit {
  if (cur === null || cur >= req) return cur;
  return options.find((o) => o !== null && o >= req) ?? null;
}

function linePath(pts: [number, number][]): string {
  return pts.map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ');
}

interface Props {
  autoPlay?: boolean;
  initialView?: View;
}

export default function ResourceLimitsSim({ autoPlay = true, initialView = 'cpu' }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hatchId = `rq-hatch-${useId().replace(/:/g, '')}`;
  const [view, setView] = useState<View>(initialView);
  const [s, setS] = useState<Settings>({ cpuReq: 500, cpuLimit: 500, memReq: 512, memLimit: 1024 });
  const stepper = useStepper(FRAMES, { interval: DT * 1000 });
  useAutoStart(rootRef, () => stepper.playFrom(0), autoPlay);

  const cpu = useMemo(() => cpuFrames(s), [s]);
  const mem = useMemo(() => memFrames(s), [s]);
  const fit = fits(s);
  const pending = !fit.cpu || !fit.mem;
  const step = Math.min(stepper.step, FRAMES - 1);
  const t = Math.min(DURATION, step * DT);
  const cf = cpu[step]!;
  const mf = mem[step]!;
  const qos = qosClass(s);

  const setCpuReq = (v: number) => setS((p) => ({ ...p, cpuReq: v, cpuLimit: nextLimit(v, CPU_LIMIT_OPTIONS, p.cpuLimit) }));
  const setMemReq = (v: number) => setS((p) => ({ ...p, memReq: v, memLimit: nextLimit(v, MEM_LIMIT_OPTIONS, p.memLimit) }));

  // CPU 요약
  const shown = cpu.slice(0, step + 1);
  const throttledSec = shown.filter((f) => f.throttle > 0).length * DT;
  const maxLat = Math.max(...shown.map((f) => f.latency));
  const period = cfsPeriod(cf, s.cpuLimit);

  // 메모리 요약
  const memShown = mem.slice(0, step + 1);
  const lastEvent = [...memShown].reverse().find((f) => f.event);

  const note = pending
    ? {
        title: '노드에 자리가 없어 Pending',
        body: `api의 CPU requests ${fmtCpu(s.cpuReq)}와 batch의 ${fmtCpu(B_CPU_REQ)}를 더하면 노드의 ${fmtCpu(NODE_CPU)}코어를 넘습니다. 실제로 쓰는 양이 아무리 적어도 스케줄러는 requests 합으로 판단하므로 이 노드에 파드를 놓지 않습니다. 다른 노드가 없으면 파드는 Pending으로 남습니다.`,
      }
    : view === 'cpu'
      ? cpuNote()
      : memNote();

  function cpuNote(): { title: string; body: string } {
    if (t < SURGE_FROM) {
      return {
        title: '평소: requests는 예약일 뿐',
        body: `api는 지금 ${r0(cf.useA)}m 남짓만 씁니다. requests ${fmtCpu(s.cpuReq)}는 스케줄러가 노드에 잡아 둔 자리이고 실제 사용량을 정하지 않습니다. ${SURGE_FROM}초부터 요청이 몰립니다.`,
      };
    }
    if (t <= SURGE_TO && cf.throttle > 0) {
      return {
        title: `limit ${fmtCpu(s.cpuLimit)}에 닿아 스로틀링`,
        body: `api는 ${r0(cf.demandA)}m를 쓰고 싶지만 limit에서 잘립니다. ${CFS_PERIOD}ms 주기마다 쿼터 ${r0(period.quota ?? 0)}ms를 ${r0(period.run)}ms 만에 다 쓰고 남은 ${r0(period.stop)}ms는 멈춰 있습니다. 노드에 빈 CPU가 있어도 마찬가지입니다. 요청 하나 처리 시간이 ${BASE_LATENCY}ms에서 ${r0(cf.latency)}ms로 늘었습니다.`,
      };
    }
    if (t <= SURGE_TO && cf.contended) {
      return {
        title: '노드 CPU가 모자라 requests 비율로 나눔',
        body: `batch도 CPU를 원해서 노드 ${fmtCpu(NODE_CPU)}코어가 모자랍니다. 커널은 requests 비율(api ${fmtCpu(s.cpuReq)} 대 batch ${fmtCpu(B_CPU_REQ)})로 나눠 api에 ${r0(cf.useA)}m를 줍니다. 스로틀링은 아니지만 처리 시간이 ${r0(cf.latency)}ms로 늘었습니다. api의 requests를 올려 보세요.`,
      };
    }
    if (t <= SURGE_TO) {
      return {
        title: '남는 CPU를 가져다 씀',
        body: `limit이 ${s.cpuLimit === null ? '없어서' : '넉넉해서'} api는 requests ${fmtCpu(s.cpuReq)}보다 많은 ${r0(cf.useA)}m를 씁니다. 노드에 남는 CPU가 있는 동안은 처리 시간이 ${r0(cf.latency)}ms로 거의 그대로입니다. ${t < 9 ? '9초부터 batch가 CPU를 많이 쓰기 시작합니다.' : ''}`,
      };
    }
    return {
      title: '몰림이 끝난 뒤',
      body: `지금까지 스로틀링된 시간은 ${throttledSec.toFixed(1)}초, 가장 느릴 때 처리 시간은 ${r0(maxLat)}ms였습니다. limit과 requests를 바꿔 가며 다시 재생해 보세요. 평균 사용량만 보면 limit보다 한참 아래인데도 스로틀링이 걸릴 수 있습니다.`,
    };
  }

  function memNote(): { title: string; body: string } {
    if (mf.state === 'evicted') {
      return {
        title: '노드 메모리 압박으로 축출',
        body: `limit이 없으니 api가 노드 메모리를 계속 가져갔습니다. 노드에 남은 메모리가 ${EVICT_AVAILABLE}Mi 아래로 내려가자 kubelet이 파드를 축출했습니다. 사용량이 requests를 넘은 파드가 먼저 대상이 되므로 requests 안에서 쓰던 batch는 남고 api가 쫓겨납니다.`,
      };
    }
    if (lastEvent?.event === 'oom' && t - lastEvent.t < 3) {
      return {
        title: `limit ${fmtMem(s.memLimit)}에 닿아 OOMKilled`,
        body: `커널이 컨테이너의 프로세스를 죽였고 kubelet이 컨테이너를 다시 띄웁니다. 재시작 횟수가 ${mf.restarts}이 되고 메모리는 처음부터 다시 쌓입니다. CPU처럼 덜 주고 기다리게 할 수가 없어서 메모리는 넘는 순간 죽습니다.`,
      };
    }
    if (s.memLimit === null) {
      return {
        title: 'limit이 없으면 노드의 남는 메모리까지',
        body: `api는 지금 ${fmtMem(r0(mf.memA))}를 씁니다. requests ${fmtMem(s.memReq)}를 넘어도 막는 것이 없고 노드 전체 메모리가 바닥나기 전까지 계속 늘어납니다.`,
      };
    }
    return {
      title: '요청을 받을수록 메모리가 는다',
      body: `이 api는 처리한 요청만큼 캐시가 커지고 비우지 않는다고 가정했습니다. 지금 ${fmtMem(r0(mf.memA))}이고 limit은 ${fmtMem(s.memLimit)}입니다. requests ${fmtMem(s.memReq)}는 스케줄링 기준이라 넘어도 아무 일이 없습니다.`,
    };
  }

  const cpuArea =
    linePath(shown.map((f) => [x(f.t), yCpu(f.useA)])) + ` L${x(t).toFixed(1)} ${BOT} L${X0} ${BOT} Z`;
  const demandLine = linePath(shown.map((f) => [x(f.t), yCpu(f.demandA)]));
  const latLine = linePath(shown.map((f) => [x(f.t), yLat(f.latency)]));
  const memArea = linePath(memShown.map((f) => [x(f.t), yMem(f.memA)])) + ` L${x(t).toFixed(1)} ${BOT} L${X0} ${BOT} Z`;

  const reqLine = view === 'cpu' ? yCpu(s.cpuReq) : yMem(s.memReq);
  const limLine = view === 'cpu' ? (s.cpuLimit === null ? null : yCpu(s.cpuLimit)) : s.memLimit === null ? null : yMem(s.memLimit);
  const fmt = view === 'cpu' ? fmtCpu : fmtMem;
  const fmtNode = (v: number) => (view === 'cpu' ? fmtCores(v) : fmtMem(r0(v)));

  // 오른쪽 노드 막대
  const cap = view === 'cpu' ? NODE_CPU : NODE_MEM;
  const reqA = view === 'cpu' ? s.cpuReq : s.memReq;
  const reqB = view === 'cpu' ? B_CPU_REQ : B_MEM_REQ;
  const useA = pending ? 0 : view === 'cpu' ? cf.useA : mf.memA;
  const useB = view === 'cpu' ? cf.useB : mf.memB;
  const gw = (v: number) => (Math.max(0, v) / cap) * GW;

  const aria = pending
    ? '노드에 requests 자리가 없어 api 파드가 Pending 상태입니다.'
    : view === 'cpu'
      ? `CPU 보기. ${t.toFixed(1)}초. api가 원하는 CPU ${r0(cf.demandA)}m, 실제 ${r0(cf.useA)}m, limit ${fmtCpu(s.cpuLimit)}, requests ${fmtCpu(s.cpuReq)}. 요청 처리 시간 ${r0(cf.latency)}ms.${cf.throttle > 0 ? ` 스로틀링 중, 주기마다 ${r0(period.stop)}ms 멈춤.` : ''}`
      : `메모리 보기. ${t.toFixed(1)}초. api 메모리 ${r0(mf.memA)}Mi, limit ${fmtMem(s.memLimit)}, 재시작 ${mf.restarts}회.${mf.state === 'evicted' ? ' 파드가 축출됨.' : ''}`;

  return (
    <div className="viz rq" ref={rootRef}>
      <div className="viz-toolbar rq-toolbar">
        <div className="viz-seg" role="group" aria-label="보기">
          <button type="button" aria-pressed={view === 'cpu'} onClick={() => setView('cpu')}>
            CPU
          </button>
          <button type="button" aria-pressed={view === 'mem'} onClick={() => setView('mem')}>
            메모리
          </button>
        </div>
        {view === 'cpu' ? (
          <>
            <div className="rq-group">
              <span className="rq-label">requests</span>
              <div className="viz-seg" role="group" aria-label="api CPU requests">
                {CPU_REQ_OPTIONS.map((v) => (
                  <button key={v} type="button" aria-pressed={s.cpuReq === v} onClick={() => setCpuReq(v)}>
                    {fmtCpu(v)}
                  </button>
                ))}
              </div>
            </div>
            <div className="rq-group">
              <span className="rq-label">limits</span>
              <div className="viz-seg" role="group" aria-label="api CPU limits">
                {CPU_LIMIT_OPTIONS.map((v) => (
                  <button
                    key={String(v)}
                    type="button"
                    aria-pressed={s.cpuLimit === v}
                    disabled={v !== null && v < s.cpuReq}
                    onClick={() => setS((p) => ({ ...p, cpuLimit: v }))}
                  >
                    {fmtCpu(v)}
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="rq-group">
              <span className="rq-label">requests</span>
              <div className="viz-seg" role="group" aria-label="api 메모리 requests">
                {MEM_REQ_OPTIONS.map((v) => (
                  <button key={v} type="button" aria-pressed={s.memReq === v} onClick={() => setMemReq(v)}>
                    {fmtMem(v)}
                  </button>
                ))}
              </div>
            </div>
            <div className="rq-group">
              <span className="rq-label">limits</span>
              <div className="viz-seg" role="group" aria-label="api 메모리 limits">
                {MEM_LIMIT_OPTIONS.map((v) => (
                  <button
                    key={String(v)}
                    type="button"
                    aria-pressed={s.memLimit === v}
                    disabled={v !== null && v < s.memReq}
                    onClick={() => setS((p) => ({ ...p, memLimit: v }))}
                  >
                    {fmtMem(v)}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="viz-stage viz-stage--scroll rq-stage">
        <svg viewBox="0 0 740 304" role="img" aria-label={aria}>
          <defs>
            <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" className="rq-hatch-bg" />
              <line x1="0" y1="0" x2="0" y2="6" className="rq-hatch-line" />
            </pattern>
          </defs>

          <text x={X0} y={22} className="rq-title">
            api 컨테이너 {view === 'cpu' ? 'CPU' : '메모리'}
          </text>
          <rect x={x(SURGE_FROM)} y={TOP} width={x(SURGE_TO) - x(SURGE_FROM)} height={BOT - TOP} className="rq-surge" />
          <text x={x((SURGE_FROM + SURGE_TO) / 2)} y={TOP - 6} className="rq-surge-label">
            요청이 몰리는 10초
          </text>

          {/* 눈금 */}
          {(view === 'cpu' ? [0, 500, 1000, 1500, 2000] : [0, 512, 1024, 2048]).map((v) => {
            const yy = view === 'cpu' ? yCpu(v) : yMem(v);
            return (
              <g key={v}>
                <line x1={X0} y1={yy} x2={x(DURATION)} y2={yy} className="rq-grid" />
                <text x={X0 - 6} y={yy + 4} className="rq-tick-y">
                  {v === 0 ? '0' : fmt(v)}
                </text>
              </g>
            );
          })}

          {!pending && view === 'cpu' && (
            <g>
              {shown.map((f, i) =>
                f.demandA > f.useA + 1 ? (
                  <rect
                    key={i}
                    x={x(f.t)}
                    y={yCpu(f.demandA)}
                    width={PX * DT + 0.4}
                    height={Math.max(0, yCpu(f.useA) - yCpu(f.demandA))}
                    className={f.throttle > 0 ? 'rq-gap rq-gap--throttle' : 'rq-gap'}
                  />
                ) : null,
              )}
              <path d={cpuArea} className="rq-use" />
              <path d={demandLine} className="rq-demand" />
            </g>
          )}
          {!pending && view === 'mem' && (
            <g>
              <path d={memArea} className="rq-use" />
              {memShown.map((f, i) =>
                f.state === 'restart' ? (
                  <rect key={i} x={x(f.t)} y={TOP} width={PX * DT + 0.4} height={BOT - TOP} fill={`url(#${hatchId})`} className="rq-down" />
                ) : null,
              )}
              {memShown
                .filter((f) => f.event)
                .map((f) => (
                  <g key={f.t}>
                    <line x1={x(f.t)} y1={TOP} x2={x(f.t)} y2={BOT} className="rq-event" />
                    <text x={x(f.t)} y={TOP + 12} className="rq-event-label">
                      {f.event === 'oom' ? '✕ OOM' : '✕ 축출'}
                    </text>
                  </g>
                ))}
            </g>
          )}

          {/* requests, limits 선 */}
          <line x1={X0} y1={reqLine} x2={x(DURATION)} y2={reqLine} className="rq-req" />
          <text
            x={x(DURATION) - 4}
            y={limLine !== null && Math.abs(limLine - reqLine) < 14 ? reqLine + 13 : reqLine - 4}
            className="rq-line-label"
          >
            requests {fmt(view === 'cpu' ? s.cpuReq : s.memReq)}
          </text>
          {limLine !== null ? (
            <>
              <line x1={X0} y1={limLine} x2={x(DURATION)} y2={limLine} className="rq-lim" />
              <text x={x(DURATION) - 4} y={limLine - 4} className="rq-line-label rq-line-label--lim">
                limits {fmt(view === 'cpu' ? s.cpuLimit : s.memLimit)}
              </text>
            </>
          ) : (
            <text x={x(DURATION) - 4} y={TOP + 12} className="rq-line-label rq-line-label--lim">
              limits 없음
            </text>
          )}
          <line x1={X0} y1={BOT} x2={x(DURATION)} y2={BOT} className="rq-axis" />

          {/* 아래 줄: 처리 시간 또는 상태 */}
          {view === 'cpu' ? (
            <g>
              <text x={X0} y={LT - 8} className="rq-title rq-title--sub">
                요청 하나 처리 시간
              </text>
              <line x1={X0} y1={yLat(BASE_LATENCY)} x2={x(DURATION)} y2={yLat(BASE_LATENCY)} className="rq-grid" />
              <text x={X0 - 6} y={yLat(BASE_LATENCY) + 4} className="rq-tick-y">
                {BASE_LATENCY}ms
              </text>
              <text x={X0 - 6} y={yLat(120) + 4} className="rq-tick-y">
                120ms
              </text>
              <line x1={X0} y1={yLat(120)} x2={x(DURATION)} y2={yLat(120)} className="rq-grid" />
              <line x1={X0} y1={LB} x2={x(DURATION)} y2={LB} className="rq-axis" />
              {!pending && <path d={latLine} className="rq-lat" />}
            </g>
          ) : (
            <g>
              <text x={X0} y={LT - 8} className="rq-title rq-title--sub">
                api 컨테이너 상태
              </text>
              {!pending &&
                memShown.map((f, i) =>
                  f.state === 'restart' ? (
                    <rect key={i} x={x(f.t)} y={LT} width={PX * DT + 0.4} height={22} fill={`url(#${hatchId})`} />
                  ) : (
                    <rect key={i} x={x(f.t)} y={LT} width={PX * DT + 0.4} height={22} className={`rq-state rq-state--${f.state}`} />
                  ),
                )}
              <text x={X0} y={LT + 44} className="rq-state-label">
                실행 중
              </text>
              <rect x={X0 + 44} y={LT + 35} width={12} height={12} className="rq-state rq-state--run" />
              <text x={X0 + 70} y={LT + 44} className="rq-state-label">
                재시작 중
              </text>
              <rect x={X0 + 124} y={LT + 35} width={12} height={12} fill={`url(#${hatchId})`} />
              <text x={X0 + 150} y={LT + 44} className="rq-state-label">
                축출됨
              </text>
              <rect x={X0 + 192} y={LT + 35} width={12} height={12} className="rq-state rq-state--evicted" />
            </g>
          )}

          {Array.from({ length: DURATION / 4 + 1 }, (_, k) => (
            <text key={k} x={x(k * 4)} y={292} className="rq-tick">
              {k * 4}초
            </text>
          ))}
          <line x1={x(t)} y1={TOP - 2} x2={x(t)} y2={LB} className="rq-now" />

          {/* 오른쪽: 노드 */}
          <g transform="translate(552 0)">
            <text x={0} y={22} className="rq-title">
              노드 {view === 'cpu' ? `CPU ${fmtCpu(NODE_CPU)}코어` : `메모리 ${fmtMem(NODE_MEM)}`}
            </text>
            <text x={0} y={46} className="rq-gauge-label">
              requests 예약 {fmtNode(reqA + reqB)} / {fmtNode(cap)}
            </text>
            <rect x={0} y={52} width={GW} height={16} className="rq-gauge" />
            <rect x={0} y={52} width={Math.min(GW, gw(reqB))} height={16} className="rq-seg-b" />
            <rect x={gw(reqB)} y={52} width={Math.max(0, Math.min(GW - gw(reqB), gw(reqA)))} height={16} className="rq-seg-a" />
            {pending && (
              <text x={GW} y={84} className="rq-pending">
                ✕ 자리 없음: Pending
              </text>
            )}
            <text x={0} y={104} className="rq-gauge-label">
              실제 사용 {fmtNode(useA + useB)}
            </text>
            <rect x={0} y={110} width={GW} height={16} className="rq-gauge" />
            <rect x={0} y={110} width={gw(useB)} height={16} className="rq-seg-b" />
            <rect x={gw(useB)} y={110} width={Math.min(GW - gw(useB), gw(useA))} height={16} className="rq-seg-a" />
            {view === 'mem' && (
              <g>
                <line x1={gw(NODE_MEM - EVICT_AVAILABLE)} y1={106} x2={gw(NODE_MEM - EVICT_AVAILABLE)} y2={130} className="rq-evict-tick" />
                <text x={GW} y={142} className="rq-gauge-note">
                  남은 메모리 {EVICT_AVAILABLE}Mi 아래면 축출
                </text>
              </g>
            )}

            {view === 'cpu' ? (
              <g transform="translate(0 168)">
                <text x={0} y={0} className="rq-title">
                  CFS 주기 {CFS_PERIOD}ms 확대
                </text>
                <rect x={0} y={10} width={GW} height={22} className="rq-gauge" />
                {!pending && cf.contended && period.stop === 0 && (
                  // 경합: 다른 컨테이너와 번갈아 돈다
                  <>
                    {Array.from({ length: 5 }, (_, k) => (
                      <rect key={k} x={(k * GW) / 5} y={10} width={(period.run / CFS_PERIOD) * (GW / 5)} height={22} className="rq-run" />
                    ))}
                  </>
                )}
                {!pending && !(cf.contended && period.stop === 0) && (
                  <>
                    <rect x={0} y={10} width={(period.run / CFS_PERIOD) * GW} height={22} className="rq-run" />
                    {period.stop > 0 && (
                      <rect
                        x={(period.run / CFS_PERIOD) * GW}
                        y={10}
                        width={(period.stop / CFS_PERIOD) * GW}
                        height={22}
                        fill={`url(#${hatchId})`}
                      />
                    )}
                  </>
                )}
                <text x={0} y={46} className="rq-tick rq-tick--start">
                  0
                </text>
                <text x={GW / 2} y={46} className="rq-tick">
                  50
                </text>
                <text x={GW} y={46} className="rq-tick rq-tick--end">
                  100ms
                </text>
                <text x={0} y={68} className="rq-gauge-note rq-gauge-note--start">
                  {s.cpuLimit === null ? '쿼터 없음 (limit 없음)' : `쿼터 ${r0(period.quota ?? 0)}ms = ${fmtCpu(s.cpuLimit)} × ${CFS_PERIOD}ms`}
                </text>
                <text x={0} y={86} className="rq-gauge-note rq-gauge-note--start">
                  {pending
                    ? ''
                    : period.stop > 0
                      ? `${r0(period.run)}ms 실행, ${r0(period.stop)}ms 멈춤`
                      : cf.contended
                        ? `일할 시간의 ${r0((cf.useA / cf.demandA) * 100)}%만 CPU를 받음`
                        : '멈추지 않음'}
                </text>
              </g>
            ) : (
              <g transform="translate(0 168)">
                <text x={0} y={0} className="rq-title">
                  kubectl describe pod
                </text>
                <rect x={0} y={10} width={GW} height={70} rx={4} className="rq-term" />
                {mf.state === 'evicted' ? (
                  <text x={8} y={30} className="rq-term-text">
                    파드가 노드에서 축출됨
                  </text>
                ) : (
                  <>
                    <text x={8} y={30} className="rq-term-text">
                      State: {mf.state === 'run' ? 'Running' : 'Waiting'}
                    </text>
                    <text x={8} y={48} className="rq-term-text" data-hot={mf.restarts > 0 || undefined}>
                      {mf.restarts > 0 ? 'Last State: OOMKilled' : 'Last State: -'}
                    </text>
                    <text x={8} y={66} className="rq-term-text" data-hot={mf.restarts > 0 || undefined}>
                      Restart Count: {mf.restarts}
                    </text>
                  </>
                )}
              </g>
            )}
          </g>
        </svg>
      </div>

      <div className="viz-panel rq-panel">
        <ul className="viz-legend">
          <li>
            <span className="rq-key rq-key--a" />
            {view === 'cpu' ? 'api가 받은 CPU' : 'api 메모리'}
          </li>
          {view === 'cpu' && (
            <li>
              <span className="rq-key rq-key--demand" />
              api가 원한 CPU
            </li>
          )}
          {view === 'cpu' && (
            <li>
              <span className="rq-key rq-key--throttle" />
              스로틀링으로 못 받은 몫
            </li>
          )}
          <li>
            <span className="rq-key rq-key--b" />
            batch (옆 컨테이너)
          </li>
        </ul>
        <dl className="viz-readout">
          {view === 'cpu' ? (
            <>
              <div>
                <dt>처리 시간</dt>
                <dd>{pending ? '–' : `${r0(cf.latency)}ms`}</dd>
              </div>
              <div>
                <dt>스로틀링된 시간</dt>
                <dd>{pending ? '–' : `${throttledSec.toFixed(1)}초`}</dd>
              </div>
            </>
          ) : (
            <>
              <div>
                <dt>재시작</dt>
                <dd>{pending ? '–' : `${mf.restarts}회`}</dd>
              </div>
              <div>
                <dt>상태</dt>
                <dd>{pending ? 'Pending' : mf.state === 'run' ? '실행 중' : mf.state === 'restart' ? '재시작 중' : '축출됨'}</dd>
              </div>
            </>
          )}
          <div>
            <dt>QoS 클래스</dt>
            <dd>{qos}</dd>
          </div>
          <div>
            <dt>시각</dt>
            <dd>{t.toFixed(1)}초</dd>
          </div>
        </dl>
        <div>
          <p className="viz-step__title">{note.title}</p>
          <p className="viz-step__body">{note.body}</p>
        </div>
      </div>

      <StepControls stepper={stepper} variant="slider" />
    </div>
  );
}
