import XCTest

// Documents written by other platforms (Node probe, Android) must decode here, including extra fields.
final class ModelsTests: XCTestCase {
    func testDecodesNoteFromNodePeerWithUnknownFields() throws {
        let json = #"{"_id":"n1","body":"Trolley 3 brake sticking","kind":"incident","zone":"fwd-galley","createdAt":1764460800000,"author":{"name":"Probe A","deviceName":"Probe A","platform":"node"},"futureField":true}"#
        let n = try JSONDecoder().decode(Note.self, from: Data(json.utf8))
        XCTAssertEqual(n.body, "Trolley 3 brake sticking")
        XCTAssertEqual(n.createdAt, 1_764_460_800_000)
        XCTAssertEqual(n.author.platform, "node")
    }

    func testDecodesQuestionWithClaimsAndMissingSeat() throws {
        let json = #"{"_id":"q1","text":"Where is the AED?","zone":"aft-galley","createdAt":1764460800000.0,"status":"answering","askedBy":{"name":"Sam"},"claims":{"pi-galley-1":1764460801000}}"#
        let q = try JSONDecoder().decode(Question.self, from: Data(json.utf8))
        XCTAssertEqual(q.seat, "")
        XCTAssertEqual(q.createdAt, 1_764_460_800_000)
        XCTAssertEqual(q.claims["pi-galley-1"], 1_764_460_801_000)
        XCTAssertEqual(q.askedBy.platform, "")
    }
}
