import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

export interface StepperOptions {
  /** 자동 재생 시 한 단계에 머무는 시간(ms) */
  interval?: number;
  /** 끝까지 가면 처음으로 돌아가 계속 재생 */
  loop?: boolean;
}

export interface Stepper {
  step: number;
  total: number;
  playing: boolean;
  atEnd: boolean;
  goTo: (n: number) => void;
  next: () => void;
  prev: () => void;
  toggle: () => void;
  /** 처음부터 재생 */
  restart: () => void;
  /** n 번째 단계부터 재생 */
  playFrom: (n: number) => void;
  pause: () => void;
}

/**
 * "단계를 넘기며 보는 그림"의 공통 상태.
 * 수동 이동(goTo/next/prev)은 자동 재생을 멈춘다.
 */
export function useStepper(total: number, { interval = 1800, loop = false }: StepperOptions = {}): Stepper {
  const last = Math.max(0, total - 1);
  const [rawStep, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const step = Math.min(rawStep, last);

  useEffect(() => {
    if (!playing) return;
    const id = window.setTimeout(() => {
      if (step < last) setStep(step + 1);
      else if (loop) setStep(0);
      else setPlaying(false);
    }, interval);
    return () => window.clearTimeout(id);
  }, [playing, step, last, loop, interval]);

  const goTo = useCallback(
    (n: number) => {
      setPlaying(false);
      setStep(Math.max(0, Math.min(last, n)));
    },
    [last],
  );

  const playFrom = useCallback((n: number) => {
    // 단계 수가 같은 순간에 바뀔 수 있으므로 여기서는 자르지 않는다 (읽을 때 범위 안으로 맞춘다)
    setStep(Math.max(0, n));
    setPlaying(true);
  }, []);

  const restart = useCallback(() => playFrom(0), [playFrom]);

  const toggle = useCallback(() => {
    if (playing) {
      setPlaying(false);
    } else {
      if (step >= last) setStep(0);
      setPlaying(true);
    }
  }, [playing, step, last]);

  return {
    step,
    total,
    playing,
    atEnd: step >= last,
    goTo,
    next: () => goTo(step + 1),
    prev: () => goTo(step - 1),
    toggle,
    restart,
    playFrom,
    pause: () => setPlaying(false),
  };
}

/**
 * 그림이 화면에 들어오면 한 번만 `start` 를 부른다 (GIF 처럼 저절로 움직이기 시작).
 * "동작 줄이기" 설정을 켠 사용자에게는 자동 재생하지 않는다.
 */
export function useAutoStart(ref: RefObject<HTMLElement | null>, start: () => void, enabled = true) {
  const started = useRef(false);
  const startRef = useRef(start);
  startRef.current = start;

  useEffect(() => {
    const el = ref.current;
    if (!enabled || started.current || !el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && !started.current) {
          started.current = true;
          io.disconnect();
          startRef.current();
        }
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, enabled]);
}
