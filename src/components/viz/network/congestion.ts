/**
 * TCP 혼잡 제어(리노 방식)를 왕복(RTT) 단위로 끊어 세는 시뮬레이션. 화면과 무관한 순수 함수만 둔다.
 *
 * 단순화한 것:
 *  - 한 왕복에 cwnd 만큼(소수점 아래 버림) 한꺼번에 보내고, 손실 여부는 그 왕복 단위로 판단한다.
 *  - 병목 링크 하나와 그 앞 라우터 버퍼 하나만 있다. 한 왕복에 파이프(BDP)만큼은 바로 실리고,
 *    넘치는 것은 버퍼에 줄을 서고, 버퍼까지 넘치면 버린다.
 *  - 한 왕복에 여러 개를 잃어도 줄이는 것은 한 번이다. 받는 쪽 윈도우는 충분히 크다고 본다.
 *  - 재전송 타이머가 끝나기를 기다리는 시간은 한 왕복으로 줄였다.
 */

export type Detect = 'dupack' | 'timeout';

/** 초기 윈도우 (RFC 6928: 10 세그먼트) */
export const IW = 10;
/** 그림이 보여 주는 왕복 수 */
export const ROUNDS = 80;
export const PIPE_MIN = 20;
export const PIPE_MAX = 80;
export const DEFAULT_PIPE = 40;
export const BUFFER_MAX = 80;
export const DEFAULT_BUFFER = 20;

export type Phase = 'slow' | 'avoid' | 'recovery' | 'wait';

export interface Round {
  /** 0부터 세는 왕복 번호 */
  r: number;
  phase: Phase;
  /** 이번 왕복을 시작할 때의 cwnd (세그먼트) */
  cwnd: number;
  /** 이번 왕복을 시작할 때의 ssthresh. 처음에는 Infinity */
  ssthresh: number;
  /** 이번 왕복에 보낸 수 */
  sent: number;
  /** 파이프(링크)에 실린 수 */
  inPipe: number;
  /** 버퍼에 줄을 선 수 */
  queued: number;
  /** 버린 수 */
  dropped: number;
  /** 받는 쪽에 닿은 수 */
  delivered: number;
  /** 이번 왕복에 걸린 시간 (빈 망의 왕복 시간을 1로 둔 배수). 버퍼에 줄을 서면 길어진다. */
  dur: number;
  /** 이번 왕복까지 누적 */
  totalDropped: number;
  totalDelivered: number;
  totalTime: number;
}

export function simulate(pipe: number, buffer: number, detect: Detect, rounds = ROUNDS, iw = IW): Round[] {
  const out: Round[] = [];
  let cwnd = iw;
  let ssthresh = Infinity;
  let waiting = false;
  let recovering = false;
  let totalDropped = 0;
  let totalDelivered = 0;
  let totalTime = 0;

  for (let r = 0; r < rounds; r++) {
    if (waiting) {
      // 타임아웃: ACK 가 끊긴 채 타이머가 끝나기를 기다린다
      totalTime += 1;
      out.push({ r, phase: 'wait', cwnd, ssthresh, sent: 0, inPipe: 0, queued: 0, dropped: 0, delivered: 0, dur: 1, totalDropped, totalDelivered, totalTime });
      waiting = false;
      continue;
    }
    const sent = Math.floor(cwnd);
    const delivered = Math.min(sent, pipe + buffer);
    const dropped = sent - delivered;
    const inPipe = Math.min(sent, pipe);
    const queued = Math.max(0, delivered - pipe);
    const dur = Math.max(1, delivered / pipe);
    totalDropped += dropped;
    totalDelivered += delivered;
    totalTime += dur;
    const phase: Phase = recovering ? 'recovery' : cwnd < ssthresh ? 'slow' : 'avoid';
    out.push({ r, phase, cwnd, ssthresh, sent, inPipe, queued, dropped, delivered, dur, totalDropped, totalDelivered, totalTime });
    recovering = false;

    if (dropped > 0) {
      // RFC 5681 식 (4): ssthresh = max(FlightSize / 2, 2*SMSS)
      ssthresh = Math.max(Math.floor(sent / 2), 2);
      if (detect === 'dupack') {
        // 빠른 재전송 뒤 빠른 회복이 끝나면 cwnd = ssthresh
        cwnd = ssthresh;
        recovering = true;
      } else {
        // 타임아웃이면 cwnd 를 손실 윈도우(1 세그먼트)로
        cwnd = 1;
        waiting = true;
      }
    } else if (cwnd < ssthresh) {
      // 느린 시작: 왕복마다 두 배, ssthresh 에서 멈춘다
      cwnd = Math.min(cwnd * 2, ssthresh);
    } else {
      // 혼잡 회피: 왕복마다 1 세그먼트
      cwnd += 1;
    }
  }
  return out;
}

/** 지금까지의 링크 사용률: 받는 쪽에 닿은 양 ÷ (파이프 × 걸린 시간) */
export function utilization(rounds: Round[], pipe: number, upto: number): number {
  const last = rounds[Math.min(upto, rounds.length - 1)];
  if (!last || last.totalTime === 0) return 0;
  return last.totalDelivered / (pipe * last.totalTime);
}

/** 손실이 없을 때 느린 시작만으로 segments 개를 다 보내는 데 걸리는 왕복 수 */
export function slowStartRounds(segments: number, iw = IW): number {
  let sent = 0;
  let cwnd = iw;
  let rounds = 0;
  while (sent < segments) {
    sent += cwnd;
    cwnd *= 2;
    rounds++;
  }
  return rounds;
}

/** 대역폭(Mbps)과 왕복 시간(ms)의 곱을 바이트와 세그먼트 수로 */
export function bdp(mbps: number, rttMs: number, mss = 1460): { bytes: number; segments: number } {
  const bytes = (mbps * 1e6 * (rttMs / 1000)) / 8;
  return { bytes, segments: bytes / mss };
}

/** RFC 6928 식 (1): 초기 윈도우 바이트 = min(10*MSS, max(2*MSS, 14600)) */
export function initialWindowBytes(mss: number): number {
  return Math.min(10 * mss, Math.max(2 * mss, 14600));
}
