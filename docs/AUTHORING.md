# 글 작성 안내서

techCanvas에 글 한 편을 추가할 때 지키는 기준입니다. 사람이 쓰든 에이전트가 쓰든 같습니다.
먼저 [README.md](../README.md)의 "폴더 구조"와 "새 그림 만들기"를 읽고 오세요.

## 1. 글 한 편의 산출물

| 파일 | 내용 |
| --- | --- |
| `src/content/posts/<slug>.mdx` | 글 본문 |
| `src/components/viz/<영역>/<이름>.tsx` | 그림 컴포넌트 |
| `src/components/viz/<영역>/<이름>.css` | 그 그림 전용 스타일 (필요할 때) |
| `src/components/viz/<영역>/<이름>.ts` | 그림의 계산·데이터 (화면과 무관한 순수 함수) |

글 한 편에는 **직접 만져 볼 수 있는 그림이 적어도 하나** 있어야 합니다. 이 블로그의 존재 이유입니다.

### 손대지 않는 파일

여러 글을 동시에 쓰는 경우가 있어서 아래 파일은 글 작성자가 고치지 않습니다. 고쳐야 할 것이 있으면 보고에 적습니다.

- `src/content.config.ts`, `src/lib/*`, `src/components/site/*`, `src/layouts/*`, `src/pages/*`
- `src/styles/*`, `src/components/viz/shared/*`
- `README.md`, `package.json`, `astro.config.mjs`, `vizlab/*`

같은 이유로 `astro dev`, `astro build`, `astro check`, `npm install`은 실행하지 않습니다. 동시에 돌리면 서로의 캐시를 깨뜨립니다. 타입 확인은 `npx tsc --noEmit -p tsconfig.json`으로 하고, 자기 파일에서 난 오류만 봅니다. 그림을 눈으로 확인할 때는 아래 6장의 vizlab을 씁니다. 미리보기 환경을 따로 만들지 않습니다.

## 2. 머리말

```mdx
---
title: 글 제목
description: 목록 카드와 글 머리에 나오는 두세 문장.
date: 2026-12-01T09:00:00+09:00
category: spring
visuals: [애니메이션, 인터랙티브]
---

import Figure from '@/components/Figure.astro';
import MyViz from '@/components/viz/spring/MyViz';
```

- `category`는 `ai | spring | database | web | algorithm | infra | devtools | runtime` 중 하나.
- `visuals`는 `애니메이션 | 인터랙티브 | 3D` 중에서.
- `thumb`은 적지 않습니다. 썸네일은 나중에 한꺼번에 붙입니다.

## 3. 글의 짜임

1. **도입.** 이 주제가 왜 헷갈리는지, 글로만 읽으면 무엇이 안 그려지는지. 서너 문단을 넘기지 않습니다.
2. **그림.** 설명보다 그림이 먼저 나옵니다.
3. **그림에서 볼 것.** 독자가 직접 해 볼 실험이나 눈여겨볼 지점.
4. **심화.** 원리, 내부 구조, 숫자. 깊이 들어가도 됩니다.
5. **실무.** 자주 빠지는 함정, 직접 확인하는 방법(명령어, 설정, 로그).
6. **맺음.** 관련 글로 이어지는 링크.

본문 분량은 한글 2,500~4,500자가 적당합니다. 표 한두 개, 코드 블록 한두 개를 넣되 코드가 글을 대신하게 하지는 않습니다.

그림을 넣는 방법:

```mdx
<Figure caption="그림 설명. 번호는 자동으로 붙습니다. 단순화한 부분이 있으면 여기에 밝힙니다.">
  <MyViz client:visible />
</Figure>
```

`client:visible`을 빼면 그림이 움직이지 않습니다.

독자는 글 머리의 "읽는 방식"에서 책처럼 보기를 고를 수 있습니다. 글은 화면 높이의 쪽으로 나뉘어 ←, → 키, 휠, 손가락 밀기로 넘깁니다. 넓은 화면(80rem 이상)에서는 그림이 왼쪽에 고정되고 좁은 화면에서는 아래 막대의 "그림" 버튼으로 그림 판을 올려 봅니다. 빌드할 때 본문이 그림 단위의 구간으로 묶이고(astro.config.mjs의 `rehypeFigureSections`) 지금 쪽이 속한 구간의 그림이 왼쪽에 나옵니다. 그래서 `<Figure>`는 목록이나 다른 요소 안에 넣지 말고 본문 맨 바깥에 둡니다. 그림 바로 앞의 소제목부터는 그 그림과 같은 구간에 들어갑니다. 그림 밑의 "그림에서 볼 것"처럼 그림을 보며 읽을 글은 그 그림 뒤, 다음 그림 앞에 씁니다. 쪽 사이에서 잘리지 않도록 코드 블록과 표는 한 화면 높이를 넘지 않게 씁니다.

