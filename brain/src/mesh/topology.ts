// Turns a Ditto presence graph into a mesh view (hops, links, transports).
// Pure: no Ditto import, so it's unit-testable and reusable by the dashboard.
// The same algorithm is mirrored in android/ (MeshTopology.kt) and ios/ (MeshTopology.swift).
// Presence graph shape: docs/ditto-notes.md §7.

export type Transport = 'Bluetooth' | 'AccessPoint' | 'P2PWiFi' | 'WebSocket' | 'Multicast'

export interface ConnectionLike {
  id: string
  connectionType: string
  peer1: string
  peer2: string
}

export interface PeerLike {
  peerKey: string
  deviceName: string
  peerMetadata: Record<string, unknown>
  connections: ConnectionLike[]
  isConnectedToDittoServer: boolean
  os?: string
  dittoSdkVersion?: string
}

export interface GraphLike {
  localPeer: PeerLike
  remotePeers: PeerLike[]
}

export interface MeshPeer {
  peerKey: string
  name: string
  role: string
  zone: string
  os: string
  sdk: string
  isLocal: boolean
  connectedToServer: boolean
  /** 0 = this device, 1 = direct link, n = n hops; null = known but no path right now. */
  hops: number | null
  /** Transports of the direct link(s) to the local peer (empty when not directly connected). */
  direct: Transport[]
  /** Next hop's peerKey on a shortest path from the local peer (undefined for local/unreachable). */
  via?: string
}

export interface MeshLink {
  a: string
  b: string
  types: Transport[]
}

export interface MeshView {
  local: MeshPeer
  peers: MeshPeer[]
  links: MeshLink[]
}

export const TRANSPORT_LABEL: Record<Transport, string> = {
  Bluetooth: 'Bluetooth LE',
  AccessPoint: 'LAN / Wi-Fi',
  P2PWiFi: 'P2P Wi-Fi',
  WebSocket: 'WebSocket',
  Multicast: 'LAN multicast',
}

const str = (v: unknown, fallback: string) => (typeof v === 'string' && v.length > 0 ? v : fallback)

export function buildMesh(graph: GraphLike): MeshView {
  const all = [graph.localPeer, ...graph.remotePeers]
  const known = new Set(all.map((p) => p.peerKey))

  // Links: dedupe connections by id, group by unordered peer pair.
  const seen = new Set<string>()
  const pairTypes = new Map<string, Set<Transport>>()
  for (const peer of all) {
    for (const c of peer.connections ?? []) {
      if (seen.has(c.id)) continue
      seen.add(c.id)
      if (!known.has(c.peer1) || !known.has(c.peer2) || c.peer1 === c.peer2) continue
      const [a, b] = c.peer1 < c.peer2 ? [c.peer1, c.peer2] : [c.peer2, c.peer1]
      const key = `${a}|${b}`
      if (!pairTypes.has(key)) pairTypes.set(key, new Set())
      pairTypes.get(key)!.add(c.connectionType as Transport)
    }
  }
  const links: MeshLink[] = [...pairTypes.entries()]
    .map(([key, types]) => {
      const [a, b] = key.split('|')
      return { a, b, types: [...types].sort() }
    })
    .sort((x, y) => (x.a + x.b).localeCompare(y.a + y.b))

  // BFS from the local peer.
  const adj = new Map<string, string[]>()
  for (const l of links) {
    adj.set(l.a, [...(adj.get(l.a) ?? []), l.b])
    adj.set(l.b, [...(adj.get(l.b) ?? []), l.a])
  }
  const localKey = graph.localPeer.peerKey
  const hops = new Map<string, number>([[localKey, 0]])
  const firstHop = new Map<string, string>()
  const queue = [localKey]
  while (queue.length) {
    const cur = queue.shift()!
    for (const next of [...(adj.get(cur) ?? [])].sort()) {
      if (hops.has(next)) continue
      hops.set(next, hops.get(cur)! + 1)
      firstHop.set(next, cur === localKey ? next : firstHop.get(cur)!)
      queue.push(next)
    }
  }

  const toPeer = (p: PeerLike, isLocal: boolean): MeshPeer => {
    const [a, b] = p.peerKey < localKey ? [p.peerKey, localKey] : [localKey, p.peerKey]
    const direct = isLocal ? [] : [...(pairTypes.get(`${a}|${b}`) ?? [])].sort()
    const h = hops.get(p.peerKey)
    return {
      peerKey: p.peerKey,
      name: str(p.peerMetadata?.n, p.deviceName || p.peerKey.slice(0, 8)),
      role: str(p.peerMetadata?.r, 'unknown'),
      zone: str(p.peerMetadata?.z, ''),
      os: p.os ?? 'unknown',
      sdk: p.dittoSdkVersion ?? '',
      isLocal,
      connectedToServer: p.isConnectedToDittoServer,
      hops: h === undefined ? null : h,
      direct,
      via: isLocal || h === undefined || h === 1 ? undefined : firstHop.get(p.peerKey),
    }
  }

  const peers = graph.remotePeers
    .map((p) => toPeer(p, false))
    .sort((x, y) => (x.hops ?? 99) - (y.hops ?? 99) || x.name.localeCompare(y.name))
  return { local: toPeer(graph.localPeer, true), peers, links }
}

/** Nearest reachable peer whose metadata role is "brain", if any. */
export function nearestBrain(view: MeshView): MeshPeer | undefined {
  return view.peers.find((p) => p.role === 'brain' && p.hops !== null)
}
