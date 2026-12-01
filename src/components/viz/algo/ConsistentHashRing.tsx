import { useMemo, useState } from 'react';
import {
  INITIAL_SERVERS,
  KEY_COUNT,
  MAX_SERVERS,
  MIN_SERVERS,
  RING_SIZE,
  VNODE_STEPS,
  arcsOf,
  buildRing,
  keyHashes,
  peakToMean,
  place,
  type Mode,
} from './hashRing';
import './ConsistentHashRing.css';

const CX = 180;
const CY = 180;
const R = 140;
const TAU = Math.PI * 2;

const HASHES = keyHashes();

function pt(r: number, pos: number): [number, number] {
  const a = (pos / RING_SIZE) * TAU;
  return [CX + r * Math.sin(a), CY - r * Math.cos(a)];
}

function arcPath(r: number, from: number, to: number): string {
  const end = to <= from ? to + RING_SIZE : to;
  const [x1, y1] = pt(r, from);
  const [x2, y2] = pt(r, end);
  const large = end - from > RING_SIZE / 2 ? 1 : 0;
  return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

type Action = { kind: 'add' | 'remove'; server: string; from: number; to: number };

interface Props {
  initialMode?: Mode;
}

export default function ConsistentHashRing({ initialMode = 'mod' }: Props) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [vIdx, setVIdx] = useState(0);
  const [servers, setServers] = useState<string[]>(INITIAL_SERVERS);
  const [before, setBefore] = useState<string[] | null>(null);
  const [nextId, setNextId] = useState(INITIAL_SERVERS.length + 1);
  const [selected, setSelected] = useState(INITIAL_SERVERS[0]!);
  const [action, setAction] = useState<Action | null>(null);
  const [actionNo, setActionNo] = useState(0);

  const vnodes = VNODE_STEPS[vIdx]!;
  const effectiveV = mode === 'ring' ? vnodes : 1;
  const ring = useMemo(() => buildRing(servers, effectiveV), [servers, effectiveV]);
  const placed = useMemo(() => place(HASHES, servers, before, mode, effectiveV), [servers, before, mode, effectiveV]);
  const selArcs = useMemo(() => (mode === 'ring' ? arcsOf(ring, selected) : []), [mode, ring, selected]);

  const add = () => {
    if (servers.length >= MAX_SERVERS) return;
    const name = `S${nextId}`;
    setBefore(servers);
    setServers([...servers, name]);
    setNextId(nextId + 1);
    setSelected(name);
    setAction({ kind: 'add', server: name, from: servers.length, to: servers.length + 1 });
    setActionNo((n) => n + 1);
  };

  const remove = () => {
    if (servers.length <= MIN_SERVERS) return;
    const rest = servers.filter((s) => s !== selected);
    setBefore(servers);
    setServers(rest);
    setSelected(rest[0]!);
    setAction({ kind: 'remove', server: selected, from: servers.length, to: rest.length });
    setActionNo((n) => n + 1);
  };

  const reset = () => {
    setServers(INITIAL_SERVERS);
    setBefore(null);
    setNextId(INITIAL_SERVERS.length + 1);
    setSelected(INITIAL_SERVERS[0]!);
    setAction(null);
    setVIdx(0);
  };

  const n = servers.length;
  const mean = KEY_COUNT / n;
  const peak = peakToMean(placed.counts);
  const needed = action ? Math.round(KEY_COUNT / Math.max(action.from, action.to)) : 0;
  const movedPct = Math.round((placed.movedCount / KEY_COUNT) * 100);

  const maxCount = Math.max(...placed.counts.values());
  const scale = Math.ceil(Math.max(maxCount, mean * 2) / 25) * 25;
  const rowH = Math.min(34, 260 / n);
  const barX = 440;
  const barW = 240;
  const top = 56;
  const avgX = barX + (mean / scale) * barW;

  const showLabels = mode === 'ring' && effectiveV === 1;

  let title: string;
  let body: string;
  if (!action) {
    title = '서버를 더하거나 빼 보세요';
    body =
      mode === 'mod'
        ? `지금은 키의 해시값을 서버 수 ${n}로 나눈 나머지로 서버를 정합니다. 서버 추가를 누르면 자리를 옮긴 키가 주황으로 바뀝니다.`
        : `지금은 키에서 시계 방향으로 처음 만나는 서버가 그 키를 맡습니다. 파란 띠가 고른 서버 ${selected}의 구간입니다.`;
  } else if (mode === 'mod') {
    title = `${action.from}대에서 ${action.to}대로: 키 ${movedPct}%가 이사`;
    body = `나누는 수가 ${action.from}에서 ${action.to}로 바뀌자 나머지가 거의 모든 키에서 달라졌습니다. 서버끼리 키를 서로 주고받느라 막대마다 주황이 섞여 있습니다. 캐시 서버라면 이 키들은 옮겨 간 서버에 아직 없으므로 한꺼번에 캐시 미스가 납니다.`;
  } else if (action.kind === 'add') {
    title = `${action.server} 추가: 키 ${placed.movedCount}개만 이사`;
    body = `새 서버는 링 위 자기 점들 바로 앞 구간의 키만 가져갔습니다. 다른 서버끼리는 키를 주고받지 않으므로 주황은 ${action.server}의 막대에만 있습니다.`;
  } else {
    title = `${action.server} 제거: 키 ${placed.movedCount}개만 이사`;
    body = `빠진 서버가 맡던 키만 시계 방향 다음 서버로 넘어갔습니다. 나머지 키는 자리를 지킵니다.`;
  }
  const lopsided = mode === 'ring' && peak >= 1.4;

  return (
    <div className="viz ch">
      <div className="viz-toolbar ch-toolbar">
        <div className="viz-seg" role="group" aria-label="키를 나누는 방식">
          <button type="button" aria-pressed={mode === 'mod'} onClick={() => setMode('mod')}>
            나머지 연산
          </button>
          <button type="button" aria-pressed={mode === 'ring'} onClick={() => setMode('ring')}>
            일관된 해싱
          </button>
        </div>
        <label className="viz-field" data-off={mode === 'mod' || undefined}>
          서버당 가상 노드
          <input
            className="viz-range"
            type="range"
            min={0}
            max={VNODE_STEPS.length - 1}
            step={1}
            value={vIdx}
            disabled={mode === 'mod'}
            onChange={(e) => setVIdx(Number(e.target.value))}
          />
          <output>{mode === 'mod' ? '–' : `${vnodes}개`}</output>
        </label>
      </div>
      <div className="viz-toolbar ch-toolbar">
        <span className="ch-label" id="ch-pick">
          고른 서버
        </span>
        <div className="viz-seg ch-servers" role="group" aria-labelledby="ch-pick">
          {servers.map((s) => (
            <button key={s} type="button" aria-pressed={s === selected} onClick={() => setSelected(s)}>
              {s}
            </button>
          ))}
        </div>
        <div className="ch-actions">
          <button className="viz-btn viz-btn--primary" type="button" onClick={add} disabled={n >= MAX_SERVERS}>
            서버 추가
          </button>
          <button className="viz-btn" type="button" onClick={remove} disabled={n <= MIN_SERVERS}>
            {selected} 빼기
          </button>
          <button className="viz-btn" type="button" onClick={reset}>
            처음으로
          </button>
        </div>
      </div>

      <div className="viz-stage viz-stage--scroll ch-stage">
        <svg
          viewBox="0 0 740 360"
          role="img"
          aria-label={`${mode === 'mod' ? '나머지 연산' : `일관된 해싱, 서버당 가상 노드 ${effectiveV}개`}. 서버 ${n}대, 키 ${KEY_COUNT}개 중 ${placed.movedCount}개가 직전 변경 때 자리를 옮김. 서버별 키 개수: ${servers.map((s) => `${s} ${placed.counts.get(s)}개`).join(', ')}`}
        >
          <circle cx={CX} cy={CY} r={R} className="ch-ring" data-mode={mode} />
          {selArcs.map(([a, b], i) => (
            <path key={i} d={arcPath(R, a, b)} className="ch-arc" />
          ))}
          {mode === 'ring' &&
            ring.map((p, i) => {
              const [x1, y1] = pt(R - 9, p.pos);
              const [x2, y2] = pt(R + 9, p.pos);
              return (
                <line
                  key={i}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  className="ch-tick"
                  data-sel={p.server === selected || undefined}
                />
              );
            })}
          {showLabels &&
            ring.map((p) => {
              const [x, y] = pt(R + 22, p.pos);
              return (
                <text key={p.server} x={x} y={y} className="ch-srv" data-sel={p.server === selected || undefined}>
                  {p.server}
                </text>
              );
            })}
          <g key={actionNo}>
            {HASHES.map((h, i) => {
              const [x, y] = pt(R - 18 - (i % 3) * 8, h);
              const state = placed.moved[i] ? 'moved' : placed.owners[i] === selected ? 'sel' : 'rest';
              return <circle key={i} cx={x} cy={y} r={state === 'moved' ? 3.4 : 2.6} className="ch-key" data-state={state} />;
            })}
          </g>
          <text x={CX} y={CY - 8} className="ch-center">
            {mode === 'mod' ? `hash(키) mod ${n}` : '시계 방향으로'}
          </text>
          <text x={CX} y={CY + 14} className="ch-center ch-center--sub">
            {mode === 'mod' ? '나머지가 서버 번호' : '처음 만나는 서버가 맡음'}
          </text>

          <text x={barX - 40} y={30} className="ch-head">
            서버별 키 개수 (전체 {KEY_COUNT}개)
          </text>
          {servers.map((s, i) => {
            const y = top + i * rowH;
            const c = placed.counts.get(s)!;
            const moved = placed.movedIn.get(s)!;
            const stayW = ((c - moved) / scale) * barW;
            const movedW = (moved / scale) * barW;
            const h = Math.min(20, rowH - 8);
            return (
              <g key={s}>
                <text x={barX - 10} y={y + h / 2} className="ch-bar-label" data-sel={s === selected || undefined}>
                  {s}
                </text>
                <rect x={barX} y={y} width={stayW} height={h} rx={3} className="ch-bar" data-sel={s === selected || undefined} />
                {moved > 0 && <rect x={barX + stayW} y={y} width={movedW} height={h} rx={3} className="ch-bar ch-bar--moved" />}
                <text x={barX + stayW + movedW + 6} y={y + h / 2} className="ch-bar-num">
                  {c}
                  {moved > 0 ? ` (새로 ${moved})` : ''}
                </text>
              </g>
            );
          })}
          <line x1={avgX} y1={top - 8} x2={avgX} y2={top + n * rowH} className="ch-avg" />
          <text x={avgX} y={top + n * rowH + 16} className="ch-avg-label">
            평균 {Number.isInteger(mean) ? mean : mean.toFixed(1)}
          </text>
        </svg>
      </div>

      <div className="viz-panel ch-panel">
        <ul className="viz-legend">
          <li>
            <i style={{ background: 'var(--s2)' }} />
            직전 변경 때 자리를 옮긴 키
          </li>
          <li>
            <i style={{ background: 'var(--s1)' }} />
            고른 서버 {selected}가 맡은 키
          </li>
          <li>
            <i style={{ background: 'var(--neutral-fill)' }} />
            그 밖의 키
          </li>
        </ul>
        <dl className="viz-readout">
          <div>
            <dt>자리를 옮긴 키</dt>
            <dd>{action ? `${placed.movedCount}개 (${movedPct}%)` : '–'}</dd>
          </div>
          <div>
            <dt>꼭 옮겨야 하는 양</dt>
            <dd>{action ? `약 ${needed}개` : '–'}</dd>
          </div>
          <div>
            <dt>가장 많은 서버 ÷ 평균</dt>
            <dd>{peak.toFixed(2)}배</dd>
          </div>
        </dl>
        <div className="ch-note">
          <p className="viz-step__title">{title}</p>
          <p className="viz-step__body">{body}</p>
          {lopsided && (
            <p className="viz-step__body ch-warn">
              서버 점이 링에 고르게 놓이지 않아 가장 많은 서버가 평균의 {peak.toFixed(2)}배를 맡고 있습니다. 가상 노드 수를 올려 보세요.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
