/**
 * 미리보기할 수 있는 그림 컴포넌트 목록과, 각 그림이 어느 글에서 어떤 속성으로 쓰이는지.
 * 파일을 새로 만들면 저절로 목록에 들어온다.
 */
import type { ComponentType } from 'react';

type Loader = () => Promise<{ default: ComponentType<Record<string, unknown>> }>;

const modules = import.meta.glob<{ default: ComponentType<Record<string, unknown>> }>('../src/components/viz/**/*.tsx');

/** 'spring/ConnectionPoolSim' → 불러오는 함수 */
export const COMPONENTS: Record<string, Loader> = {};
for (const [path, load] of Object.entries(modules)) {
  const id = path.replace('../src/components/viz/', '').replace(/\.tsx$/, '');
  // 공용 부품과, 겉 컴포넌트가 따로 불러 쓰는 3D 장면 파일은 혼자 띄우는 대상이 아니다.
  if (id.startsWith('shared/') || id.endsWith('Scene')) continue;
  COMPONENTS[id] = load;
}
export const COMPONENT_IDS = Object.keys(COMPONENTS).sort();

export interface Usage {
  /** 글 파일 이름 (확장자 없이) */
  post: string;
  component: string;
  /** 글에 적힌 속성 그대로 (client:* 제외) */
  attrs: string;
  props: Record<string, unknown>;
  /** 속성을 읽지 못했을 때의 이유 */
  error?: string;
}

/** JSX 속성 문자열을 객체로 바꾼다. 예: `size={8} board="propagation" dense` */
export function parseAttrs(src: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  let i = 0;
  while (i < src.length) {
    while (i < src.length && /\s/.test(src.charAt(i))) i++;
    const name = /^[A-Za-z_][\w:-]*/.exec(src.slice(i))?.[0];
    if (!name) break;
    i += name.length;
    let value: unknown = true;
    if (src.charAt(i) === '=') {
      i++;
      const quote = src.charAt(i);
      if (quote === '"' || quote === "'") {
        const end = src.indexOf(quote, i + 1);
        value = src.slice(i + 1, end);
        i = end + 1;
      } else if (quote === '{') {
        let depth = 0;
        let j = i;
        for (; j < src.length; j++) {
          if (src.charAt(j) === '{') depth++;
          else if (src.charAt(j) === '}' && --depth === 0) break;
        }
        // 개발용 도구라서 글에 적힌 식을 그대로 계산한다.
        value = new Function(`return (${src.slice(i + 1, j)});`)();
        i = j + 1;
      }
    }
    if (!name.includes(':')) out[name] = value;
  }
  return out;
}

const posts = import.meta.glob<string>('../src/content/posts/*.mdx', { query: '?raw', import: 'default', eager: true });

export const USAGES: Usage[] = [];
for (const [path, text] of Object.entries(posts)) {
  const post = path.replace('../src/content/posts/', '').replace(/\.mdx$/, '');
  const imported = new Map<string, string>();
  for (const m of text.matchAll(/^import\s+(\w+)\s+from\s+'@\/components\/viz\/([^']+)';/gm)) {
    imported.set(m[1]!, m[2]!.replace(/\.tsx?$/, ''));
  }
  // 속성 안에 < > 가 없다고 보고, 다른 태그(<Figure …>)를 넘어가며 잡지 않게 한다.
  for (const m of text.matchAll(/<([A-Z]\w*)\b([^<>]*?)\/>/g)) {
    const component = imported.get(m[1]!);
    if (!component) continue;
    const attrs = m[2]!.replace(/client:\w+/g, '').replace(/\s+/g, ' ').trim();
    try {
      USAGES.push({ post, component, attrs, props: parseAttrs(attrs) });
    } catch (e) {
      USAGES.push({ post, component, attrs, props: {}, error: String(e) });
    }
  }
}
USAGES.sort((a, b) => a.component.localeCompare(b.component) || a.post.localeCompare(b.post));
