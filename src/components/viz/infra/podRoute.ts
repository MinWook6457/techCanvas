/**
 * "파드에서 다른 노드의 파드까지" 그림의 내용.
 * 노드 두 대, 노드마다 파드 둘. 주소와 장치 이름은 Flannel 기본 설정을 본뜬 예시 값이다.
 * 패킷 하나가 구간을 하나씩 건널 때마다 그 순간의 헤더와 길을 정한 장치를 단계로 만든다.
 */

export type NodeId = 'A' | 'B';
/** 받는 파드: 같은 노드의 web-2, 다른 노드의 api-1 */
export type Target = 'same' | 'other';
/** 다른 노드로 건너가는 방식 */
export type Mode = 'overlay' | 'direct';

export interface PodInfo {
  name: string;
  ip: string;
}

export interface NodeInfo {
  id: NodeId;
  label: string;
  ip: string;
  podCidr: string;
  /** 브리지(cni0)의 주소. 파드의 기본 게이트웨이 */
  gateway: string;
  pods: [PodInfo, PodInfo];
}

export const CLUSTER_CIDR = '10.244.0.0/16';
export const VXLAN_PORT = 8472;
export const VXLAN_PORT_RFC = 4789;
export const VNI = 1;
export const LINK_MTU = 1500;

export const NODES: Record<NodeId, NodeInfo> = {
  A: {
    id: 'A',
    label: '노드 A',
    ip: '192.168.0.11',
    podCidr: '10.244.1.0/24',
    gateway: '10.244.1.1',
    pods: [
      { name: 'web-1', ip: '10.244.1.2' },
      { name: 'web-2', ip: '10.244.1.3' },
    ],
  },
  B: {
    id: 'B',
    label: '노드 B',
    ip: '192.168.0.12',
    podCidr: '10.244.2.0/24',
    gateway: '10.244.2.1',
    pods: [
      { name: 'api-1', ip: '10.244.2.2' },
      { name: 'api-2', ip: '10.244.2.3' },
    ],
  },
};

export const SENDER = NODES.A.pods[0];
export const RECEIVER: Record<Target, PodInfo> = { same: NODES.A.pods[1], other: NODES.B.pods[0] };

/** VXLAN 으로 감쌀 때 붙는 헤더. 안쪽 이더넷 헤더도 바깥에서 보면 짐이므로 함께 센다. (IPv4, VLAN 태그 없음) */
export const OVERHEAD = [
  { name: '바깥 IPv4', bytes: 20 },
  { name: 'UDP', bytes: 8 },
  { name: 'VXLAN', bytes: 8 },
  { name: '안쪽 이더넷', bytes: 14 },
] as const;

export function overheadBytes(mode: Mode): number {
  return mode === 'overlay' ? OVERHEAD.reduce((sum, h) => sum + h.bytes, 0) : 0;
}

/** 노드 링크 MTU 에서 감싸는 데 드는 바이트를 뺀 값이 파드 eth0 의 MTU 다 */
export function podMtu(mode: Mode, linkMtu = LINK_MTU): number {
  return linkMtu - overheadBytes(mode);
}

/** 파드가 보낸 IP 패킷이 노드 링크에 실릴 때의 크기 */
export function wireSize(innerPacket: number, mode: Mode): number {
  return innerPacket + overheadBytes(mode);
}

/** 그림에서 강조하는 부품 */
export type Part =
  | `${NodeId}.pod${1 | 2}`
  | `${NodeId}.veth${1 | 2}`
  | `${NodeId}.br`
  | `${NodeId}.rt`
  | `${NodeId}.vx`
  | `${NodeId}.eth`
  | 'wire';

/** 패킷이 지나는 점. 그림 쪽에서 좌표로 바꾼다 */
export type Spot =
  | `${NodeId}.pod${1 | 2}`
  | `${NodeId}.veth${1 | 2}`
  | `${NodeId}.br${1 | 2}`
  | `${NodeId}.rt`
  | `${NodeId}.vx`
  | `${NodeId}.eth`
  | `${NodeId}.down`
  | 'mid';

