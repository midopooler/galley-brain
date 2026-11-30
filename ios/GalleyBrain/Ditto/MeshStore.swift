import DittoSwift
import Foundation
import Observation
import UIKit

struct Profile: Equatable, Sendable {
    var name: String
    var zone: String
    var isComplete: Bool { !name.trimmingCharacters(in: .whitespaces).isEmpty }

    static func load() -> Profile {
        let d = UserDefaults.standard
        return Profile(name: d.string(forKey: "galley.name") ?? "", zone: d.string(forKey: "galley.zone") ?? Crew.zones[0])
    }

    func save() {
        UserDefaults.standard.set(name.trimmingCharacters(in: .whitespaces), forKey: "galley.name")
        UserDefaults.standard.set(zone, forKey: "galley.zone")
    }
}

/// Owns the app's single Ditto instance (docs/ditto-notes.md §4). Opening is separate from starting
/// sync, because sync waits until the crew member has entered a name (used as the device name and
/// in peer metadata). iOS shows the Bluetooth and Local Network prompts when sync starts.
///
/// Concurrency: Ditto callbacks are `@Sendable` closures that hop to the main actor with plain
/// values, so no Ditto result object outlives its callback (§5).
@MainActor
@Observable
final class MeshStore {
    enum Status: Equatable { case starting, waitingForSetup, syncing, failed(String) }
    struct Transports: Equatable { var bluetooth = true, lan = true, awdl = true }

    static let collections = ["notes", "questions", "answers"]

    let config = GalleyConfig.fromBundle()
    private(set) var status: Status = .starting
    private(set) var notes: [Note] = []
    private(set) var questions: [Question] = []
    /// questionId → all answer attempts (use `Answer.best`).
    private(set) var answers: [String: [Answer]] = [:]
    /// questionId → latency measured on this device, for questions asked here.
    private(set) var latency: [String: LocalLatency] = [:]
    @ObservationIgnored private var askedAt: [String: ContinuousClock.Instant] = [:]
    private(set) var mesh: MeshTopology.View?
    private(set) var authenticated = false
    private(set) var transports = Transports()
    /// Selected tab (0 Notes, 1 Ask, 2 Mesh). Debug links can switch it for screenshots.
    var selectedTab = 0
    var profile: Profile = .load() {
        didSet { profile.save(); publishPresence() }
    }

    @ObservationIgnored private var ditto: Ditto?
    @ObservationIgnored private var storeObservers: [DittoStoreObserver] = []
    @ObservationIgnored private var subscriptions: [DittoSyncSubscription] = []
    @ObservationIgnored private var presenceObserver: DittoObserver?
    @ObservationIgnored private var authObserver: DittoObserver?

    /// Opens the local store and starts local observers (the UI works offline before sync starts).
    func open() async {
        guard ditto == nil, status == .starting else { return }
        if let problem = config.problem { status = .failed(problem); return }
        do {
            let connect: DittoConfigConnect = config.isServerMode
                ? .server(url: URL(string: config.serverURL)!)
                : .smallPeersOnly(privateKey: config.sharedKey)
            let d = try await Ditto.open(config: DittoConfig(databaseID: config.databaseID, connect: connect))
            ditto = d

            if config.isServerMode {
                // Required in server mode; fires immediately on a fresh install (§3).
                let token = config.developmentToken
                d.auth?.expirationHandler = { ditto, _ in
                    ditto.auth?.login(token: token, provider: .development) { _, error in
                        if let error { print("[ditto] login failed (offline? will retry): \(error)") }
                    }
                }
                authObserver = d.auth?.observeStatus { @Sendable [weak self] status in
                    let ok = status.isAuthenticated
                    Task { @MainActor in self?.authenticated = ok }
                }
            } else {
                try d.setOfflineOnlyLicenseToken(config.offlineLicenseToken)
            }

            storeObservers.append(try d.store.registerObserver(query: "SELECT * FROM notes ORDER BY createdAt DESC LIMIT 200") { [weak self] result in
                let decoded = result.items.compactMap { try? JSONDecoder().decode(Note.self, from: $0.jsonData()) }
                Task { @MainActor in self?.notes = decoded }
            })
            storeObservers.append(try d.store.registerObserver(query: "SELECT * FROM questions ORDER BY createdAt DESC LIMIT 200") { [weak self] result in
                let decoded = result.items.compactMap { try? JSONDecoder().decode(Question.self, from: $0.jsonData()) }
                Task { @MainActor in self?.questions = decoded }
            })
            storeObservers.append(try d.store.registerObserver(query: "SELECT * FROM answers ORDER BY startedAt DESC LIMIT 300") { [weak self] result in
                let decoded = result.items.compactMap { try? JSONDecoder().decode(Answer.self, from: $0.jsonData()) }
                Task { @MainActor in self?.applyAnswers(decoded) }
            })
            presenceObserver = d.presence.observe { @Sendable [weak self] graph in
                let view = MeshStore.view(of: graph)
                Task { @MainActor in self?.mesh = view }
            }

            let p2p = d.transportConfig.peerToPeer
            transports = Transports(bluetooth: p2p.bluetoothLE.isEnabled, lan: p2p.lan.isEnabled, awdl: p2p.awdl.isEnabled)
            status = .waitingForSetup
        } catch {
            status = .failed("Couldn't open Ditto: \(error.localizedDescription)")
        }
    }