## 4. 어투

합니다체로 씁니다. 그리고 아래는 AI가 쓴 글에서 유독 눈에 띄는 버릇이라 피합니다.

- **연결어미 뒤 쉼표를 찍지 않습니다.** "-고,", "-며,", "-어서,", "-니,", "-므로,", "-지만," 처럼 어미 바로 뒤에 붙는 쉼표가 대상입니다. 기존 글을 윤문했을 때 고칠 것이 거의 이것뿐이었습니다.
- "A가 아니라 B입니다" 꼴의 대비는 글 전체에서 두 번을 넘기지 않습니다.
- "~라는 점입니다", "~는 것입니다", "~일 뿐입니다", "~는 이유입니다"로 문단을 닫는 일이 반복되지 않게 합니다.
- "정리하면", "핵심은", "중요한 것은", "눈여겨볼 점은", "여기서 ~가 나옵니다" 같은 예고 문구를 줄이고 바로 말합니다.
- 무엇이든 셋으로 묶어 나열하는 버릇을 경계합니다. 둘이면 둘, 넷이면 넷으로 씁니다.
- 스스로 묻고 답하는 문장("~일까요.")은 한 글에 한 번까지.
- 굵은 글씨는 문단에 하나 이하. 목록의 모든 항목을 굵은 머리말로 시작하지 않습니다.
- 줄표(—)와 이모지를 쓰지 않습니다.
- 문장 길이를 섞습니다. 비슷한 길이의 문장이 네 개 이상 이어지면 하나를 쪼개거나 합칩니다.
- 독자를 추켜세우거나("좋은 질문입니다") 글의 구성을 안내하는 문장("이 글에서는 ~를 살펴봅니다")을 쓰지 않습니다.

비유는 한 글에 하나만, 끝까지 맞아떨어지는 것으로 고릅니다.

## 5. MDX에서 깨지는 것들

- 닫는 `**` 바로 앞이 문장부호이고 바로 뒤에 한글이 붙으면 굵은 글씨가 풀리지 않고 별표가 그대로 보입니다. `**…입니다.**그래서`는 안 되고 `**…입니다.** 그래서`는 됩니다. `**단어**입니다`처럼 글자로 끝나면 괜찮습니다.
- 코드 블록과 백틱 밖의 본문에는 `{`, `}`, `<`, `>`를 쓰지 않습니다. MDX가 코드로 해석합니다.
- 표의 칸 안에 `|`를 쓰지 않습니다.
- 다른 글로 가는 링크는 `[글자](/posts/<slug>/)` 형식입니다. 사이트는 `/techCanvas/` 아래에 배포되지만, 본문 링크에는 빌드할 때 그 경로가 자동으로 붙으므로 적지 않습니다.
- 컴포넌트(`.astro`, `.tsx`)에서 내부 링크를 만들 때는 `/posts/…`를 그대로 쓰지 말고 `src/lib/url.ts`의 `withBase('/posts/…')`를 거칩니다.

## 6. 그림 컴포넌트

### 뼈대

```tsx
<div className="viz xx" ref={rootRef}>
  <div className="viz-toolbar">조작부: 슬라이더, 선택 버튼, 범례</div>
  <div className="viz-stage">SVG 또는 HTML로 그린 장면</div>
  <div className="viz-panel">지금 무슨 일이 일어나는지 설명</div>
  <StepControls stepper={stepper} />
</div>
```

쓸 수 있는 공용 클래스는 [viz.css](../src/styles/viz.css)에 있습니다. 자주 쓰는 것: `viz-seg`(선택 버튼 묶음, `aria-pressed`로 선택 표시), `viz-field`와 `viz-range`(슬라이더), `viz-legend`(범례), `viz-step__head`·`viz-chip`·`viz-step__title`·`viz-step__body`(설명 패널), `viz-readout`(숫자 표시), `viz-btn`(버튼), `viz-stage--scroll`(가로 스크롤 허용).

