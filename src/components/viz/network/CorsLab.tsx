import { useState } from 'react';
import {
  ALLOW_HEADERS,
  ALLOW_HEADERS_VALUE,
  ALLOW_METHODS,
  ALLOW_METHODS_VALUE,
  ALLOW_ORIGINS,
  BODIES,
  BODY_LABEL,
  EXAMPLE_NAMES,
  METHODS,
  RELATION_LABEL,
  RELATIONS,
  normalize,
  simulate,
  type AllowHeaders,
  type AllowMethods,
  type AllowOrigin,
  type BodyType,
  type Event,
  type Lane,
  type Method,
  type Relation,
  type RequestSpec,
  type ServerSpec,
} from './corsRules';
import './CorsLab.css';

/**
 * 요청 쪽과 서버 응답 헤더를 고르면 페이지의 JS, 브라우저, 서버 사이에 오가는 메시지가 바뀐다.
 * 사전 요청이 가는지, 본 요청이 서버에서 처리되는지, 브라우저가 응답을 JS에 넘기는지를 한 장면에 보여 준다.
 * 계산은 corsRules.ts 에 있다.
 */

interface State {
  req: RequestSpec;
  server: ServerSpec;
}

type PresetId = 'symptom' | 'preflight' | 'cookie' | 'pass' | 'curl';

const PRESETS: { id: PresetId; label: string; state: State }[] = [
  {
    id: 'symptom',
    label: '로그엔 200, JS엔 오류',
    state: {
      req: { caller: 'browser', relation: 'subdomain', method: 'POST', body: 'text', auth: false, credentials: false },
      server: { origin: 'none', methods: 'none', headers: 'none', credentials: false },
    },
  },
  {
    id: 'preflight',
    label: '사전 요청에서 멈춤',
    state: {
      req: { caller: 'browser', relation: 'subdomain', method: 'PUT', body: 'json', auth: true, credentials: false },
      server: { origin: 'exact', methods: 'basic', headers: 'ctauth', credentials: false },
    },
  },
  {
    id: 'cookie',
    label: '쿠키와 *',
    state: {
      req: { caller: 'browser', relation: 'subdomain', method: 'GET', body: 'none', auth: false, credentials: true },
      server: { origin: 'star', methods: 'none', headers: 'none', credentials: true },
    },
  },
  {
    id: 'pass',
    label: '모두 통과',
    state: {
      req: { caller: 'browser', relation: 'subdomain', method: 'PUT', body: 'json', auth: true, credentials: true },
      server: { origin: 'exact', methods: 'all', headers: 'ctauth', credentials: true },
    },
  },
  {
    id: 'curl',
    label: 'curl로 보내면',
    state: {
      req: { caller: 'curl', relation: 'subdomain', method: 'POST', body: 'text', auth: false, credentials: false },
      server: { origin: 'none', methods: 'none', headers: 'none', credentials: false },
    },
  },
];

const sameState = (a: State, b: State) =>
  (Object.keys(a.req) as (keyof RequestSpec)[]).every((k) => a.req[k] === b.req[k]) &&
  (Object.keys(a.server) as (keyof ServerSpec)[]).every((k) => a.server[k] === b.server[k]);

/* ---- 출처 비교: scheme, host, port 가운데 다른 칸을 칠한다 ---- */

interface OriginParts {
  scheme: string;
  host: string;
  /** 주소에 적힌 포트. 기본 포트면 빈 문자열 */
  port: string;
}

function parts(origin: string): OriginParts {
  const u = new URL(origin);
  return { scheme: u.protocol.replace(':', ''), host: u.hostname, port: u.port };
}

function OriginLine({ who, p, diff }: { who: string; p: OriginParts; diff?: OriginParts }) {
  const d = (k: keyof OriginParts) => (diff && diff[k] !== p[k]) || undefined;
  return (
    <div className="cx-origin__line">
      <span className="cx-origin__who">{who}</span>
      <code>
        <span data-diff={d('scheme')}>{p.scheme}</span>://<span data-diff={d('host')}>{p.host}</span>
        {p.port && <span data-diff={d('port')}>:{p.port}</span>}
      </code>
    </div>
  );
}

