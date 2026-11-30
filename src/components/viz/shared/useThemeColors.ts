import { useEffect, useState } from 'react';

/** global.css 에 정의된 토큰 중 3D 장면에서 읽어 쓰는 것들 */
const TOKENS = [
  'page',
  'surface',
  'surface-2',
  'ink',
  'ink-2',
  'ink-3',
  'line',
  'line-strong',
  'neutral-fill',
  's1',
  's2',
  's3',
] as const;

export type ThemeColors = Record<(typeof TOKENS)[number], string> & { dark: boolean };

function read(): ThemeColors {
  const root = document.documentElement;
  const style = getComputedStyle(root);
  const out = { dark: root.dataset.theme === 'dark' } as ThemeColors;
  for (const t of TOKENS) out[t] = style.getPropertyValue(`--${t}`).trim();
  return out;
}

/**
 * WebGL 은 CSS 변수를 직접 못 쓰므로, 현재 테마의 색을 문자열로 읽어 넘겨준다.
 * 테마 토글(data-theme 변경) 시 자동으로 다시 읽는다. 클라이언트 전용.
 */
export function useThemeColors(): ThemeColors {
  const [colors, setColors] = useState(read);

  useEffect(() => {
    const mo = new MutationObserver(() => setColors(read()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, []);

  return colors;
}