### 공용 부품

| 가져오는 곳 | 쓰임 |
| --- | --- |
| `../shared/useStepper` 의 `useStepper(total, { interval })` | 단계 번호와 재생 상태. `step`, `playing`, `atEnd`, `goTo(n)`, `restart()`, `playFrom(n)`, `toggle()` |
| 같은 파일의 `useAutoStart(ref, start, enabled)` | 그림이 화면에 들어오면 한 번 `start`를 부른다. 움직임 줄이기 설정이면 부르지 않는다 |
| `../shared/StepControls` | 이전·재생·다음 버튼. `variant="dots"`(단계가 적을 때)나 `"slider"`(프레임이 많을 때) |
| `../shared/FlowDiagram` | 상자 사이로 무언가 오가는 흐름도. 상자·길·단계를 데이터로 넘기면 끝 |

본보기로 읽을 파일:

- 흐름도(데이터만): [FilterInterceptor.tsx](../src/components/viz/spring/FilterInterceptor.tsx), [AgentLoop.tsx](../src/components/viz/agent/AgentLoop.tsx)
- 단계별 SVG 그림: [TomcatRequestPath.tsx](../src/components/viz/spring/TomcatRequestPath.tsx)와 [tomcatPath.ts](../src/components/viz/spring/tomcatPath.ts)
- 프레임을 미리 계산해 훑는 그림: [BTreeIndex.tsx](../src/components/viz/db/BTreeIndex.tsx)와 [btree.ts](../src/components/viz/db/btree.ts)
- 실시간 시뮬레이션: [ThreadPoolSim.tsx](../src/components/viz/spring/ThreadPoolSim.tsx)와 [threadPool.ts](../src/components/viz/spring/threadPool.ts)

### 규칙

- **색은 변수로만.** `var(--s1)` 파랑, `var(--s2)` 주황, `var(--s3)` 청록. 이 셋은 색각 이상이 있어도 구분되도록 검증한 조합입니다. 네 번째 구분이 필요하면 색을 늘리지 말고 모양, 글자 라벨, `var(--neutral-fill)`, `var(--ink)`를 씁니다. 좋음·나쁨은 `var(--good)`, `var(--critical)`에 글자나 기호를 함께 붙입니다. 글자색은 `var(--ink)`, `var(--ink-2)`, `var(--ink-3)`, 선은 `var(--line)`, `var(--line-strong)`, 바탕은 `var(--surface)`, `var(--surface-2)`.
- **밝은 테마와 어두운 테마 모두에서 보여야 합니다.** 색을 직접 적지 않으면 저절로 됩니다. 색 바탕 위의 글자만 `#fff`로 적습니다.
- **계산과 화면을 나눕니다.** 알고리즘, 시뮬레이션, 단계 데이터는 React와 무관한 `.ts` 파일에 둡니다. 그래야 숫자를 따로 돌려서 검증할 수 있습니다.
- **글에 쓰는 숫자는 실제로 돌려서 얻습니다.** 예:

  ```bash
  node --experimental-strip-types --no-warnings check.mjs
  ```

  `check.mjs` 안에서는 `import { ... } from 'file:///C:/.../src/components/viz/<영역>/<이름>.ts'`처럼 절대 경로의 file URL로 가져옵니다. 검산 스크립트는 프로젝트 폴더가 아니라 임시 폴더에 둡니다.
- **처음 화면은 서버와 브라우저에서 같아야 합니다.** `Math.random()`, `Date.now()`, `window`는 이벤트 처리나 `useEffect` 안에서만 씁니다. 무작위가 필요하면 시드가 있는 난수를 씁니다.
- **타이머는 반드시 정리합니다.** `useEffect`에서 만든 `setInterval`, `setTimeout`은 정리 함수에서 지웁니다.
- **SVG는 `viewBox` 폭 720~760으로 그리고** CSS에서 `min-width: 600px` 안팎을 주어 좁은 화면에서는 가로로 밀어 보게 합니다(`viz-stage--scroll`). 글자는 11px 이상.
- **그림 파일과 계산 파일의 이름을 대소문자만 다르게 짓지 않습니다.** `Foo.tsx`와 `foo.ts`를 같이 두면 Windows에서 `import Foo from '.../Foo'`가 계산 파일로 풀려 그림이 깨집니다. `ThreadPoolSim.tsx`와 `threadPool.ts`처럼 이름 자체를 다르게 짓습니다.
- **CSS 클래스에는 그림마다 고유한 두세 글자 접두어를 붙입니다**(`ts-`, `tp-`, `bt-`처럼). 기존 접두어와 겹치지 않게 합니다.
- **타입 검사가 엄격합니다.** 배열을 번호로 꺼내면 `undefined`일 수 있다고 보므로 `arr[i]!`처럼 씁니다. CSS 변수를 `style`에 넣을 때는 `as CSSProperties`를 붙입니다.
- **조작할 수 있는 것은 `<button>`이나 `<input>`으로 만들고** 그림에는 `aria-label`로 지금 상태를 글로 적습니다.