function OriginCompare({ relation, off }: { relation: Relation; off: boolean }) {
  const page = parts(EXAMPLE_NAMES.page);
  const api = parts(EXAMPLE_NAMES.api[relation]);
  const keys: (keyof OriginParts)[] = ['scheme', 'host', 'port'];
  const differ = keys.filter((k) => page[k] !== api[k]);
  const portText = (p: OriginParts) => p.port || '443';
  return (
    <div className="cx-origin" data-off={off || undefined}>
      <OriginLine who="페이지" p={page} />
      <OriginLine who="API" p={api} diff={page} />
      <p className="cx-origin__verdict" data-same={differ.length === 0 || undefined}>
        {off
          ? 'curl에는 페이지가 없어서 출처를 따지지 않음'
          : differ.length === 0
            ? '✓ scheme, host, port가 모두 같음: 같은 출처'
            : differ.includes('port')
              ? `✗ port가 다름 (${portText(page)}과 ${portText(api)}): 다른 출처`
              : `✗ ${differ.join(', ')}가 다름: 다른 출처`}
      </p>
    </div>
  );
}

/* ---- 메시지 흐름 ---- */

const W = 760;
const LANE_X: Record<Lane, number> = { js: 72, browser: 262, server: 688 };
const HEAD_H = 62;
const LINE_H = 13;
const NOTE_W: Record<Lane, number> = { js: 136, browser: 262, server: 128 };

interface Placed {
  ev: Event;
  y: number;
  h: number;
}

const noteH = (ev: Extract<Event, { kind: 'note' }>) => (ev.sub ? 44 : 32);

/**
 * 사건을 위에서 아래로 쌓는다. 서버에 닿은 요청 바로 뒤의 '처리함' 상자는
 * 요청 화살표 아래의 빈 오른쪽 자리에 겹쳐 놓아 줄 하나를 아낀다 (헤더 줄은 왼쪽에 붙어 있다).
 */
function place(events: Event[]): { rows: Placed[]; height: number } {
  let y = HEAD_H + 14;
  const rows: Placed[] = [];
  for (let i = 0; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.kind === 'note') {
      const h = noteH(ev) + 10;
      rows.push({ ev, y, h });
      y += h;
      continue;
    }
    let h = 26 + ev.lines.length * LINE_H + (ev.lines.length ? 12 : 8);
    const next = events[i + 1];
    if (next && next.kind === 'note' && next.lane === 'server' && ev.to === 'server') {
      h = Math.max(h, 32 + noteH(next) + 8);
      rows.push({ ev, y, h }, { ev: next, y: y + 29, h: noteH(next) + 10 });
      i++;
    } else {
      rows.push({ ev, y, h });
    }
    y += h;
  }
  return { rows, height: y + 8 };
}

const MARKER: Record<string, string> = { plain: 'cx-arr-plain', preflight: 'cx-arr-pre', ok: 'cx-arr-ok', bad: 'cx-arr-bad', skip: 'cx-arr-skip' };

function Message({ ev, y }: { ev: Extract<Event, { kind: 'msg' }>; y: number }) {
  const x1 = LANE_X[ev.from];
  const x2 = LANE_X[ev.to];
  const dir = Math.sign(x2 - x1);
  const ay = y + 20;
  const narrow = (ev.from === 'js' && ev.to === 'browser') || (ev.from === 'browser' && ev.to === 'js');
  const left = Math.min(x1, x2) + 14;
  return (
    <g className="cx-msg" data-tone={ev.tone}>
      <line x1={x1 + dir * 3} y1={ay} x2={x2 - dir * 7} y2={ay} markerEnd={`url(#${MARKER[ev.tone]})`} />
      {ev.tone === 'skip' && (
        <g transform={`translate(${(x1 + x2) / 2} ${ay})`} className="cx-cross">
          <circle r="9" />
          <path d="M-4 -4 L4 4 M4 -4 L-4 4" />
        </g>
      )}
      <text className="cx-msg__title" x={narrow ? (x1 + x2) / 2 : left} y={y + 12} textAnchor={narrow ? 'middle' : 'start'}>
        {ev.title}
      </text>
      {ev.lines.map((l, i) => (
        <text key={i} className="cx-msg__line" x={left} y={ay + 16 + i * LINE_H}>
          {l}
        </text>
      ))}
    </g>
  );
}

function Note({ ev, y, h }: { ev: Extract<Event, { kind: 'note' }>; y: number; h: number }) {
  const w = NOTE_W[ev.lane];
  const x = LANE_X[ev.lane];
  const bh = h - 10;
  return (
    <g className="cx-note" data-tone={ev.tone} transform={`translate(${x} ${y + 3})`}>
      <rect x={-w / 2} y={0} width={w} height={bh} rx="8" />
      <text className="cx-note__title" y={ev.sub ? 17 : bh / 2 + 4.5} textAnchor="middle">
        {ev.title}
      </text>
      {ev.sub && (
        <text className="cx-note__sub" y={34} textAnchor="middle">
          {ev.sub}
        </text>
      )}
    </g>
  );
}