    /// Called once the crew profile exists. Idempotent.
    func startSync() async {
        guard let d = ditto, !d.sync.isActive else { return }
        do {
            d.deviceName = "\(profile.name) · \(UIDevice.current.model)"
            publishPresence()
            // Sync scopes reset on every launch and must be set before sync.start() (§6).
            if config.meshOnly {
                let scopes = Dictionary(uniqueKeysWithValues: Self.collections.map { ($0, "SmallPeersOnly") })
                let args: [String: Any?] = ["syncScopes": scopes]
                _ = try await d.store.execute(query: "ALTER SYSTEM SET USER_COLLECTION_SYNC_SCOPES = :syncScopes", arguments: args)
            }
            if subscriptions.isEmpty {
                // Every crew device subscribes to everything so it can relay for others (multi-hop rule, §6).
                for c in Self.collections {
                    subscriptions.append(try d.sync.registerSubscription(query: "SELECT * FROM \(c)"))
                }
            }
            try d.sync.start()
            status = .syncing
        } catch {
            status = .failed("Couldn't start sync: \(error.localizedDescription)")
        }
    }

    /// Peer metadata is sent in every handshake, so it stays tiny (§7).
    func publishPresence() {
        guard let d = ditto else { return }
        try? d.presence.setPeerMetadata(["r": "crew", "n": profile.name, "z": profile.zone, "p": "ios"])
    }

    func setTransports(_ t: Transports) {
        guard let d = ditto else { return }
        d.updateTransportConfig { c in
            c.peerToPeer.bluetoothLE.isEnabled = t.bluetooth
            c.peerToPeer.lan.isEnabled = t.lan
            c.peerToPeer.awdl.isEnabled = t.awdl
        }
        transports = t
    }

    private var me: Author {
        Author(name: profile.name, deviceName: ditto?.deviceName ?? UIDevice.current.model, platform: "ios")
    }

    func addNote(body: String, kind: String) async {
        guard let d = ditto else { return }
        let note: [String: Any?] = [
            "_id": UUID().uuidString.lowercased(),
            "body": body.trimmingCharacters(in: .whitespacesAndNewlines),
            "kind": kind,
            "zone": profile.zone,
            "createdAt": Int64(Date().timeIntervalSince1970 * 1000),
            "author": me.dqlValue,
        ]
        let args: [String: Any?] = ["note": note]
        do { _ = try await d.store.execute(query: "INSERT INTO notes DOCUMENTS (:note) ON ID CONFLICT DO NOTHING", arguments: args) }
        catch { print("[ditto] insert note failed: \(error)") }
    }

