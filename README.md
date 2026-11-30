# techCanvas

글만으로는 이해하기 어려운 기술 개념을 **움직이는 그림, 직접 만져 보는 그림, 3D 장면**으로 풀어 설명하는 블로그입니다.

GIF 파일을 붙이는 대신 그림을 코드로 그립니다. 그래서 독자가 재생을 멈추고, 단계를 되돌리고, 값을 바꾸고, 3D 장면을 돌려 볼 수 있습니다.

## 실행

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # dist/ 에 정적 사이트 생성
npm run check    # 타입 검사
```

## 기술 구성

| 역할 | 선택 |
| --- | --- |
| 사이트 | Astro 5 (정적 빌드) |
| 글 | MDX. 마크다운 안에 컴포넌트를 끼워 넣는다 |
| 그림 | React + SVG/CSS 애니메이션 |
| 3D | three.js, React Three Fiber, drei |
| 글꼴 | Pretendard(본문), JetBrains Mono(숫자·코드) |

Astro를 7이 아닌 5로 고정한 이유는 이 PC의 Node가 22.7이기 때문입니다. Astro 6은 Node 22.12 이상, Astro 7은 22.23 이상이 필요합니다. `@astrojs/check`와 `overrides`의 버전 고정도 같은 이유입니다. Node를 올린 뒤에는 고정을 풀고 올려도 됩니다.

## 폴더 구조

```
src/
  content/posts/        글 (.mdx). 파일 이름이 곧 주소가 된다
  content.config.ts     글 머리말(frontmatter) 형식
  lib/categories.ts     카테고리 목록 (여기에 한 줄 추가하면 탭과 페이지가 생긴다)
  layouts/              공통 HTML 뼈대
  pages/                홈, 글 페이지, 카테고리 페이지(category/[id])
  styles/
    global.css          색·글꼴 토큰, 사이트 공통 스타일
    viz.css             모든 그림이 공유하는 틀 (.viz, 컨트롤, 패널)
  components/
    Figure.astro        글 안에 그림을 넣는 틀 (번호·캡션)
    site/               홈 카드, 썸네일, 로고
    viz/
      shared/           그림 공용 부품 (아래 표)
      network/ algo/ ml/ infra/ llm/ rag/ agent/ db/ devtools/ spring/   주제별 그림
```

### 공용 부품 (`src/components/viz/shared`)

| 파일 | 하는 일 |
| --- | --- |
| `useStepper.ts` | 단계 이동·자동 재생 상태. `useAutoStart`는 화면에 들어오면 재생을 시작한다 |
| `StepControls.tsx` | 이전/재생/다음 버튼과 진행 막대(`dots`) 또는 슬라이더(`slider`) |
| `FlowDiagram.tsx` | 상자 사이로 무언가가 오가는 흐름도. **데이터만 넘기면 그림이 나온다**. `regions` 로 상자 묶음에 점선 테두리와 이름을 붙일 수 있다 |
| `SceneLabel.tsx` | 3D 장면 위에 얹는 한글 라벨 |
| `FitCamera.tsx` | 좁은 화면에서 3D 장면이 잘리지 않게 카메라를 물린다 |
| `useThemeColors.ts` | 현재 테마 색을 3D 장면에 넘겨준다 |

## 새 글 쓰기

1. `src/content/posts/` 에 `.mdx` 파일을 만든다.

   ```mdx
   ---
   title: 글 제목
   description: 목록과 글 머리에 나오는 한두 문장
   date: 2026-12-01
   category: web                 # ai | spring | database | web | algorithm | infra | devtools
   visuals: [애니메이션, 3D]     # 애니메이션 | 인터랙티브 | 3D
   thumb: network                # network | bars | surface | layers | tokens | vectors | agent | tree | graph | git | boot | nested | threads | pipeline
   ---

   import Figure from '@/components/Figure.astro';
   import MyViz from '@/components/viz/network/MyViz';

   본문은 평범한 마크다운으로 씁니다.

   <Figure caption="그림 설명. '그림 1' 같은 번호는 자동으로 붙습니다.">
     <MyViz client:visible />
   </Figure>
   ```

2. `client:visible` 을 꼭 붙인다. 그림이 화면에 들어올 때 그 그림의 코드만 내려받게 하는 지시어다. 빼면 그림이 움직이지 않는다.

3. 같은 날 글을 여러 편 올릴 때는 `date: 2026-12-01T10:00:00+09:00` 처럼 시각까지 적어 순서를 정한다.

## 카테고리

글은 머리말의 `category` 값으로 분류된다. 홈 위쪽의 탭과 `/category/<id>/` 페이지가 자동으로 만들어지고, 글이 하나도 없는 카테고리는 탭에 나오지 않는다.

| id | 이름 |
| --- | --- |
| `ai` | AI·머신러닝 |
| `spring` | Spring·Tomcat |
| `database` | 데이터베이스 |
| `web` | 웹·네트워크 |
| `algorithm` | 알고리즘 |
| `infra` | 인프라 |
| `devtools` | 개발 도구 |

새 카테고리가 필요하면 [src/lib/categories.ts](src/lib/categories.ts) 의 목록에 `{ id, name, description }` 한 줄을 추가한다. 목록의 순서가 탭의 순서다. 목록에 없는 id 를 글에 쓰면 빌드가 오류로 알려 준다.

카테고리 목록을 고친 직후에는 개발 서버를 한 번 껐다 켜는 것이 안전하다. 서버가 예전 분류를 붙잡고 있는 경우가 있다.

## 새 그림 만들기

**흐름을 설명하는 그림**이라면 코드를 새로 짤 필요가 없습니다. `viz/rag/RagPipeline.tsx` 를 복사해서 상자(`NODES`), 길(`LINKS`), 단계(`STEPS`)만 고치면 됩니다.

그 밖의 그림은 다음 뼈대를 따릅니다.

```tsx
<div className="viz" ref={rootRef}>
  <div className="viz-toolbar">…조작부(슬라이더, 선택 버튼)…</div>
  <div className="viz-stage">…SVG 또는 3D 캔버스…</div>
  <div className="viz-panel">…지금 무슨 일이 일어나는지 설명…</div>
  <StepControls stepper={stepper} />
