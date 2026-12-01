/**
 * "파드에서 다른 노드의 파드까지" 그림의 내용.
 * 노드 두 대, 노드마다 파드 둘. 주소는 예시이며 장치 이름과 전달 방식은 선택한 플러그인에 맞춘다.
 * 패킷 하나가 구간을 하나씩 건널 때마다 그 순간의 헤더와 길을 정한 장치를 단계로 만든다.
 */

export type NodeId = 'A' | 'B';
/** 받는 파드: 같은 노드의 web-2, 다른 노드의 api-1 */
export type Target = 'same' | 'other';
/** 다른 노드로 건너가는 방식 */
export type Mode = 'overlay' | 'direct';
/** 패킷을 노드 사이로 전달하는 CNI 플러그인 */
export type Plugin = 'flannel' | 'calico' | 'cilium';

export interface PodInfo {
  name: string;
  ip: string;
}

export interface NodeInfo {
  id: NodeId;
  label: string;
  ip: string;
  podCidr: string;
  flannelVtepIp: string;
  calicoBlock: string;
  /** 예시 파드 게이트웨이 주소 */
  gateway: string;
  pods: [PodInfo, PodInfo];
}

export const CLUSTER_CIDR = '10.244.0.0/16';
export const VNI = 1;
export const LINK_MTU = 1500;

export const PLUGINS: { id: Plugin; label: string }[] = [
  { id: 'flannel', label: 'Flannel' },
  { id: 'calico', label: 'Calico' },
  { id: 'cilium', label: 'Cilium' },
];

interface PluginInfo {
  localName: string;
  localDescription: string;
  localPath: string;
  tunnelDevice: string;
  tunnelPort: number;
  overlayDescription: string;
  directName: string;
  directDescription: string;
  routeLabel: Record<Mode, string>;
}

export const PLUGIN_INFO: Record<Plugin, PluginInfo> = {
  flannel: {
    localName: 'cni0',
    localDescription: '가상 스위치',
    localPath: 'cni0 브리지',
    tunnelDevice: 'flannel.1',
    tunnelPort: 8472,
    overlayDescription: 'Flannel의 VXLAN 장치가 바깥에 노드 주소를 붙입니다.',
    directName: 'host-gw',
    directDescription: 'Flannel의 host-gw는 노드 사이에 직접 경로를 등록합니다. 노드끼리 같은 네트워크에서 바로 닿아야 합니다.',
    routeLabel: { overlay: 'Linux 라우팅 표', direct: 'Linux 라우팅 표' },
  },
  calico: {
    localName: 'Calico',
    localDescription: '호스트 라우팅',
    localPath: 'Calico 경로',
    tunnelDevice: 'vxlan.calico',
    tunnelPort: 4789,
    overlayDescription: 'Calico의 VXLAN 장치가 바깥에 노드 주소를 붙입니다.',
    directName: 'BGP 경로',
    directDescription: 'Calico는 BGP로 파드 대역의 경로를 노드와 네트워크에 알릴 수 있습니다.',
    routeLabel: { overlay: 'Felix 설치 경로', direct: 'BGP 경로' },
  },
  cilium: {
    localName: 'eBPF',
    localDescription: 'Cilium 패킷 처리',
    localPath: 'Cilium eBPF',
    tunnelDevice: 'cilium_vxlan',
    tunnelPort: 8472,
    overlayDescription: 'Cilium의 VXLAN 장치가 바깥에 노드 주소를 붙입니다.',
    directName: 'native routing',
    directDescription: 'Cilium의 native routing은 노드 사이 네트워크가 파드 대역의 경로를 알 수 있도록 설정해야 합니다.',
    routeLabel: { overlay: 'eBPF 맵', direct: 'Linux 라우팅 표' },
  },
};

