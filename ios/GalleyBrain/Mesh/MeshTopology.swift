import Foundation

/// Turns a Ditto presence graph into a mesh view (hop counts, links, transports).
/// Pure Swift (no Ditto types) so it's unit-testable. Mirrors brain/src/mesh/topology.ts and
/// android/.../MeshTopology.kt. Presence graph shape: docs/ditto-notes.md §7.
enum MeshTopology {

    struct Connection: Sendable, Hashable {
        let id: String
        let type: String
        let peer1: String
        let peer2: String
    }

    struct PeerIn: Sendable {
        let peerKey: String
        let deviceName: String
        let meta: [String: String]
        let connections: [Connection]
        let connectedToServer: Bool
        var os = "unknown"
        var sdk = ""
    }

    struct Peer: Sendable, Identifiable, Hashable {
        let peerKey: String
        let name: String
        let role: String
        let zone: String
        let os: String
        let sdk: String
        let isLocal: Bool
        let connectedToServer: Bool
        /// 0 = this device, 1 = direct link, n = n hops, nil = known but no path right now.
        let hops: Int?
        /// Transports of the direct link(s) to this device; empty when not directly connected.
        let direct: [String]
        /// Next hop's peerKey on a shortest path (nil for local, direct, or unreachable peers).
        let via: String?
        var id: String { peerKey }
    }

    struct Link: Sendable, Hashable, Identifiable {
        let a: String
        let b: String
        let types: [String]
        var id: String { a + "|" + b }
    }

    struct View: Sendable {
        let local: Peer
        let peers: [Peer]
        let links: [Link]

        func name(of key: String?) -> String {
            guard let key else { return "?" }
            if key == local.peerKey { return local.name }
            return peers.first { $0.peerKey == key }?.name ?? String(key.prefix(8))
        }

        var nearestBrain: Peer? { peers.first { $0.role == "brain" && $0.hops != nil } }
    }

    static let transportLabel: [String: String] = [
        "Bluetooth": "Bluetooth LE",
        "AccessPoint": "LAN / Wi-Fi",
        "P2PWiFi": "P2P Wi-Fi",
        "WebSocket": "WebSocket",
        "Multicast": "LAN multicast",
    ]

    static func label(_ transport: String) -> String { transportLabel[transport] ?? transport }

    static func build(local: PeerIn, remote: [PeerIn]) -> View {
        let all = [local] + remote
        let known = Set(all.map(\.peerKey))

        var seen = Set<String>()
        var pairTypes: [String: Set<String>] = [:]
        func pairKey(_ x: String, _ y: String) -> String { x < y ? "\(x)|\(y)" : "\(y)|\(x)" }
        for peer in all {
            for c in peer.connections {
                guard seen.insert(c.id).inserted else { continue }
                guard known.contains(c.peer1), known.contains(c.peer2), c.peer1 != c.peer2 else { continue }
                pairTypes[pairKey(c.peer1, c.peer2), default: []].insert(c.type)
            }
        }
        let links = pairTypes.map { key, types -> Link in
            let parts = key.split(separator: "|").map(String.init)
            return Link(a: parts[0], b: parts[1], types: types.sorted())
        }.sorted { ($0.a + $0.b) < ($1.a + $1.b) }

        var adj: [String: [String]] = [:]
        for l in links {
            adj[l.a, default: []].append(l.b)
            adj[l.b, default: []].append(l.a)
        }
        var hops: [String: Int] = [local.peerKey: 0]
        var firstHop: [String: String] = [:]
        var queue = [local.peerKey]
        var head = 0
        while head < queue.count {
            let cur = queue[head]; head += 1
            for next in (adj[cur] ?? []).sorted() where hops[next] == nil {
                hops[next] = hops[cur]! + 1
                firstHop[next] = cur == local.peerKey ? next : firstHop[cur]
                queue.append(next)
            }
        }

        func toPeer(_ p: PeerIn, isLocal: Bool) -> Peer {
            let h = hops[p.peerKey]
            let name = p.meta["n"].flatMap { $0.isEmpty ? nil : $0 } ?? (p.deviceName.isEmpty ? String(p.peerKey.prefix(8)) : p.deviceName)
            return Peer(
                peerKey: p.peerKey,
                name: name,
                role: p.meta["r"].flatMap { $0.isEmpty ? nil : $0 } ?? "unknown",
                zone: p.meta["z"] ?? "",
                os: p.os,
                sdk: p.sdk,
                isLocal: isLocal,
                connectedToServer: p.connectedToServer,
                hops: h,
                direct: isLocal ? [] : (pairTypes[pairKey(p.peerKey, local.peerKey)] ?? []).sorted(),
                via: (isLocal || h == nil || h == 1) ? nil : firstHop[p.peerKey]
            )
        }

        let peers = remote.map { toPeer($0, isLocal: false) }.sorted {
            let l = $0.hops ?? 99, r = $1.hops ?? 99
            return l != r ? l < r : $0.name < $1.name
        }
        return View(local: toPeer(local, isLocal: true), peers: peers, links: links)
    }
}
