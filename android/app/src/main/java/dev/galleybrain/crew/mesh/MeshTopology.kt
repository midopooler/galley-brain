package dev.galleybrain.crew.mesh

/**
 * Turns a Ditto presence graph into a mesh view (hop counts, links, transports).
 * Pure Kotlin (no Ditto types) so it can be unit tested. Mirrors brain/src/mesh/topology.ts and
 * ios/GalleyBrain/Mesh/MeshTopology.swift. Presence graph shape: docs/ditto-notes.md §7.
 */
object MeshTopology {

    data class Connection(val id: String, val type: String, val peer1: String, val peer2: String)

    data class PeerIn(
        val peerKey: String,
        val deviceName: String,
        val meta: Map<String, String>,
        val connections: List<Connection>,
        val connectedToServer: Boolean,
        val os: String = "unknown",
        val sdk: String = "",
    )

    data class Peer(
        val peerKey: String,
        val name: String,
        val role: String,
        val zone: String,
        val os: String,
        val sdk: String,
        val isLocal: Boolean,
        val connectedToServer: Boolean,
        /** 0 = this device, 1 = direct link, n = n hops, null = known but no path right now. */
        val hops: Int?,
        /** Transports of the direct link(s) to this device; empty when not directly connected. */
        val direct: List<String>,
        /** Next hop's peerKey on a shortest path (null for local, direct, or unreachable peers). */
        val via: String?,
    )

    data class Link(val a: String, val b: String, val types: List<String>)

    data class View(val local: Peer, val peers: List<Peer>, val links: List<Link>) {
        fun nameOf(peerKey: String?): String = peers.firstOrNull { it.peerKey == peerKey }?.name ?: (peerKey?.take(8) ?: "?")
        val nearestBrain: Peer? get() = peers.firstOrNull { it.role == "brain" && it.hops != null }
    }

    val TRANSPORT_LABEL = mapOf(
        "Bluetooth" to "Bluetooth LE",
        "AccessPoint" to "LAN / Wi-Fi",
        "P2PWiFi" to "P2P Wi-Fi",
        "WebSocket" to "WebSocket",
        "Multicast" to "LAN multicast",
    )

    fun label(transport: String): String = TRANSPORT_LABEL[transport] ?: transport

    fun build(local: PeerIn, remote: List<PeerIn>): View {
        val all = listOf(local) + remote
        val known = all.map { it.peerKey }.toSet()

        val seen = HashSet<String>()
        val pairTypes = LinkedHashMap<Pair<String, String>, MutableSet<String>>()
        for (peer in all) for (c in peer.connections) {
            if (!seen.add(c.id)) continue
            if (c.peer1 !in known || c.peer2 !in known || c.peer1 == c.peer2) continue
            val pair = if (c.peer1 < c.peer2) c.peer1 to c.peer2 else c.peer2 to c.peer1
            pairTypes.getOrPut(pair) { sortedSetOf() }.add(c.type)
        }
        val links = pairTypes.map { (pair, types) -> Link(pair.first, pair.second, types.sorted()) }
            .sortedBy { it.a + it.b }

        val adj = HashMap<String, MutableList<String>>()
        for (l in links) {
            adj.getOrPut(l.a) { mutableListOf() }.add(l.b)
            adj.getOrPut(l.b) { mutableListOf() }.add(l.a)
        }
        val hops = hashMapOf(local.peerKey to 0)
        val firstHop = HashMap<String, String>()
        val queue = ArrayDeque(listOf(local.peerKey))
        while (queue.isNotEmpty()) {
            val cur = queue.removeFirst()
            for (next in (adj[cur] ?: emptyList()).sorted()) {
                if (next in hops) continue
                hops[next] = hops.getValue(cur) + 1
                firstHop[next] = if (cur == local.peerKey) next else firstHop.getValue(cur)
                queue.addLast(next)
            }
        }

        fun toPeer(p: PeerIn, isLocal: Boolean): Peer {
            val pair = if (p.peerKey < local.peerKey) p.peerKey to local.peerKey else local.peerKey to p.peerKey
            val h = hops[p.peerKey]
            return Peer(
                peerKey = p.peerKey,
                name = p.meta["n"]?.takeIf { it.isNotBlank() } ?: p.deviceName.ifBlank { p.peerKey.take(8) },
                role = p.meta["r"]?.takeIf { it.isNotBlank() } ?: "unknown",
                zone = p.meta["z"] ?: "",
                os = p.os,
                sdk = p.sdk,
                isLocal = isLocal,
                connectedToServer = p.connectedToServer,
                hops = h,
                direct = if (isLocal) emptyList() else pairTypes[pair]?.sorted() ?: emptyList(),
                via = if (isLocal || h == null || h == 1) null else firstHop[p.peerKey],
            )
        }

        val peers = remote.map { toPeer(it, false) }
            .sortedWith(compareBy<Peer>({ it.hops ?: 99 }, { it.name }))
        return View(toPeer(local, true), peers, links)
    }
}