export const NODES: Record<NodeId, NodeInfo> = {
  A: {
    id: 'A',
    label: '노드 A',
    ip: '192.168.0.11',
    podCidr: '10.244.1.0/24',
    flannelVtepIp: '10.244.1.0',
    calicoBlock: '10.244.1.0/26',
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
    flannelVtepIp: '10.244.2.0',
    calicoBlock: '10.244.2.0/26',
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

function podTable(node: NodeInfo, plugin: Plugin, hit: number): RouteTable {
  if (plugin === 'calico') {
    return {
      owner: `${SENDER.name} · Calico 파드 쪽 경로`,
      rows: [`${node.calicoBlock} dev eth0`, '다른 대역 → 호스트 쪽 cali veth'],
      hit,
    };
  }
  if (plugin === 'cilium') {
    return {
      owner: `${SENDER.name} · Cilium endpoint 경로`,
      rows: [`${SENDER.ip} → 로컬 endpoint`, '다른 파드 대역 → 노드 네트워크로 전달'],
      hit,
    };
  }
  return {
    owner: `${SENDER.name} · Flannel 파드 라우팅 표`,
    rows: [`${node.podCidr} dev eth0`, `default via ${node.gateway} dev eth0`],
    hit,
  };
}

function nodeTable(node: NodeInfo, mode: Mode, plugin: Plugin, hit: number): RouteTable {
  const other = node.id === 'A' ? NODES.B : NODES.A;
  const info = PLUGIN_INFO[plugin];
  const localPod = node.pods[0];
  const remotePod = other.pods[0];
  let owner: string;
  let rows: string[];

  if (plugin === 'flannel') {
    owner = 'Linux 라우팅 표 · Flannel';
    rows = [
      `${node.podCidr} dev cni0`,
      mode === 'overlay'
        ? `${other.podCidr} via ${other.flannelVtepIp} dev flannel.1 onlink`
        : `${other.podCidr} via ${other.ip} dev eth0`,
    ];
  } else if (plugin === 'calico') {
    owner =
      mode === 'overlay'
        ? 'Linux 라우팅 표 · Felix가 설치한 VXLAN 경로'
        : 'Linux 라우팅 표 · BGP/BIRD가 배포한 경로';
    rows = [
      `${localPod.ip}/32 dev cali<endpoint>`,
      mode === 'overlay'
        ? `${other.calicoBlock} → 원격 VTEP via vxlan.calico`
        : `${remotePod.ip}/32 via ${other.ip} dev eth0 proto bird`,
    ];
  } else if (mode === 'overlay') {
    owner = 'Cilium eBPF 맵 · Linux 라우팅 표와 별도';
    rows = [
      `${localPod.ip} → 로컬 endpoint`,
      `${remotePod.ip} → 노드 ${other.ip} → VXLAN/UDP ${info.tunnelPort}`,
    ];
  } else {
    owner = 'Linux 라우팅 표 · Cilium native routing';
    rows = [
      `${localPod.ip} → 로컬 endpoint (eBPF)`,
      `${other.podCidr} via ${other.ip} dev eth0`,
    ];
  }

  return {
    owner: `${node.label} · ${owner}`,
    rows,
    hit,
  };
}

export function buildStages(target: Target, mode: Mode, plugin: Plugin): Stage[] {
  const A = NODES.A;
  const B = NODES.B;
  const dst = RECEIVER[target];
  const pluginInfo = PLUGIN_INFO[plugin];

  if (target === 'same') {
    return [
      {
        path: ['A.pod1'],
        lit: ['A.pod1'],
        wrapped: false,
        chip: '파드의 라우팅 표',
        title: `${SENDER.name}이 ${dst.name}에게 보낸다`,
        body: `받는 주소(${dst.ip})는 ${SENDER.name} 자신의 서브넷 ${A.podCidr} 안에 있습니다. 게이트웨이를 거칠 필요 없이 같은 망의 이웃에게 바로 보내면 됩니다. 파드는 상대의 MAC 주소를 ARP로 물어 이더넷 헤더에 적고 자기 eth0으로 내보냅니다.`,
        table: podTable(A, plugin, 0),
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
        chip: pluginInfo.localDescription,
        title:
          plugin === 'flannel'
            ? 'cni0 가상 스위치가 패킷을 넘긴다'
            : plugin === 'calico'
              ? 'Calico가 노드 안에서 목적지를 찾는다'
              : 'Cilium이 노드 안에서 목적지를 찾는다',
        body:
          plugin === 'flannel'
            ? `노드 쪽 veth 끝은 cni0 가상 스위치에 연결되어 있습니다. 스위치가 ${dst.name} 쪽으로 패킷을 넘깁니다.`
            : plugin === 'calico'
              ? `Calico는 가상 스위치 대신 노드의 네트워크 경로를 사용해 ${dst.name} 쪽으로 패킷을 보냅니다.`
              : `Cilium은 eBPF 프로그램으로 패킷을 처리해 ${dst.name} 쪽으로 보냅니다.`,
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
  const routeTitle =
    plugin === 'flannel'
      ? overlay
        ? 'Flannel의 Linux 라우트가 VXLAN 장치로 보낸다'
        : 'Flannel의 Linux 라우트가 노드 B를 다음 홉으로 고른다'
      : plugin === 'calico'
        ? overlay
          ? 'Felix가 설치한 VXLAN 경로를 고른다'
          : 'BGP가 배포한 경로를 고른다'
        : overlay
          ? 'eBPF 맵에서 목적지 노드와 터널을 찾는다'
          : 'eBPF가 패킷을 Linux 라우팅으로 넘긴다';
  const routeBody =
    plugin === 'flannel'
      ? overlay
        ? `노드 A의 Linux 라우팅 표에는 ${B.podCidr}를 flannel.1로 보내라는 경로가 있습니다. 다음 홉은 노드 B의 Flannel VTEP 주소 ${B.flannelVtepIp}입니다.`
        : `host-gw는 Linux 라우팅 표에 ${B.podCidr}의 다음 홉으로 노드 B(${B.ip})를 넣습니다. 바깥 네트워크에서도 노드 B에 직접 닿아야 합니다.`
      : plugin === 'calico'
        ? overlay
          ? `Felix가 원격 Calico 블록 ${B.calicoBlock}을 vxlan.calico의 VTEP 경로로 설치합니다. 이 VXLAN 경로는 기본적으로 BGP가 아니라 Felix가 관리합니다.`
          : `BGP 라우터(BIRD)가 원격 workload 주소 ${RECEIVER.other.ip}의 경로를 노드 B(${B.ip})를 다음 홉으로 하여 Linux 라우팅 표에 배포합니다.`
        : overlay
          ? `Cilium은 Linux 라우팅 표 한 줄 대신 eBPF 맵을 사용합니다. 목적지 파드 ${RECEIVER.other.ip}에서 노드 B(${B.ip})를 찾고, 터널 맵에서 VXLAN 목적지를 확인합니다.`
          : `Cilium eBPF가 원격 파드 대역을 Linux 커널의 라우팅 계층으로 넘깁니다. 이 예에서는 ${B.podCidr} 경로가 노드 B(${B.ip})를 가리킵니다.`;
  const start: Stage[] = [
    {
      path: ['A.pod1'],
      lit: ['A.pod1'],
      wrapped: false,
      chip: '파드의 라우팅 표',
      title: `${SENDER.name}이 ${dst.name}에게 보낸다`,
      body: `받는 주소(${dst.ip})는 ${SENDER.name}의 서브넷 ${A.podCidr} 밖입니다. 그래서 파드는 기본 경로를 따라 노드의 네트워크 장치에 패킷을 넘깁니다.`,
      table: podTable(A, plugin, 1),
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
      chip: pluginInfo.localDescription,
      title:
        plugin === 'flannel'
          ? 'cni0가 패킷을 노드에 넘긴다'
          : plugin === 'calico'
            ? 'Calico가 패킷을 노드 경로로 넘긴다'
            : 'eBPF가 패킷을 노드 경로로 넘긴다',
      body:
        plugin === 'flannel'
          ? `cni0 가상 스위치에서 노드의 네트워크 처리로 넘어갑니다. 여기서부터 노드가 목적지 파드가 있는 곳을 찾습니다.`
          : plugin === 'calico'
            ? `Calico가 노드의 네트워크 경로를 따라 패킷을 전달합니다.`
            : `Cilium의 eBPF 프로그램이 패킷을 처리해 다음 길로 전달합니다.`,
    },
    {
      path: ['A.rt'],
      lit: ['A.rt'],
      wrapped: false,
      chip: pluginInfo.routeLabel[mode],
      title: routeTitle,
      body: routeBody,
      table: nodeTable(A, mode, plugin, 1),
    },
  ];

  const crossing: Stage[] = overlay
    ? [
        {
          path: ['A.vx'],
          lit: ['A.vx'],
          wrapped: true,
          chip: `${pluginInfo.tunnelDevice} 장치`,
          title: `${pluginInfo.tunnelDevice} 장치가 패킷을 노드 주소로 감싼다`,
          body: `${pluginInfo.overlayDescription} 안쪽에는 파드 주소(${SENDER.ip} → ${dst.ip})가 그대로 남고, 바깥에는 노드 주소(${A.ip} → ${B.ip})가 붙습니다. UDP 포트는 ${pluginInfo.tunnelPort}입니다. 예시 헤더 기준으로 ${overheadBytes('overlay')}바이트가 더해집니다.`,
        },
        {
          path: ['A.eth', 'A.down', 'mid'],
          lit: ['A.eth', 'wire'],
          wrapped: true,
          chip: '물리 네트워크',
          title: '노드 주소를 보고 목적지 노드까지 간다',
          body: `감싼 패킷이 노드의 eth0으로 나갑니다. 스위치와 라우터는 바깥 헤더만 봅니다. ${A.ip}에서 ${B.ip}로 가는 평범한 UDP 패킷이므로 노드끼리 닿기만 하면 배달됩니다. 이 네트워크는 파드 IP를 전혀 몰라도 됩니다.`,
        },
        {
          path: ['B.down', 'B.eth'],
          lit: ['B.eth'],
          wrapped: true,
          chip: `UDP ${pluginInfo.tunnelPort} 포트`,
          title: `노드 B가 UDP ${pluginInfo.tunnelPort}번 패킷을 받는다`,
          body: `노드 B(${B.ip})에 도착한 패킷은 UDP 포트 ${pluginInfo.tunnelPort}을 사용합니다. 노드는 이 패킷을 ${pluginInfo.tunnelDevice} 장치로 넘깁니다.`,
        },
        {
          path: ['B.vx'],
          lit: ['B.vx'],
          wrapped: false,
          chip: `${pluginInfo.tunnelDevice} 장치`,
          title: '바깥 헤더를 벗긴다',
          body: `${pluginInfo.tunnelDevice} 장치가 노드 사이를 보낼 때 붙인 바깥 정보를 걷어 냅니다. 파드가 받는 패킷의 출발지와 목적지는 처음 그대로 ${SENDER.ip}와 ${dst.ip}입니다.`,
        },
      ]
    : [
        {
          path: ['A.eth', 'A.down', 'mid'],
          lit: ['A.eth', 'wire'],
          wrapped: false,
          chip: '물리 네트워크',
          title: '패킷을 그대로 노드 B로 보낸다',
          body: `패킷을 감싸지 않고 노드 B(${B.ip})로 보냅니다. ${pluginInfo.directDescription} 파드 주소는 바뀌지 않고 추가 헤더도 붙지 않습니다.`,
        },
        {
          path: ['B.down', 'B.eth'],
          lit: ['B.eth'],
          wrapped: false,
          chip: '노드 B eth0',
          title: '자기 주소가 아닌 패킷을 받아 넘긴다',
          body: `노드 B가 패킷을 받은 뒤 목적지 주소 ${dst.ip}를 확인하고, 자기 노드에 있는 파드 쪽으로 전달합니다.`,
        },
      ];

  const finish: Stage[] = [
    {
      path: ['B.rt'],
      lit: ['B.rt'],
      wrapped: false,
      chip: '노드 B에서 길 찾기',
      title: `${pluginInfo.localPath}를 거쳐 목적지 파드로 보낸다`,
      body: `${dst.ip}는 노드 B가 맡은 파드 대역 ${B.podCidr}에 속합니다. ${pluginInfo.localPath}를 거쳐 목적지 파드로 전달합니다.`,
      table: nodeTable(B, mode, plugin, 0),
    },
    {
      path: ['B.br1', 'B.veth1', 'B.pod1'],
      lit: ['B.br', 'B.veth1', 'B.pod1'],
      wrapped: false,
      chip: '도착',
      title: `${dst.name}의 eth0에 닿는다`,
      body: overlay
        ? `${pluginInfo.localPath}와 veth를 거쳐 ${dst.name}에 도착했습니다. ${dst.name}이 보기에 출발 주소는 ${SENDER.ip}입니다. 중간에 노드 IP로 감쌌다가 벗겼을 뿐 NAT는 없었습니다. 그래서 ${dst.name}이 답장할 때도 ${SENDER.ip}로 바로 보낼 수 있습니다.`
        : `${pluginInfo.localPath}와 veth를 거쳐 ${dst.name}에 도착했습니다. 출발 주소 ${SENDER.ip}는 처음부터 끝까지 한 번도 바뀌지 않았고 감싸는 헤더도 없었습니다. 그만큼 바이트를 아끼는 대신 물리 네트워크가 파드 주소를 받아 주어야 했습니다.`,
    },
  ];

  return [...start, ...crossing, ...finish];
}
