/**
 * 대화가 길어질 때 매 요청에 무엇이 실려 가는지 계산한다.
 * 모델은 지난 대화를 기억하지 못하므로, 요청마다 지금까지의 대화를 통째로 다시 보낸다.
 * 토큰 수는 미리 정해 둔 예시 값이다.
 */

export const SYSTEM = 200;
/** 답을 쓸 자리로 창에서 비워 두는 토큰 */
export const RESERVE = 500;
export const WINDOWS = [2000, 3000, 4000, 6000, 8000, 12000];

const USER = [40, 120, 80, 200, 60, 150, 90, 300, 70, 110, 180, 60, 140, 90, 220, 80];
const MODEL = [180, 420, 300, 560, 240, 480, 350, 620, 260, 400, 520, 230, 450, 310, 580, 270];
export const TURNS = USER.length;

export type Strategy = 'drop' | 'summarize';

export interface Message {
  turn: number;
  who: 'user' | 'model';
  tokens: number;
  /** sent: 이번 요청에 그대로 실림, dropped: 버려짐, summarized: 요약 속에만 남음 */
  state: 'sent' | 'dropped' | 'summarized';
}

export interface View {
  messages: Message[];
  /** 요약문의 토큰 수 (요약 방식에서 요약이 생겼을 때만 0보다 크다) */
  summary: number;
  /** 이번 요청에 실린 입력 토큰 */
  input: number;
  /** 첫 요청부터 이번 요청까지 보낸 입력 토큰의 합 */
  cumulative: number;
  /** 첫 메시지(이름을 말한 곳)를 모델이 어떻게 보는지 */
  first: 'sent' | 'dropped' | 'summarized';
}

/** turn 번째 질문을 보내는 순간의 대화 목록 (그 질문까지, 답은 아직 없음) */
function history(turn: number): Omit<Message, 'state'>[] {
  const out: Omit<Message, 'state'>[] = [];
  for (let t = 1; t <= turn; t++) {
    out.push({ turn: t, who: 'user', tokens: USER[t - 1]! });
    if (t < turn) out.push({ turn: t, who: 'model', tokens: MODEL[t - 1]! });
  }
  return out;
}

/** 한 번의 요청에 무엇을 싣는지 정한다 */
function plan(turn: number, window: number, strategy: Strategy): Omit<View, 'cumulative'> {
  const all = history(turn);
  const budget = window - RESERVE - SYSTEM;
  const total = all.reduce((n, m) => n + m.tokens, 0);

  if (total <= budget) {
    return { messages: all.map((m) => ({ ...m, state: 'sent' })), summary: 0, input: SYSTEM + total, first: 'sent' };
  }

  // 뒤에서부터(최신부터) 담을 수 있는 만큼 담는다
  const keepFrom = (room: number) => {
    let used = 0;
    let from = all.length;
    while (from > 0 && used + all[from - 1]!.tokens <= room) used += all[--from]!.tokens;
    return { from, used };
  };

  if (strategy === 'drop') {
    const { from, used } = keepFrom(budget);
    return {
      messages: all.map((m, i) => ({ ...m, state: i >= from ? 'sent' : 'dropped' })),
      summary: 0,
      input: SYSTEM + used,
      first: from === 0 ? 'sent' : 'dropped',
    };
  }

  // 요약: 창의 절반은 최신 대화에 쓰고, 그보다 오래된 것은 15% 크기의 요약으로 바꾼다
  const { from, used } = keepFrom(Math.floor(budget / 2));
  const old = all.slice(0, from).reduce((n, m) => n + m.tokens, 0);
  const summary = Math.min(Math.round(old * 0.15), Math.floor(budget / 2));
  return {
    messages: all.map((m, i) => ({ ...m, state: i >= from ? 'sent' : 'summarized' })),
    summary,
    input: SYSTEM + summary + used,
    first: from === 0 ? 'sent' : 'summarized',
  };
}

export function view(turn: number, window: number, strategy: Strategy): View {
  let cumulative = 0;
  for (let t = 1; t < turn; t++) cumulative += plan(t, window, strategy).input;
  const now = plan(turn, window, strategy);
  return { ...now, cumulative: cumulative + now.input };
}

/** 창에 제한이 없다고 칠 때의 값 (비교용) */
export const unlimited = (turn: number) => view(turn, Number.MAX_SAFE_INTEGER, 'drop');