function Flow({ events, curl, relation, label }: { events: Event[]; curl: boolean; relation: Relation; label: string }) {
  const { rows, height } = place(events);
  const heads: { lane: Lane; title: string; sub: string }[] = [
    { lane: 'js', title: curl ? 'curl' : '페이지의 JS', sub: curl ? '터미널' : new URL(EXAMPLE_NAMES.page).host },
    { lane: 'browser', title: curl ? '브라우저 없음' : '브라우저', sub: curl ? '거치지 않음' : '출처를 검사함' },
    { lane: 'server', title: 'API 서버', sub: new URL(EXAMPLE_NAMES.api[relation]).host },
  ];
  return (
    <svg className="cx-svg" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label}>
      <defs>
        {Object.values(MARKER).map((id) => (
          <marker key={id} id={id} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M1 1 L9 5 L1 9 Z" className={`cx-head ${id}`} />
          </marker>
        ))}
      </defs>
      {heads.map((hd) => {
        const x = LANE_X[hd.lane];
        const off = curl && hd.lane === 'browser';
        return (
          <g key={hd.lane} className="cx-lane" data-off={off || undefined}>
            <line x1={x} y1={HEAD_H - 4} x2={x} y2={height - 4} />
            <rect x={x - 62} y={8} width={124} height={HEAD_H - 14} rx="10" />
            <text className="cx-lane__title" x={x} y={29} textAnchor="middle">
              {hd.title}
            </text>
            <text className="cx-lane__sub" x={x} y={45} textAnchor="middle">
              {hd.sub}
            </text>
          </g>
        );
      })}
      {rows.map((r, i) =>
        r.ev.kind === 'msg' ? <Message key={i} ev={r.ev} y={r.y} /> : <Note key={i} ev={r.ev} y={r.y} h={r.h} />,
      )}
    </svg>
  );
}

/* ---- 조작부 ---- */

