import XCTest

// Same cases as brain/test/topology.test.ts and the Android MeshTopologyTest, so all platforms agree.
final class MeshTopologyTests: XCTestCase {
    private func peer(_ key: String, _ meta: [String: String], _ conns: [(String, String, String)] = []) -> MeshTopology.PeerIn {
        MeshTopology.PeerIn(
            peerKey: key, deviceName: "\(key)-host", meta: meta,
            connections: conns.map { MeshTopology.Connection(id: "\($0.0)<->\($0.1):\($0.2)", type: $0.2, peer1: $0.0, peer2: $0.1) },
            connectedToServer: false
        )
    }

    // A (local) —BLE— B —BLE— PI ; A —P2PWiFi+BLE— C ; C —BLE— PI ; D known but unreachable
    private lazy var view = MeshTopology.build(
        local: peer("A", ["n": "Priya", "r": "crew"], [("A", "B", "Bluetooth"), ("A", "C", "P2PWiFi"), ("A", "C", "Bluetooth")]),
        remote: [
            peer("B", ["n": "Sam", "r": "crew"], [("A", "B", "Bluetooth"), ("B", "PI", "Bluetooth")]),
            peer("C", ["r": "crew"], [("A", "C", "P2PWiFi"), ("C", "PI", "Bluetooth")]),
            peer("PI", ["n": "Galley Brain", "r": "brain"], [("B", "PI", "Bluetooth")]),
            peer("D", [:]),
        ]
    )

    func testDirectLinksCarryDedupedSortedTransports() {
        let c = view.peers.first { $0.peerKey == "C" }!
        XCTAssertEqual(c.direct, ["Bluetooth", "P2PWiFi"])
        XCTAssertEqual(c.hops, 1)
        XCTAssertEqual(c.name, "C-host")
    }

    func testHopsAndNextHopComeFromBFS() {
        let pi = view.peers.first { $0.peerKey == "PI" }!
        XCTAssertEqual(pi.hops, 2)
        XCTAssertEqual(pi.direct, [])
        XCTAssertEqual(pi.via, "B")
        XCTAssertEqual(view.local.hops, 0)
    }

    func testUnreachablePeersHaveNilHopsAndSortLast() {
        XCTAssertEqual(view.peers.last?.peerKey, "D")
        XCTAssertNil(view.peers.last?.hops)
    }

    func testLinksAreUniquePerPair() {
        XCTAssertEqual(view.links.count, 4)
        XCTAssertEqual(view.links.first { $0.a == "A" && $0.b == "C" }?.types, ["Bluetooth", "P2PWiFi"])
    }

    func testNearestBrain() {
        XCTAssertEqual(view.nearestBrain?.name, "Galley Brain")
        XCTAssertNil(MeshTopology.build(local: peer("A", [:]), remote: [peer("PI", ["r": "brain"])]).nearestBrain)
    }
}