export interface RouteTable {
  owner: string;
  rows: string[];
  /** 이번 패킷이 맞은 줄 */
  hit: number;
}

export interface Stage {
  /** 이 단계에서 지나는 점들. 마지막 점에 패킷이 멈춘다 */
  path: Spot[];
  lit: Part[];
  /** 바깥 헤더(노드 IP, UDP, VXLAN)가 씌워져 있는지 */
  wrapped: boolean;
  /** 길을 정한 장치나 표 */
  chip: string;
  title: string;
  body: string;
  table?: RouteTable;
}

function podTable(node: NodeInfo, hit: number): RouteTable {
  return {
    owner: `${SENDER.name} 안의 라우팅 표`,
    rows: [`${node.podCidr} dev eth0`, `default via ${node.gateway} dev eth0`],
    hit,
  };
}

function nodeTable(node: NodeInfo, mode: Mode, hit: number): RouteTable {
  const other = node.id === 'A' ? NODES.B : NODES.A;
  const remote = mode === 'overlay' ? `${other.podCidr} dev flannel.1` : `${other.podCidr} via ${other.ip} dev eth0`;
  return {
    owner: `${node.label}의 라우팅 표`,
    rows: [`${node.podCidr} dev cni0`, remote, 'default via 192.168.0.1 dev eth0'],
    hit,
  };
}

