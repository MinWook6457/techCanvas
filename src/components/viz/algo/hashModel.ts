/**
 * 체이닝 방식 해시 테이블의 작은 모형.
 *
 *  - 해시 함수는 FNV-1a(32비트)로 글자 코드를 하나씩 섞은 뒤, 윗자리 비트가 아랫자리에도 퍼지도록
 *    마무리 섞기(MurmurHash3 의 fmix32)를 한 번 더 한다. 버킷 수가 2의 거듭제곱이면 나머지 연산이
 *    아랫자리 비트만 보기 때문에, 이 마무리가 없으면 비슷한 글자로 된 키가 한 버킷에 몰린다.
 *  - 버킷 번호는 해시값을 버킷 수로 나눈 나머지다.
 *  - 넣은 뒤 항목 수가 "버킷 수 × 0.75"를 넘으면 버킷을 두 배로 늘리고 전부 다시 넣는다(Java HashMap 과 같은 규칙).
 *
 * 상태는 "넣은 키의 목록" 하나뿐이고, 표는 매번 처음부터 다시 만들어 얻는다.
 * 그래서 자동 확장을 껐다 켜도 결과가 항상 같다.
 */

export const INITIAL_CAPACITY = 4;
export const MAX_LOAD = 0.75;
/** 그림이 감당하는 항목 수. 12개까지는 버킷이 16개를 넘지 않는다. */
export const MAX_KEYS = 12;

/** 예시 키. 앞에서부터 차례로 넣는다. */
export const PRESET_KEYS = ['사과', '포도', '수박', '딸기', '자두', '망고', '참외', '키위', '체리', '레몬', '호두', '대추'];

/** 문자열을 32비트 부호 없는 정수로 바꾼다 */
export function hashOf(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i += 1) {
    h = Math.imul(h ^ key.charCodeAt(i), 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export const bucketOf = (key: string, capacity: number) => hashOf(key) % capacity;

export interface Resize {
  from: number;
  to: number;
  /** 다시 넣은 항목 수 (방금 넣은 것 포함) */
  moved: number;
  /** 그중 버킷 번호가 바뀐 항목 수 */
  relocated: number;
}

export interface InsertEvent {
  key: string;
  hash: number;
  /** 넣는 순간의 버킷 수와 버킷 번호 */
  capacity: number;
  bucket: number;
  /** 그 버킷에 먼저 와 있던 항목 수. 0 이면 충돌이 없었다. */
  collidedWith: number;
  /** 이 삽입이 확장을 일으켰다면 그 내용 */
  resize: Resize | null;
}

export interface Table {
  capacity: number;
  /** 버킷마다 들어온 순서대로 이어진 키 */
  buckets: string[][];
  size: number;
  events: InsertEvent[];
}

function distribute(keys: string[], capacity: number): string[][] {
  const buckets: string[][] = Array.from({ length: capacity }, () => []);
  for (const key of keys) buckets[bucketOf(key, capacity)]!.push(key);
  return buckets;
}

/** keys 를 순서대로 넣은 결과. keys 에는 중복이 없어야 한다. */
export function buildTable(keys: string[], autoResize: boolean): Table {
  let capacity = INITIAL_CAPACITY;
  let buckets = distribute([], capacity);
  const events: InsertEvent[] = [];
  const inserted: string[] = [];

  for (const key of keys) {
    const hash = hashOf(key);
    const bucket = hash % capacity;
    const event: InsertEvent = {
      key,
      hash,
      capacity,
      bucket,
      collidedWith: buckets[bucket]!.length,
      resize: null,
    };
    buckets[bucket]!.push(key);
    inserted.push(key);

    if (autoResize && inserted.length > capacity * MAX_LOAD) {
      const from = capacity;
      capacity *= 2;
      const relocated = inserted.filter((k) => bucketOf(k, from) !== bucketOf(k, capacity)).length;
      buckets = distribute(inserted, capacity);
      event.resize = { from, to: capacity, moved: inserted.length, relocated };
    }
    events.push(event);
  }

  return { capacity, buckets, size: inserted.length, events };
}

export interface Lookup {
  key: string;
  hash: number;
  bucket: number;
  /** 체인에서 비교한 키의 수 */
  comparisons: number;
  found: boolean;
}

/** 버킷으로 곧장 간 뒤, 체인을 앞에서부터 하나씩 비교한다 */
export function lookup(table: Table, key: string): Lookup {
  const hash = hashOf(key);
  const bucket = hash % table.capacity;
  const chain = table.buckets[bucket]!;
  const at = chain.indexOf(key);
  return { key, hash, bucket, comparisons: at === -1 ? chain.length : at + 1, found: at !== -1 };
}

export interface Stats {
  size: number;
  capacity: number;
  /** 적재율 = 항목 수 ÷ 버킷 수 */
  load: number;
  longest: number;
  /** 들어 있는 키를 하나씩 모두 찾아볼 때 키 비교 횟수의 평균 */
  avgHit: number;
  /** 한 번이라도 충돌한(체인의 둘째 이후에 놓인) 항목 수 */
  chained: number;
}

export function statsOf(table: Table): Stats {
  let total = 0;
  let longest = 0;
  let chained = 0;
  for (const chain of table.buckets) {
    // 체인의 k 번째 키는 k 번 비교해야 찾는다: 1 + 2 + … + len
    total += (chain.length * (chain.length + 1)) / 2;
    longest = Math.max(longest, chain.length);
    chained += Math.max(0, chain.length - 1);
  }
  return {
    size: table.size,
    capacity: table.capacity,
    load: table.size / table.capacity,
    longest,
    avgHit: table.size === 0 ? 0 : total / table.size,
    chained,
  };
}