function Seg<T extends string | boolean>({
  label,
  name,
  options,
  value,
  onChange,
  disabled,
  mono,
}: {
  label: string;
  name: string;
  options: { value: T; label: string; disabled?: boolean }[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
  mono?: boolean;
}) {
  return (
    <div className="cx-row" data-off={disabled || undefined}>
      <span className="cx-key" data-mono={mono || undefined}>
        {label}
      </span>
      <div className="viz-seg cx-seg" role="group" aria-label={name}>
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={value === o.value}
            disabled={disabled || o.disabled}
            data-mono={mono || undefined}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const ORIGIN_LABEL: Record<AllowOrigin, string> = { none: '없음', star: '*', exact: EXAMPLE_NAMES.page };

interface Props {
  preset?: PresetId;
}

export default function CorsLab({ preset = 'symptom' }: Props) {
  const [s, setS] = useState<State>(() => PRESETS.find((p) => p.id === preset)!.state);
  const req = normalize(s.req);
  const curl = req.caller === 'curl';
  const o = simulate(req, s.server);
  const active = PRESETS.find((p) => sameState(p.state, { req, server: s.server }))?.id;

  const setReq = (patch: Partial<RequestSpec>) => setS((p) => ({ ...p, req: normalize({ ...p.req, ...patch }) }));
  const setServer = (patch: Partial<ServerSpec>) => setS((p) => ({ ...p, server: { ...p.server, ...patch } }));

  const chip = curl ? 'curl' : !o.cross ? '같은 출처' : o.preflight ? '사전 요청' : '사전 요청 없음';
  const flowLabel = curl
    ? 'curl 이 서버에 바로 요청하고 응답을 그대로 받는다'
    : `사전 요청 ${o.preflight ? '보냄' : '없음'}, 본 요청 ${o.actualSent ? '서버에서 처리됨' : '보내지 않음'}, JS 는 ${o.jsOk ? '응답을 받음' : 'TypeError 를 받음'}`;

  return (
    <div className="viz cx">
      <div className="viz-toolbar cx-toolbar">
        <span className="cx-toolbar__label">장면</span>
        <div className="viz-seg cx-seg" role="group" aria-label="미리 맞춘 장면">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" aria-pressed={active === p.id} onClick={() => setS(p.state)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="cx-controls">
        <fieldset className="cx-group">
          <legend>요청 쪽</legend>
          <Seg<boolean>
            label="보내는 쪽"
            name="요청을 보내는 쪽"
            options={[
              { value: false, label: '브라우저의 fetch()' },
              { value: true, label: 'curl' },
            ]}
            value={curl}
            onChange={(v) => setReq({ caller: v ? 'curl' : 'browser' })}
          />
          <Seg<Relation>
            label="API 출처"
            name="페이지와 API 출처의 관계"
            options={RELATIONS.map((r) => ({ value: r, label: RELATION_LABEL[r] }))}
            value={req.relation}
            onChange={(v) => setReq({ relation: v })}
          />
          <OriginCompare relation={req.relation} off={curl} />
          <Seg<Method> label="method" name="메서드" mono options={METHODS.map((m) => ({ value: m, label: m }))} value={req.method} onChange={(v) => setReq({ method: v })} />
          <Seg<BodyType>
            label="Content-Type"
            name="본문의 Content-Type"
            mono
            options={BODIES.map((b) => ({ value: b, label: BODY_LABEL[b], disabled: req.method === 'GET' && b !== 'none' }))}
            value={req.body}
            onChange={(v) => setReq({ body: v })}
          />
          <Seg<boolean>
            label="Authorization"
            name="Authorization 헤더"
            mono
            options={[
              { value: false, label: '없음' },
              { value: true, label: 'Bearer …' },
            ]}
            value={req.auth}
            onChange={(v) => setReq({ auth: v })}
          />
          <Seg<boolean>
            label="credentials"
            name="fetch 의 credentials 옵션"
            mono
            disabled={curl}
            options={[
              { value: false, label: "'same-origin' (기본)" },
              { value: true, label: "'include'" },
            ]}
            value={req.credentials}
            onChange={(v) => setReq({ credentials: v })}
          />
        </fieldset>

        <fieldset className="cx-group">
          <legend>서버가 붙이는 응답 헤더</legend>
          <Seg<AllowOrigin>
            label="Allow-Origin"
            name="Access-Control-Allow-Origin"
            mono
            options={ALLOW_ORIGINS.map((v) => ({ value: v, label: ORIGIN_LABEL[v] }))}
            value={s.server.origin}
            onChange={(v) => setServer({ origin: v })}
          />
          <Seg<AllowMethods>
            label="Allow-Methods"
            name="Access-Control-Allow-Methods"
            mono
            options={ALLOW_METHODS.map((v) => ({ value: v, label: ALLOW_METHODS_VALUE[v] ?? '없음' }))}
            value={s.server.methods}
            onChange={(v) => setServer({ methods: v })}
          />
          <Seg<AllowHeaders>
            label="Allow-Headers"
            name="Access-Control-Allow-Headers"
            mono
            options={ALLOW_HEADERS.map((v) => ({ value: v, label: ALLOW_HEADERS_VALUE[v] ?? '없음' }))}
            value={s.server.headers}
            onChange={(v) => setServer({ headers: v })}
          />
          <Seg<boolean>
            label="Allow-Credentials"
            name="Access-Control-Allow-Credentials"
            mono
            options={[
              { value: false, label: '없음' },
              { value: true, label: 'true' },
            ]}
            value={s.server.credentials}
            onChange={(v) => setServer({ credentials: v })}
          />
          <p className="cx-hint">헤더 이름 앞의 Access-Control-은 줄여 적었습니다. 서버는 사전 요청의 응답과 본 응답에 같은 헤더를 붙입니다.</p>
        </fieldset>
      </div>

      <div className="viz-stage viz-stage--scroll cx-stage">
        <Flow events={o.events} curl={curl} relation={req.relation} label={flowLabel} />
      </div>

      <div className="cx-logs">
        <div className="cx-log">
          <p className="cx-log__cap">서버 로그</p>
          <ol>
            {o.serverLog.map((l, i) => (
              <li key={i} data-dim={l.dim || undefined}>
                {l.text}
              </li>
            ))}
          </ol>
        </div>
        <div className="cx-log">
          <p className="cx-log__cap">{curl ? '터미널' : '브라우저 콘솔'}</p>
          <ol>
            {o.consoleLines.map((l, i) => (
              <li key={i} data-tone={l.tone}>
                {l.text}
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="viz-panel viz-step" aria-live="polite">
        <div className="viz-step__head">
          <span className="viz-chip">{chip}</span>
          <p className="viz-step__title">{o.title}</p>
        </div>
        <p className="viz-step__body">{o.body}</p>
      </div>
    </div>
  );
}
