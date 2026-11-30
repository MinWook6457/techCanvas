/**
 * "가상 머신 vs 컨테이너" 그림의 내용. three.js 와 무관한 데이터만 둔다.
 * 두 탑을 아래에서 위로 한 층씩 쌓아 가며 비교한다.
 */

export type Tower = 'vm' | 'ct';
/** 색은 층의 종류를 따른다. 양쪽 탑에서 같은 종류는 같은 색. */
export type Kind = 'hw' | 'os' | 'virt' | 'app';

export interface Block {
  id: string;
  tower: Tower;
  kind: Kind;
  label: string;
  /** 좁은 화면용 짧은 이름 */
  short: string;
  /** 설명 패널에 나오는 글 */
  info: string;
  /** 중심 좌표와 크기 */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 몇 번째 단계에서 등장하는지 */
  step: number;
}

export const DEPTH = 1.5;
export const TOWER_X: Record<Tower, number> = { vm: -2.05, ct: 2.05 };
const WIDTH = 3.2;
const GAP = 0.07;
const COLUMN = (WIDTH - 2 * GAP) / 3;

interface Row {
  kind: Kind;
  label: string;
  short: string;
  info: string;
  h: number;
  step: number;
  /** true 면 한 덩어리가 아니라 세 칸으로 나뉜다 */
  split?: boolean;
}

const HARDWARE: Row = {
  kind: 'hw',
  label: '하드웨어',
  short: '하드웨어',
  info: '물리 서버 한 대. CPU, 메모리, 디스크입니다. 두 방식 모두 같은 장비에서 출발합니다.',
  h: 0.34,
  step: 0,
};

const ROWS: Record<Tower, Row[]> = {
  vm: [
    HARDWARE,
    {
      kind: 'virt',
      label: '하이퍼바이저',
      short: '하이퍼바이저',
      info: '하드웨어 한 대를 여러 대의 가짜 컴퓨터로 쪼개 줍니다. 그 위에 올라가는 운영체제는 자기가 컴퓨터 한 대를 통째로 쓰고 있다고 믿습니다.',
      h: 0.4,
      step: 1,
    },
    {
      kind: 'os',
      label: '게스트 OS',
      short: 'OS',
      info: '가상 머신마다 운영체제를 통째로 설치합니다. 커널까지 따로 쓰니 격리는 강하지만, 수 GB의 디스크와 부팅 시간이 가상 머신 수만큼 듭니다.',
      h: 0.62,
      step: 2,
      split: true,
    },
    {
      kind: 'app',
      label: '앱',
      short: '앱',
      info: '앱과 그 앱이 쓰는 라이브러리. 게스트 OS 위에서 평범한 프로그램으로 실행됩니다.',
      h: 0.52,
      step: 3,
      split: true,
    },
  ],
  ct: [
    HARDWARE,
    {
      kind: 'os',
      label: '호스트 OS',
      short: '호스트 OS',
      info: '운영체제(커널)는 이것 하나뿐입니다. 위에 올라가는 모든 컨테이너가 이 커널을 함께 씁니다.',
      h: 0.44,
      step: 1,
    },
    {
      kind: 'virt',
      label: '컨테이너 런타임',
      short: '런타임',
      info: 'Docker, containerd 같은 도구. 커널의 네임스페이스와 cgroup 기능으로 프로세스마다 보이는 파일, 네트워크, 자원을 따로 줍니다. 가짜 컴퓨터를 만드는 것이 아니라 칸막이를 치는 것입니다.',
      h: 0.4,
      step: 2,
    },
    {
      kind: 'app',
      label: '앱',
      short: '앱',
      info: '컨테이너 안에는 운영체제가 없고 앱 실행에 필요한 파일만 들어 있습니다. 호스트에서 보면 그냥 프로세스 하나라서 1초 안팎이면 뜹니다.',
      h: 0.52,
      step: 3,
      split: true,
    },
  ],
};

function build(): Block[] {
  const blocks: Block[] = [];
  for (const tower of ['vm', 'ct'] as const) {
    let floor = 0;
    ROWS[tower].forEach((row, r) => {
      const y = floor + row.h / 2;
      if (row.split) {
        ['A', 'B', 'C'].forEach((name, c) => {
          blocks.push({
            id: `${tower}-${r}-${c}`,
            tower,
            kind: row.kind,
            label: row.kind === 'app' ? `${row.label} ${name}` : row.label,
            short: row.short,
            info: row.info,
            x: TOWER_X[tower] + (c - 1) * (COLUMN + GAP),
            y,
            w: COLUMN,
            h: row.h,
            step: row.step,
          });
        });
      } else {
        blocks.push({
          id: `${tower}-${r}`,
          tower,
          kind: row.kind,
          label: row.label,
          short: row.short,
          info: row.info,
          x: TOWER_X[tower],
          y,
          w: WIDTH,
          h: row.h,
          step: row.step,
        });
      }
      floor += row.h + GAP;
    });
  }
  return blocks;
}

export const BLOCKS = build();

export const TOWER_TOP: Record<Tower, number> = {
  vm: Math.max(...BLOCKS.filter((b) => b.tower === 'vm').map((b) => b.y + b.h / 2)),
  ct: Math.max(...BLOCKS.filter((b) => b.tower === 'ct').map((b) => b.y + b.h / 2)),
};

export const TOWERS: Record<Tower, { name: string; motto: string; osCount: string }> = {
  vm: { name: '가상 머신', motto: '하드웨어를 나눠 쓴다', osCount: '운영체제 3벌' },
  ct: { name: '컨테이너', motto: '운영체제를 나눠 쓴다', osCount: '운영체제 1벌' },
};

export interface StackStep {
  title: string;
  body: string;
}

export const STEPS: StackStep[] = [
  {
    title: '같은 서버에서 출발한다',
    body: '앱 세 개를 서로 방해하지 않게 한 서버에서 돌리고 싶습니다. 두 방식 모두 똑같은 물리 서버 위에서 시작합니다.',
  },
  {
    title: '무엇을 나눠 쓸 것인가',
    body: '여기서 길이 갈립니다. 가상 머신은 하드웨어 바로 위에 하이퍼바이저를 올려 장비 자체를 쪼갭니다. 컨테이너는 운영체제를 하나만 평범하게 설치합니다.',
  },
  {
    title: '격리하는 층이 놓이는 자리',
    body: '가상 머신 쪽은 쪼갠 장비마다 운영체제를 한 벌씩 통째로 설치합니다. 컨테이너 쪽은 하나뿐인 운영체제 위에 런타임을 두고, 그 안에서 프로세스끼리 칸막이를 칩니다.',
  },
  {
    title: '앱이 올라간다',
    body: '양쪽 다 앱 세 개가 서로를 보지 못한 채 실행됩니다. 겉보기 결과는 같지만 그 아래 깔린 것이 다릅니다.',
  },
  {
    title: '운영체제 세 벌 대 한 벌',
    body: '주황색 층만 보세요. 가상 머신은 앱마다 운영체제를 따로 부팅하므로 무겁고 느리지만 격리가 강합니다. 컨테이너는 운영체제를 공유하므로 가볍고 빠르지만, 커널에 문제가 생기면 모두가 함께 영향을 받습니다.',
  },
];

/** 마지막 단계: 운영체제 층만 남기고 나머지를 흐리게 */
export const COMPARE_STEP = STEPS.length - 1;
