/**
 * Git 그림의 내용: 커밋 그래프가 명령어마다 어떻게 바뀌는지를 장면 목록으로 적는다.
 * 앞의 네 장면은 공통이고, 그 뒤가 "머지로 합치기" 와 "리베이스로 합치기" 로 갈린다.
 */

export type BranchName = 'main' | 'feature';
export type Tone = 'main' | 'feature' | 'merge';

export interface Commit {
  id: string;
  x: number;
  y: number;
  tone: Tone;
  /** 부모 커밋 (머지 커밋은 둘) */
  parents: string[];
}

const MAIN_Y = 112;
const FEATURE_Y = 222;

export const COMMITS: Record<string, Commit> = {
  A: { id: 'A', x: 90, y: MAIN_Y, tone: 'main', parents: [] },
  B: { id: 'B', x: 196, y: MAIN_Y, tone: 'main', parents: ['A'] },
  C: { id: 'C', x: 302, y: FEATURE_Y, tone: 'feature', parents: ['B'] },
  D: { id: 'D', x: 408, y: FEATURE_Y, tone: 'feature', parents: ['C'] },
  E: { id: 'E', x: 408, y: MAIN_Y, tone: 'main', parents: ['B'] },
  M: { id: 'M', x: 564, y: MAIN_Y, tone: 'merge', parents: ['E', 'D'] },
  "C'": { id: "C'", x: 514, y: MAIN_Y, tone: 'feature', parents: ['E'] },
  "D'": { id: "D'", x: 620, y: MAIN_Y, tone: 'feature', parents: ["C'"] },
};

export interface Scene {
  /** 이 장면을 만든 명령어 */
  command: string;
  title: string;
  body: string;
  /** 보이는 커밋 */
  commits: string[];
  /** 어떤 이름표도 가리키지 않아 버려진 커밋 */
  orphans?: string[];
  /** 각 브랜치 이름표가 붙은 커밋 */
  branches: Partial<Record<BranchName, string>>;
  /** HEAD 가 가리키는 브랜치 */
  head: BranchName;
}

const SHARED: Scene[] = [
  {
    command: 'git log',
    title: '커밋은 점, 브랜치는 이름표',
    body: '커밋 하나는 그 시점의 프로젝트 전체를 찍은 사진이고, 저마다 바로 앞 커밋을 가리킵니다. 브랜치는 그 가운데 하나에 붙은 이름표입니다.',
    commits: ['A', 'B'],
    branches: { main: 'B' },
    head: 'main',
  },
  {
    command: 'git switch -c feature',
    title: '브랜치를 만든다는 것',
    body: '같은 커밋에 이름표를 하나 더 붙였을 뿐입니다. 파일을 복사하지 않으므로 순식간에 끝납니다. HEAD는 지금 내가 올라탄 이름표를 가리킵니다.',
    commits: ['A', 'B'],
    branches: { main: 'B', feature: 'B' },
    head: 'feature',
  },
  {
    command: 'git commit  (두 번)',
    title: '커밋하면 이름표가 따라 움직인다',
    body: '새 커밋이 생길 때마다 HEAD가 가리키는 이름표만 앞으로 옮겨 갑니다. main 이름표는 제자리에 남아 있습니다.',
    commits: ['A', 'B', 'C', 'D'],
    branches: { main: 'B', feature: 'D' },
    head: 'feature',
  },
  {
    command: 'git switch main && git pull',
    title: '그 사이 main도 움직였다',
    body: '동료의 작업 E가 main에 들어왔습니다. 두 줄기가 B에서 갈라진 상태입니다. 이것을 다시 하나로 합치는 방법이 두 가지 있습니다.',
    commits: ['A', 'B', 'C', 'D', 'E'],
    branches: { main: 'E', feature: 'D' },
    head: 'main',
  },
];

export type Ending = 'merge' | 'rebase';

export const ENDINGS: Record<Ending, { label: string; scenes: Scene[] }> = {
  merge: {
    label: '머지로 합치기',
    scenes: [
      {
        command: 'git merge feature',
        title: '머지: 두 줄기를 묶는 커밋을 만든다',
        body: '부모가 둘인 커밋 M이 새로 생깁니다. C와 D는 손대지 않고 그대로 둡니다. 갈라졌다가 여기서 합쳤다는 사실이 역사에 그대로 남습니다.',
        commits: ['A', 'B', 'C', 'D', 'E', 'M'],
        branches: { main: 'M', feature: 'D' },
        head: 'main',
      },
    ],
  },
  rebase: {
    label: '리베이스로 합치기',
    scenes: [
      {
        command: 'git switch feature && git rebase main',
        title: '리베이스: 커밋을 새 자리에 다시 만든다',
        body: "feature의 커밋을 main의 끝인 E 뒤에 하나씩 다시 적용합니다. 바뀐 내용은 같아도 부모가 달라졌으므로 C'와 D'는 새 커밋입니다. 원래의 C와 D는 이름표를 잃고 버려집니다.",
        commits: ['A', 'B', 'C', 'D', 'E', "C'", "D'"],
        orphans: ['C', 'D'],
        branches: { main: 'E', feature: "D'" },
        head: 'feature',
      },
      {
        command: 'git switch main && git merge feature',
        title: '이름표만 앞으로 옮긴다',
        body: "main에서 feature까지 한 줄로 이어져 있으므로 새 커밋을 만들 필요가 없습니다. main 이름표를 D'로 옮기기만 하면 됩니다(fast-forward). 역사는 처음부터 한 줄이었던 것처럼 보입니다.",
        commits: ['A', 'B', 'C', 'D', 'E', "C'", "D'"],
        orphans: ['C', 'D'],
        branches: { main: "D'", feature: "D'" },
        head: 'main',
      },
    ],
  },
};

/** 두 줄기가 갈라진 장면의 번호. 합치는 방법을 바꾸면 여기서부터 다시 보여 준다. */
export const FORK_SCENE = SHARED.length - 1;

export function scenesFor(ending: Ending): Scene[] {
  return [...SHARED, ...ENDINGS[ending].scenes];
}