export function buildStages(target: Target, mode: Mode): Stage[] {
  const A = NODES.A;
  const B = NODES.B;
  const dst = RECEIVER[target];

  if (target === 'same') {
    return [
      {
        path: ['A.pod1'],
        lit: ['A.pod1'],
        wrapped: false,
        chip: '파드의 라우팅 표',
        title: `${SENDER.name}이 ${dst.name}에게 보낸다`,
        body: `받는 주소(${dst.ip})는 ${SENDER.name} 자신의 서브넷 ${A.podCidr} 안에 있습니다. 게이트웨이를 거칠 필요 없이 같은 망의 이웃에게 바로 보내면 됩니다. 파드는 상대의 MAC 주소를 ARP로 물어 이더넷 헤더에 적고 자기 eth0으로 내보냅니다.`,
        table: podTable(A, 0),
      },
      {
        path: ['A.veth1'],
        lit: ['A.veth1'],
        wrapped: false,
        chip: 'veth 쌍',
        title: 'eth0은 veth 쌍의 한쪽 끝이다',
        body: '파드 안에서 eth0이라고 부르는 장치는 가상 케이블의 한쪽 끝입니다. 반대쪽 끝은 노드의 네트워크 네임스페이스에 있습니다. 한쪽으로 들어간 프레임은 아무 판단 없이 반대쪽으로 그대로 나옵니다.',
      },
      {
        path: ['A.br1', 'A.br2'],
        lit: ['A.br'],
        wrapped: false,
        chip: '브리지',
        title: 'cni0 브리지가 스위치처럼 넘겨준다',
        body: `노드 쪽 veth 끝은 모두 cni0 브리지에 꽂혀 있습니다. 브리지는 목적지 MAC 주소를 보고 ${dst.name}의 veth가 꽂힌 포트로 프레임을 넘깁니다. IP 라우팅은 일어나지 않습니다.`,
      },
      {
        path: ['A.veth2', 'A.pod2'],
        lit: ['A.veth2', 'A.pod2'],
        wrapped: false,
        chip: '도착',
        title: `${dst.name}의 eth0에 닿는다`,
        body: `${dst.name}의 veth를 거쳐 도착했습니다. 출발 주소와 도착 주소는 처음 그대로 ${SENDER.ip}와 ${dst.ip}입니다. 주소를 바꾼 장치가 하나도 없습니다. 오버레이를 고르든 직접 라우팅을 고르든 같은 노드 안에서는 이 길 그대로입니다.`,
      },
    ];
  }

  const overlay = mode === 'overlay';
  const start: Stage[] = [
    {
      path: ['A.pod1'],
      lit: ['A.pod1'],
      wrapped: false,
      chip: '파드의 라우팅 표',
      title: `${SENDER.name}이 ${dst.name}에게 보낸다`,
      body: `받는 주소(${dst.ip})는 ${SENDER.name}의 서브넷 ${A.podCidr} 밖입니다. 그래서 기본 경로를 따라 게이트웨이 ${A.gateway}에게 넘깁니다. 이 게이트웨이 주소는 노드의 cni0 브리지가 가지고 있습니다.`,
      table: podTable(A, 1),
    },
    {
      path: ['A.veth1'],
      lit: ['A.veth1'],
      wrapped: false,
      chip: 'veth 쌍',
      title: '가상 케이블을 지나 노드로 나온다',
      body: '파드의 eth0으로 들어간 프레임이 veth 쌍의 반대쪽 끝, 곧 노드의 네트워크 네임스페이스로 그대로 나옵니다.',
    },
    {
      path: ['A.br1'],
      lit: ['A.br'],
      wrapped: false,
      chip: '브리지',
      title: '브리지가 노드에게 올려 보낸다',
      body: `프레임의 목적지 MAC은 브리지 자신(${A.gateway})의 것입니다. 그래서 브리지는 다른 포트로 넘기지 않고 노드의 IP 계층으로 올립니다. 여기서부터는 노드가 라우터 노릇을 합니다.`,
    },
    {
      path: ['A.rt'],
      lit: ['A.rt'],
      wrapped: false,
      chip: '노드 A 라우팅 표',
      title: overlay ? '라우팅 표가 VXLAN 장치를 가리킨다' : '라우팅 표가 노드 B를 다음 홉으로 가리킨다',
      body: overlay
        ? `${dst.ip}는 ${B.podCidr}에 속합니다. 노드 A의 라우팅 표에서 이 대역은 flannel.1이라는 VXLAN 장치로 가라고 되어 있습니다. 노드 B가 어디 있는지는 이 장치가 압니다.`
        : `${dst.ip}는 ${B.podCidr}에 속합니다. 노드 A의 라우팅 표에는 이 대역의 다음 홉이 노드 B의 주소 ${B.ip}로 적혀 있습니다. 이 줄은 CNI 플러그인이 넣거나 BGP로 받아 온 것입니다.`,
      table: nodeTable(A, mode, 1),
    },
  ];

  const crossing: Stage[] = overlay
    ? [
        {
          path: ['A.vx'],
          lit: ['A.vx'],
          wrapped: true,
          chip: 'VXLAN 장치',
          title: '파드의 패킷을 통째로 감싼다',
          body: `flannel.1은 노드 B의 파드 대역이 노드 ${B.ip} 뒤에 있다는 것을 알고 있습니다. 안쪽 이더넷 프레임 전체 앞에 VXLAN 헤더(VNI ${VNI}), UDP 헤더(목적지 포트 ${VXLAN_PORT}), 바깥 IP 헤더(${A.ip}에서 ${B.ip}로)를 붙입니다. 붙는 양은 모두 ${overheadBytes('overlay')}바이트입니다.`,
        },
        {
          path: ['A.eth', 'A.down', 'mid'],
          lit: ['A.eth', 'wire'],
          wrapped: true,
          chip: '물리 네트워크',
          title: '바깥에서 보이는 것은 노드 사이의 UDP 패킷뿐이다',
          body: `감싼 패킷이 노드의 eth0으로 나갑니다. 스위치와 라우터는 바깥 헤더만 봅니다. ${A.ip}에서 ${B.ip}로 가는 평범한 UDP 패킷이므로 노드끼리 닿기만 하면 배달됩니다. 이 네트워크는 파드 IP를 전혀 몰라도 됩니다.`,
        },
        {
          path: ['B.down', 'B.eth'],
          lit: ['B.eth'],
          wrapped: true,
          chip: 'UDP 포트',
          title: `노드 B가 UDP ${VXLAN_PORT}번을 보고 VXLAN 장치로 넘긴다`,
          body: `노드 B의 eth0이 자기 주소 ${B.ip}로 온 패킷을 받습니다. 목적지 UDP 포트가 ${VXLAN_PORT}번이므로 커널은 이 패킷을 같은 포트를 듣고 있는 VXLAN 장치에게 넘깁니다.`,
        },
        {
          path: ['B.vx'],
          lit: ['B.vx'],
          wrapped: false,
          chip: 'VXLAN 장치',
          title: '바깥 헤더를 벗긴다',
          body: `노드 B의 flannel.1이 바깥 IP, UDP, VXLAN 헤더를 떼어 냅니다. 남은 것은 ${SENDER.name}이 처음 보낸 그대로의 패킷입니다. 출발 주소는 여전히 ${SENDER.ip}, 도착 주소는 ${dst.ip}입니다.`,
        },
      ]
    : [
        {
          path: ['A.eth', 'A.down', 'mid'],
          lit: ['A.eth', 'wire'],
          wrapped: false,
          chip: '물리 네트워크',
          title: '파드 IP가 적힌 채로 노드 사이를 건넌다',
          body: `패킷은 그대로이고 이더넷 헤더의 목적지 MAC만 노드 B의 것으로 적힙니다. 덧붙는 헤더가 없으니 크기도 그대로입니다. 대신 이 네트워크가 ${dst.ip} 같은 파드 주소를 들고 다니는 패킷을 막지 않고 노드 B에게 건네야 합니다. 노드들이 같은 L2 망에 있으면 바로 되고 그 사이에 라우터가 있으면 라우터도 파드 대역의 경로를 알아야 합니다.`,
        },
        {
          path: ['B.down', 'B.eth'],
          lit: ['B.eth'],
          wrapped: false,
          chip: '노드 B eth0',
          title: '자기 주소가 아닌 패킷을 받아 넘긴다',
          body: `노드 B의 eth0이 프레임을 받습니다. IP 헤더의 도착 주소 ${dst.ip}는 노드 자신의 주소가 아니므로 노드는 이 패킷을 라우터처럼 다음 곳으로 넘겨야 합니다.`,
        },
      ];

  const finish: Stage[] = [
    {
      path: ['B.rt'],
      lit: ['B.rt'],
      wrapped: false,
      chip: '노드 B 라우팅 표',
      title: '자기 파드 대역이므로 브리지로 보낸다',
      body: `${dst.ip}는 노드 B 자신의 파드 대역 ${B.podCidr}에 속합니다. 라우팅 표의 첫 줄을 따라 cni0 브리지로 내보냅니다.`,
      table: nodeTable(B, mode, 0),
    },
    {
      path: ['B.br1', 'B.veth1', 'B.pod1'],
      lit: ['B.br', 'B.veth1', 'B.pod1'],
      wrapped: false,
      chip: '도착',
      title: `${dst.name}의 eth0에 닿는다`,
      body: overlay
        ? `브리지와 veth를 거쳐 ${dst.name}에 도착했습니다. ${dst.name}이 보기에 출발 주소는 ${SENDER.ip}입니다. 중간에 노드 IP로 감쌌다가 벗겼을 뿐 NAT는 없었습니다. 그래서 ${dst.name}이 답장할 때도 ${SENDER.ip}로 바로 보낼 수 있습니다.`
        : `브리지와 veth를 거쳐 ${dst.name}에 도착했습니다. 출발 주소 ${SENDER.ip}는 처음부터 끝까지 한 번도 바뀌지 않았고 감싸는 헤더도 없었습니다. 그만큼 바이트를 아끼는 대신 물리 네트워크가 파드 주소를 받아 주어야 했습니다.`,
    },
  ];

  return [...start, ...crossing, ...finish];
}