    /// Groups answers by question and records end-to-end latency for questions asked on this device,
    /// on this device's monotonic clock only (docs/plan.md §6).
    private func applyAnswers(_ list: [Answer]) {
        answers = Dictionary(grouping: list, by: \.questionId)
        guard !askedAt.isEmpty else { return }
        let now = ContinuousClock.now
        for (qid, t0) in askedAt {
            guard let a = Answer.best(answers[qid] ?? []) else { continue }
            var l = latency[qid] ?? LocalLatency()
            let ms = Int((now - t0).components.seconds * 1000) + Int((now - t0).components.attoseconds / 1_000_000_000_000_000)
            if l.firstWordsMs == nil, !a.displayText.isEmpty { l.firstWordsMs = ms }
            if l.completeMs == nil, a.isDone {
                l.completeMs = ms
                askedAt[qid] = nil
                print("[GalleyLatency] question=\(qid) firstWordsMs=\(l.firstWordsMs ?? -1) completeMs=\(ms) brainHops=\(mesh?.nearestBrain?.hops ?? -1)")
            }
            latency[qid] = l
        }
    }

    func askQuestion(text: String, seat: String) async {
        guard let d = ditto else { return }
        let id = UUID().uuidString.lowercased()
        askedAt[id] = ContinuousClock.now
        let question: [String: Any?] = [
            "_id": id,
            "text": text.trimmingCharacters(in: .whitespacesAndNewlines),
            "zone": profile.zone,
            "seat": seat.trimmingCharacters(in: .whitespaces),
            "createdAt": Int64(Date().timeIntervalSince1970 * 1000),
            "status": "pending",
            "askedBy": me.dqlValue,
            "claims": [String: Any?](),
        ]
        let args: [String: Any?] = ["question": question]
        do { _ = try await d.store.execute(query: "INSERT INTO questions DOCUMENTS (:question) ON ID CONFLICT DO NOTHING", arguments: args) }
        catch { print("[ditto] insert question failed: \(error)") }
    }

    #if DEBUG
    /// Debug builds only: lets test scripts post a note as this device, e.g.
    /// `xcrun devicectl device process launch --device <UDID> --payload-url 'galleybrain://debug/note?text=Hello' dev.galleybrain.crew`
    /// Used to time iPhone-originated sync on real hardware without tapping the screen.
    func handleDebugURL(_ url: URL) async {
        guard url.scheme == "galleybrain", url.host == "debug", url.path == "/note" || url.path == "/ask",
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
              let text = items.first(where: { $0.name == "text" })?.value, !text.isEmpty
        else { return }
        // A cold launch delivers the URL before the store is open; wait up to 10 s for sync.
        for _ in 0..<50 where ditto == nil || status != .syncing {
            try? await Task.sleep(for: .milliseconds(200))
        }
        if url.path == "/ask" {
            selectedTab = 1
            await askQuestion(text: text, seat: items.first(where: { $0.name == "seat" })?.value ?? "")
        } else {
            await addNote(body: text, kind: items.first(where: { $0.name == "kind" })?.value ?? "info")
        }
    }
    #endif

    // MARK: Presence → mesh view

    nonisolated private static func view(of graph: DittoPresenceGraph) -> MeshTopology.View {
        MeshTopology.build(local: peerIn(graph.localPeer), remote: graph.remotePeers.map(peerIn))
    }

    nonisolated private static func peerIn(_ p: DittoPeer) -> MeshTopology.PeerIn {
        var meta: [String: String] = [:]
        for (k, v) in p.peerMetadata { if let s = v as? String { meta[k] = s } }
        return MeshTopology.PeerIn(
            peerKey: p.peerKey,
            deviceName: p.deviceName,
            meta: meta,
            connections: p.connections.map {
                MeshTopology.Connection(id: $0.id, type: transportName($0.type), peer1: $0.peer1, peer2: $0.peer2)
            },
            connectedToServer: p.isConnectedToDittoServer,
            os: p.os.map(osName) ?? "unknown",
            sdk: p.dittoSDKVersion ?? ""
        )
    }

    /// Same names as Kotlin/JS (`DittoConnectionType`), so all platforms share labels.
    nonisolated private static func transportName(_ t: DittoConnectionType) -> String {
        switch t {
        case .bluetooth: "Bluetooth"
        case .accessPoint: "AccessPoint"
        case .p2pWiFi: "P2PWiFi"
        case .webSocket: "WebSocket"
        case .multicast: "Multicast"
        @unknown default: "\(t)"
        }
    }

    nonisolated private static func osName(_ os: DittoPeerOS) -> String {
        switch os {
        case .iOS: "iOS"
        case .android: "Android"
        case .linux: "Linux"
        case .macOS: "macOS"
        case .windows: "Windows"
        default: "other"
        }
    }
}