### 화면으로 확인하기: vizlab

그림 하나만 글 페이지와 같은 글꼴·색·폭으로 띄워 보는 공용 미리보기입니다. 사이트(`astro dev`)와 따로 돌아서 다른 사람의 글이 깨져 있어도 영향을 받지 않고, 여러 작성자가 서버 하나를 같이 씁니다.

1. 먼저 `http://localhost:4399/`가 열리는지 봅니다. 열리면 이미 누가 띄워 둔 것이니 그대로 씁니다.
2. 안 열리면 `npm run viz`를 백그라운드로 **한 번만** 띄웁니다. 포트가 이미 쓰이고 있다는 오류가 나면 다른 사람이 막 띄운 것이니 1번으로 돌아갑니다. 새 파일은 서버를 다시 띄우지 않아도 목록에 저절로 들어옵니다.
3. 브라우저 창을 쓸 때는 새 탭을 열어서 씁니다. 다른 사람이 쓰는 탭(특히 `seed`)을 다른 주소로 옮기지 않습니다.

주소:

| 주소 | 쓰임 |
| --- | --- |
| `http://localhost:4399/?c=spring/ConnectionPoolSim` | 고르는 화면. 테마, 화면 폭(375·768·넓은 화면), 글에서 쓰는 속성을 버튼으로 바꿔 봅니다 |
| `http://localhost:4399/frame.html?c=spring/ConnectionPoolSim&theme=dark` | 그림만 있는 화면. 캡처하거나 자동으로 확인할 때 씁니다 |
| 위 주소 끝에 `&props={"board":"propagation"}` | 글에서 넘기는 속성을 똑같이 넣어 봅니다 (JSON) |

`c=`에는 `src/components/viz/` 아래 경로를 확장자 없이 적습니다. 그림만 있는 화면에서는 결과가 `window.__vizlab`에 담깁니다.

```js
window.__vizlab
// { status: 'ok' | 'error', errors: [...], ssr: 'same' | 'differs' | 'error: …' }
```

- `status`가 `error`이면 그림 위에 빨간 상자로 오류 내용이 나옵니다.
- `ssr`이 `differs`이면 서버에서 두 번 그린 결과가 서로 다르다는 뜻입니다. 처음 화면에 무작위 값이나 현재 시각을 썼을 가능성이 높고, 실제 글에서는 화면이 어긋납니다.
- 휴대폰 폭은 고르는 화면의 "휴대폰 375" 버튼으로 봅니다. 그림이 iframe 안에 그려지므로 좁은 화면용 CSS까지 그대로 적용됩니다.

여기서 확인한 것은 그림 단독의 모습입니다. 글 본문 안에서의 최종 확인은 글을 모은 뒤 통합 단계에서 한 번에 합니다.

## 7. 정확성

- 사실은 공식 문서로 확인합니다. 기억에 의존해 버전, 기본값, 옵션 이름을 쓰지 않습니다. 확인하지 못한 것은 쓰지 않거나 "버전과 설정에 따라 다르다"고 밝힙니다.
- 그림이 단순화한 부분은 캡션이나 본문에 적습니다. 실제 모델이나 시스템의 출력이 아닌 예시 값은 예시라고 밝힙니다.
- 그림 속 숫자와 본문의 숫자가 일치해야 합니다.

## 8. 끝내고 보고할 것

- 만든 파일 목록
- 돌려 본 검산과 그 결과
- 확인한 출처
- 공용 파일에 필요한 변경(있다면)
- 자신 없는 부분
