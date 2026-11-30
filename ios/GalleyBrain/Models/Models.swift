import Foundation

// Document shapes shared by all peers (docs/plan.md §3). Timestamps are epoch ms from the
// writer's own clock and are display-only: we never subtract timestamps from different devices.
// Decoding is lenient (missing fields get defaults, unknown fields are ignored) so documents
// written by Android, the Pi or a future app version always decode.

struct Author: Codable, Hashable, Sendable {
    var name = ""
    var deviceName = ""
    var platform = ""

    init(name: String = "", deviceName: String = "", platform: String = "") {
        self.name = name; self.deviceName = deviceName; self.platform = platform
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
        deviceName = try c.decodeIfPresent(String.self, forKey: .deviceName) ?? ""
        platform = try c.decodeIfPresent(String.self, forKey: .platform) ?? ""
    }

    var dqlValue: [String: Any?] { ["name": name, "deviceName": deviceName, "platform": platform] }
}

struct Note: Codable, Identifiable, Hashable, Sendable {
    let _id: String
    var body = ""
    var kind = "info"
    var zone = ""
    var createdAt: Int64 = 0
    var author = Author()
    var id: String { _id }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        _id = try c.decode(String.self, forKey: ._id)
        body = try c.decodeIfPresent(String.self, forKey: .body) ?? ""
        kind = try c.decodeIfPresent(String.self, forKey: .kind) ?? "info"
        zone = try c.decodeIfPresent(String.self, forKey: .zone) ?? ""
        createdAt = c.decodeEpochMs(forKey: .createdAt)
        author = try c.decodeIfPresent(Author.self, forKey: .author) ?? Author()
    }
}

struct Question: Codable, Identifiable, Hashable, Sendable {
    let _id: String
    var text = ""
    var zone = ""
    var seat = ""
    var createdAt: Int64 = 0
    var status = "pending"
    var askedBy = Author()
    var claims: [String: Int64] = [:]
    var id: String { _id }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        _id = try c.decode(String.self, forKey: ._id)
        text = try c.decodeIfPresent(String.self, forKey: .text) ?? ""
        zone = try c.decodeIfPresent(String.self, forKey: .zone) ?? ""
        seat = try c.decodeIfPresent(String.self, forKey: .seat) ?? ""
        createdAt = c.decodeEpochMs(forKey: .createdAt)
        status = try c.decodeIfPresent(String.self, forKey: .status) ?? "pending"
        askedBy = try c.decodeIfPresent(Author.self, forKey: .askedBy) ?? Author()
        claims = (try? c.decodeIfPresent([String: Int64].self, forKey: .claims)) ?? [:]
    }
}

struct Source: Codable, Hashable, Sendable {
    var n = 0
    var file = ""
    var heading = ""
    /// "allergy-handling › Nut allergy procedure"
    var label: String { "\(file.replacingOccurrences(of: ".md", with: "")) › \(heading)" }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        n = (try? c.decodeIfPresent(Int.self, forKey: .n)) ?? 0
        file = (try? c.decodeIfPresent(String.self, forKey: .file)) ?? ""
        heading = (try? c.decodeIfPresent(String.self, forKey: .heading)) ?? ""
    }
}

/// Written by the brain (brain/src/answerer.ts). Streams by appending `chunks.cNNNN`; `text` is final once done.
struct Answer: Codable, Identifiable, Hashable, Sendable {
    let _id: String
    var questionId = ""
    var status = "streaming"
    var chunks: [String: String] = [:]
    var text = ""
    var sources: [Source] = []
    var model = ""
    var tokensPerSec: Double?
    var startedAt: Int64 = 0
    var id: String { _id }

    var isDone: Bool { status == "done" }
    var displayText: String {
        isDone && !text.isEmpty ? text : chunks.keys.sorted().map { chunks[$0] ?? "" }.joined()
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        _id = try c.decode(String.self, forKey: ._id)
        questionId = (try? c.decodeIfPresent(String.self, forKey: .questionId)) ?? ""
        status = (try? c.decodeIfPresent(String.self, forKey: .status)) ?? "streaming"
        chunks = (try? c.decodeIfPresent([String: String].self, forKey: .chunks)) ?? [:]
        text = (try? c.decodeIfPresent(String.self, forKey: .text)) ?? ""
        sources = (try? c.decodeIfPresent([Source].self, forKey: .sources)) ?? []
        model = (try? c.decodeIfPresent(String.self, forKey: .model)) ?? ""
        tokensPerSec = try? c.decodeIfPresent(Double.self, forKey: .tokensPerSec)
        startedAt = c.decodeEpochMs(forKey: .startedAt)
    }

    /// The answer to show for a question: a finished one first, else the newest live attempt.
    static func best(_ attempts: [Answer]) -> Answer? {
        attempts.filter { $0.status != "superseded" }
            .sorted { ($0.isDone ? 1 : 0, $0.startedAt) > ($1.isDone ? 1 : 0, $1.startedAt) }
            .first
    }
}

/// End-to-end latency measured on THIS device's monotonic clock for a question it asked.
struct LocalLatency: Hashable, Sendable {
    var firstWordsMs: Int?
    var completeMs: Int?
}

enum Crew {
    static let noteKinds = ["info", "incident", "handover"]
    static let zones = ["fwd-galley", "mid-cabin", "aft-galley", "flight-deck"]
}

extension KeyedDecodingContainer {
    /// Epoch milliseconds may arrive as an integer or a float depending on the writer's SDK.
    func decodeEpochMs(forKey key: Key) -> Int64 {
        if let v = try? decodeIfPresent(Int64.self, forKey: key) { return v }
        if let v = try? decodeIfPresent(Double.self, forKey: key) { return Int64(v) }
        return 0
    }
}
