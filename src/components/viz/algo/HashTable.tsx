import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type SyntheticEvent } from 'react';
import { useAutoStart } from '../shared/useStepper';
import { MAX_KEYS, MAX_LOAD, PRESET_KEYS, buildTable, hashOf, lookup, statsOf } from './hashModel';
import './HashTable.css';

/** 마지막으로 한 일. 아래 설명 줄과 강조 표시가 여기서 나온다. */
type Focus =
  | { kind: 'idle' }
  | { kind: 'insert' }
  | { kind: 'lookup'; key: string }
  | { kind: 'duplicate'; key: string }
  | { kind: 'full' };

const fmt = (n: number) => n.toFixed(2);

interface Props {
  autoPlay?: boolean;
  /** 화면에 들어왔을 때 저절로 넣어 보일 예시 키의 수 */
  autoCount?: number;
}

export default function HashTable({ autoPlay = true, autoCount = 4 }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const inputId = useId();
  const [keys, setKeys] = useState<string[]>([]);
  const [autoResize, setAutoResize] = useState(true);
  const [focus, setFocus] = useState<Focus>({ kind: 'idle' });
  const [draft, setDraft] = useState('');
  // 자동 재생으로 더 넣을 예시의 수
  const [pending, setPending] = useState(0);

  const table = useMemo(() => buildTable(keys, autoResize), [keys, autoResize]);
  const stats = statsOf(table);
  const last = table.events.at(-1) ?? null;
  const nextPreset = PRESET_KEYS.find((k) => !keys.includes(k));
  const full = keys.length >= MAX_KEYS;

  useAutoStart(rootRef, () => setPending(autoCount), autoPlay);

  useEffect(() => {
    if (pending <= 0) return;
    const id = window.setTimeout(() => {
      setKeys((prev) => {
        const next = PRESET_KEYS.find((k) => !prev.includes(k));
        return next && prev.length < MAX_KEYS ? [...prev, next] : prev;
      });
      setFocus({ kind: 'insert' });
      setPending((n) => n - 1);
    }, 1300);
    return () => window.clearTimeout(id);
  }, [pending, keys.length]);

  const insert = (raw: string) => {
    setPending(0);
    const key = raw.trim();
    if (!key) return;
    if (keys.includes(key)) {
      setFocus({ kind: 'duplicate', key });
      return;
    }
    if (full) {
      setFocus({ kind: 'full' });
      return;
    }
    setKeys([...keys, key]);
    setFocus({ kind: 'insert' });
    setDraft('');
  };

  const find = (raw: string) => {
    setPending(0);
    const key = raw.trim();
    if (key) setFocus({ kind: 'lookup', key });
  };

  const onSubmit = (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    insert(draft);
  };

  const clear = () => {
    setPending(0);
    setKeys([]);
    setFocus({ kind: 'idle' });
  };

  const toggleResize = (on: boolean) => {
    setPending(0);
    setAutoResize(on);
    setFocus({ kind: 'idle' });
  };

  // ---- 지금 강조할 것과 설명 ----
  const looked = focus.kind === 'lookup' || focus.kind === 'duplicate' ? lookup(table, focus.key) : null;
  const shownKey = looked ? looked.key : focus.kind === 'insert' && last ? last.key : null;
  const shownBucket = looked ? looked.bucket : shownKey ? lookup(table, shownKey).bucket : null;

  let message: string;
  if (focus.kind === 'full') {
    message = `그림에는 ${MAX_KEYS}개까지만 넣을 수 있습니다. '비우기'를 누르고 다시 해 보세요.`;
  } else if (focus.kind === 'duplicate') {
    message = `"${focus.key}"는 이미 ${looked!.bucket}번 버킷에 있습니다. 실제 해시 테이블은 같은 키를 다시 넣으면 새 칸을 만들지 않고 값만 바꿉니다.`;
  } else if (looked) {
    message = looked.found
      ? `"${looked.key}" 찾기: 해시값으로 ${looked.bucket}번 버킷에 곧장 간 뒤, 체인의 ${looked.comparisons}번째에서 찾았습니다. 키를 ${looked.comparisons}번 비교했습니다.`
      : `"${looked.key}" 찾기: ${looked.bucket}번 버킷으로 갔지만 없습니다. ${
          looked.comparisons === 0 ? '버킷이 비어 있어 비교할 것도 없었습니다.' : `체인 끝까지 ${looked.comparisons}번 비교하고 나서야 없다는 것을 압니다.`
        } 다른 버킷은 볼 필요가 없습니다.`;
  } else if (focus.kind === 'insert' && last) {
    const landed =
      last.collidedWith === 0
        ? `${last.bucket}번 버킷이 비어 있어 바로 들어갔습니다.`
        : `${last.bucket}번 버킷에 이미 ${last.collidedWith}개가 있어 충돌했습니다. 체인 끝에 이어 붙였습니다.`;
    const resized = last.resize
      ? ` 항목이 ${last.resize.moved}개가 되어 적재율이 ${fmt(last.resize.moved / last.resize.from)}로 ${MAX_LOAD}를 넘었습니다. 버킷을 ${last.resize.from}개에서 ${last.resize.to}개로 늘리고 ${last.resize.moved}개를 모두 다시 넣었습니다. 그중 ${last.resize.relocated}개는 버킷 번호가 바뀌었습니다.`
      : '';
    message = `"${last.key}" 넣기: ${landed}${resized}`;
  } else if (keys.length === 0) {
    message = "키를 입력해 넣거나 '예시 넣기'를 눌러 보세요. 들어간 키를 누르면 그 키를 찾는 과정을 보여 줍니다.";
  } else {
    message = autoResize
      ? `자동 확장을 켠 상태로 ${keys.length}개를 처음부터 다시 넣었습니다. 버킷은 ${table.capacity}개입니다.`
      : `자동 확장을 끈 상태로 ${keys.length}개를 처음부터 다시 넣었습니다. 버킷은 ${table.capacity}개 그대로이고 체인만 길어집니다.`;
  }

  // 식에 쓰는 버킷 수: 방금 넣은 키는 "넣던 순간"의 버킷 수로 보여 준다
  const formula = (() => {
    if (looked) return { key: looked.key, hash: looked.hash, capacity: table.capacity, bucket: looked.bucket, after: null };
    if (focus.kind === 'insert' && last) {
      const after = last.resize ? { capacity: last.resize.to, bucket: last.hash % last.resize.to } : null;
      return { key: last.key, hash: last.hash, capacity: last.capacity, bucket: last.bucket, after };
    }
    return null;
  })();

  const chipState = (key: string, bucket: number, at: number) => {
    if (looked && bucket === looked.bucket) {
      if (looked.found && key === looked.key) return 'hit';
      if (at < looked.comparisons) return 'seen';
    }
    if (focus.kind === 'insert' && last?.key === key) return 'new';
    return undefined;
  };

  const rows = table.capacity > 8 ? table.capacity / 2 : table.capacity;

  return (
    <div className="viz ht" ref={rootRef}>
      <div className="viz-toolbar">
        <form className="ht-form" onSubmit={onSubmit}>
          <label className="viz-field" htmlFor={inputId}>
            키
          </label>
          <input
            id={inputId}
            className="ht-input"
            type="text"
            value={draft}
            maxLength={8}
            placeholder="예: 복숭아"
            autoComplete="off"
            onChange={(e) => setDraft(e.target.value)}
          />
          <button className="viz-btn viz-btn--primary" type="submit" disabled={!draft.trim()}>
            넣기
          </button>
          <button className="viz-btn" type="button" disabled={!draft.trim()} onClick={() => find(draft)}>
            찾기
          </button>
        </form>
        <button className="viz-btn" type="button" disabled={!nextPreset || full} onClick={() => nextPreset && insert(nextPreset)}>
          예시 넣기{nextPreset && !full ? ` (${nextPreset})` : ''}
        </button>
        <button className="viz-btn" type="button" disabled={keys.length === 0} onClick={clear}>
          비우기
        </button>
        <div className="viz-field">
          <span id={`${inputId}-resize`}>자동 확장</span>
          <div className="viz-seg" role="group" aria-labelledby={`${inputId}-resize`}>
            <button type="button" aria-pressed={autoResize} onClick={() => toggleResize(true)}>
              켜기
            </button>
            <button type="button" aria-pressed={!autoResize} onClick={() => toggleResize(false)}>
              끄기
            </button>
          </div>
        </div>
      </div>

      <div className="viz-stage ht-stage">
        <p className="ht-formula" aria-hidden={!formula}>
          {formula ? (
            <>
              hash("{formula.key}") = <b>{formula.hash}</b>
              <span className="ht-formula__arrow">→</span>
              {formula.hash} % {formula.capacity} = <b>{formula.bucket}</b>번 버킷
              {formula.after && (
                <>
                  <span className="ht-formula__arrow">→</span>
                  확장 뒤 % {formula.after.capacity} = <b>{formula.after.bucket}</b>번 버킷
                </>
              )}
            </>
          ) : (
            '해시값 % 버킷 수 = 버킷 번호'
          )}
        </p>

        <ol
          className="ht-buckets"
          style={{ '--rows': rows } as CSSProperties}
          data-wide={table.capacity > 8 || undefined}
          aria-label={`버킷 ${table.capacity}개. ${table.buckets
            .map((chain, i) => `${i}번: ${chain.length ? chain.join(', ') : '비어 있음'}`)
            .join('. ')}`}
        >
          {table.buckets.map((chain, i) => (
            <li key={`${table.capacity}-${i}`} className="ht-bucket" data-on={shownBucket === i || undefined}>
              <span className="ht-bucket__no">{i}</span>
              <span className="ht-chain">
                {chain.length === 0 && <span className="ht-empty">비어 있음</span>}
                {chain.map((key, at) => (
                  <span key={key} className="ht-link">
                    {at > 0 && (
                      <span className="ht-arrow" aria-hidden="true">
                        →
                      </span>
                    )}
                    <button
                      type="button"
                      className="ht-chip"
                      data-state={chipState(key, i, at)}
                      aria-label={`${key} 찾기 (${i}번 버킷의 ${at + 1}번째)`}
                      title={`hash = ${hashOf(key)}`}
                      onClick={() => find(key)}
                    >
                      {key}
                    </button>
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div className="viz-panel ht-panel" aria-live="polite">
        <dl className="viz-readout">
          <div>
            <dt>항목 수</dt>
            <dd>{stats.size}</dd>
          </div>
          <div>
            <dt>버킷 수</dt>
            <dd>{stats.capacity}</dd>
          </div>
          <div>
            <dt>적재율</dt>
            <dd data-over={stats.load > MAX_LOAD || undefined}>{fmt(stats.load)}</dd>
          </div>
          <div>
            <dt>가장 긴 체인</dt>
            <dd>{stats.longest}</dd>
          </div>
          <div>
            <dt>찾을 때 평균 비교</dt>
            <dd>{stats.size ? `${fmt(stats.avgHit)}번` : '–'}</dd>
          </div>
        </dl>
        <p className="viz-step__body ht-note">{message}</p>
      </div>
    </div>
  );
}
