package dev.galleybrain.crew

import dev.galleybrain.crew.mesh.MeshTopology
import dev.galleybrain.crew.mesh.MeshTopology.Connection
import dev.galleybrain.crew.mesh.MeshTopology.PeerIn
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

// Same cases as brain/test/topology.test.ts so all three platforms agree.
class MeshTopologyTest {
    private fun peer(key: String, meta: Map<String, String>, vararg conns: Triple<String, String, String>) = PeerIn(
        peerKey = key,
        deviceName = "$key-host",
        meta = meta,
        connections = conns.map { (a, b, t) -> Connection("$a<->$b:$t", t, a, b) },
        connectedToServer = false,
    )

    // A (local) —BLE— B —BLE— PI ; A —P2PWiFi+BLE— C ; C —BLE— PI ; D known but unreachable
    private val local = peer("A", mapOf("n" to "Priya", "r" to "crew"),
        Triple("A", "B", "Bluetooth"), Triple("A", "C", "P2PWiFi"), Triple("A", "C", "Bluetooth"))
    private val remote = listOf(
        peer("B", mapOf("n" to "Sam", "r" to "crew"), Triple("A", "B", "Bluetooth"), Triple("B", "PI", "Bluetooth")),
        peer("C", mapOf("r" to "crew"), Triple("A", "C", "P2PWiFi"), Triple("C", "PI", "Bluetooth")),
        peer("PI", mapOf("n" to "Galley Brain", "r" to "brain"), Triple("B", "PI", "Bluetooth")),
        peer("D", emptyMap()),
    )
    private val view = MeshTopology.build(local, remote)

    @Test fun directLinksCarryDedupedSortedTransports() {
        val c = view.peers.first { it.peerKey == "C" }
        assertEquals(listOf("Bluetooth", "P2PWiFi"), c.direct)
        assertEquals(1, c.hops)
        assertEquals("C-host", c.name)
    }

    @Test fun hopsAndNextHopComeFromBfs() {
        val pi = view.peers.first { it.peerKey == "PI" }
        assertEquals(2, pi.hops)
        assertEquals(emptyList<String>(), pi.direct)
        assertEquals("B", pi.via)
        assertEquals(0, view.local.hops)
    }

    @Test fun unreachablePeersHaveNullHopsAndSortLast() {
        assertEquals("D", view.peers.last().peerKey)
        assertNull(view.peers.last().hops)
    }

    @Test fun linksAreUniquePerPair() {
        assertEquals(4, view.links.size)
        assertEquals(listOf("Bluetooth", "P2PWiFi"), view.links.first { it.a == "A" && it.b == "C" }.types)
    }

    @Test fun nearestBrainIsTheReachableBrain() {
        assertEquals("Galley Brain", view.nearestBrain?.name)
        assertNull(MeshTopology.build(peer("A", emptyMap()), listOf(peer("PI", mapOf("r" to "brain")))).nearestBrain)
    }
}