</div>
```

지킬 것 몇 가지.

- **색은 `global.css` 의 변수만 쓴다.** `var(--s1)` 파랑, `var(--s2)` 주황, `var(--s3)` 청록. 이 셋은 색각 이상이 있어도 서로 구분되는 조합으로 검증해 둔 것이다. 네 번째 구분이 필요하면 색을 늘리지 말고 모양이나 글자 라벨을 더한다.
- **계산과 그림을 나눈다.** `algo/sorting.ts`, `ml/landscapes.ts`, `rag/embeddings.ts` 처럼 수학·데이터는 화면과 무관한 파일에 둔다. 글에 쓴 숫자가 맞는지 따로 검산하기 쉬워진다.
- **3D 장면은 따로 불러온다.** three.js 는 약 1MB라서, 겉 컴포넌트(`GradientDescent.tsx`)가 장면 파일(`GradientDescentScene.tsx`)을 `lazy()` 로 불러오게 한다.
- **처음 화면은 서버와 브라우저에서 같아야 한다.** 무작위 값은 버튼을 누른 뒤에만 쓴다(`shuffled(size, seed)` 참고).
- **움직임을 줄이도록 설정한 사용자**에게는 자동 재생을 하지 않는다. `useAutoStart` 가 처리한다.

## 들어 있는 글

| 카테고리 | 글 | 그림 |
| --- | --- | --- |
| AI·머신러닝 | AI 에이전트는 어떻게 일을 해내는가 | 도구 호출 흐름도 (13단계) |
| AI·머신러닝 | RAG와 임베딩 | 3D 임베딩 공간, RAG 흐름도 |
| AI·머신러닝 | LLM은 어떻게 문장을 만들어 내는가 | 다음 토큰 뽑기(온도 조절), 어텐션 |
| AI·머신러닝 | 경사하강법 | 3D 손실 지형 위의 공, 학습률 조절 |
| Spring·Tomcat | Spring Boot는 어떻게 Tomcat을 품는가 | 외장 Tomcat과 내장 Tomcat의 기동 순서 |
| Spring·Tomcat | Tomcat 엔진 안에서 요청이 지나가는 길 | 겹겹이 든 Engine·Host·Context·Wrapper를 통과하는 요청 |
| Spring·Tomcat | Tomcat 스레드 풀 | 요청 수·처리 시간·스레드 수를 바꾸는 시뮬레이션 |
| Spring·Tomcat | 필터와 인터셉터 | Tomcat 영역과 Spring 영역을 오가는 흐름도 |
| 데이터베이스 | 벡터 검색은 어떻게 다 보지 않고 찾을까 | 전부 비교, 그래프 탐색, 층을 나눈 그래프 |
| 데이터베이스 | 인덱스를 걸면 왜 빨라질까 | 훑어서 찾기와 B-트리로 찾기 |
| 웹·네트워크 | 주소창에 URL을 입력하면 | 브라우저·DNS·서버 사이의 요청 여정 |
| 알고리즘 | 정렬 알고리즘은 왜 속도가 다를까 | 버블 정렬 자세히 보기, 세 알고리즘 경주 |
| 인프라 | 컨테이너와 가상 머신 | 3D로 쌓아 올리는 두 탑 |
| 개발 도구 | Git 머지와 리베이스 | 명령어마다 바뀌는 커밋 그래프 |

LLM 글의 확률표와 어텐션 비율, RAG 글의 임베딩 좌표는 원리를 보여 주려고 손으로 만든 예시 값입니다. 벡터 검색 글의 점 80개도 보기 좋게 흩뿌린 예시이고, 실제 벡터는 수백 차원 이상입니다. 실제 모델이나 데이터의 출력이 아니라는 점은 각 그림의 캡션에도 적어 두었습니다. 반대로 정렬의 비교 횟수, 인덱스의 읽기 횟수, 벡터 검색의 거리 계산 횟수와 정확도는 그림 속 알고리즘을 실제로 돌려서 센 값입니다.

Spring·Tomcat 글의 스레드 풀 그림은 실제 기본값(스레드 200, 연결 8192, 운영체제 대기열 100)을 스레드 6개, 대기 자리 12개로 줄인 시뮬레이션입니다. 글에 적은 Tomcat과 Spring Boot의 기본 설정값, 구조의 정의는 Tomcat 11, Spring Boot 4.2, Spring Framework 7.1 공식 문서에서 확인한 것입니다.
