import Foundation

/// Ditto connection settings from Info.plist, which gets them from Config/Secrets.xcconfig,
/// generated from the repo-root .env by scripts/ios-secrets.sh.
struct GalleyConfig: Sendable {
    let databaseID: String
    let mode: String
    let serverURL: String
    let developmentToken: String
    let offlineLicenseToken: String
    let sharedKey: String
    let meshOnly: Bool

    var isServerMode: Bool { mode != "smallPeersOnly" }
    var modeLabel: String { isServerMode ? "Gate sync (development token)" : "Air-gapped (shared key)" }

    /// Human-readable reason this config can't work, or nil if it looks usable.
    var problem: String? {
        if UUID(uuidString: databaseID) == nil {
            return "GALLEY_DITTO_DATABASE_ID is missing or not a UUID. Fill in .env, run scripts/ios-secrets.sh and rebuild."
        }
        if isServerMode && !serverURL.hasPrefix("https://") { return "GALLEY_DITTO_SERVER_URL is missing. Fill in .env, run scripts/ios-secrets.sh and rebuild." }
        if isServerMode && developmentToken.isEmpty { return "GALLEY_DITTO_DEVELOPMENT_TOKEN is missing." }
        if !isServerMode && (offlineLicenseToken.isEmpty || sharedKey.isEmpty) {
            return "smallPeersOnly mode needs GALLEY_DITTO_OFFLINE_LICENSE_TOKEN and GALLEY_DITTO_SHARED_KEY."
        }
        return nil
    }

    static func fromBundle(_ bundle: Bundle = .main) -> GalleyConfig {
        func s(_ key: String) -> String {
            (bundle.object(forInfoDictionaryKey: key) as? String ?? "").trimmingCharacters(in: .whitespaces)
        }
        return GalleyConfig(
            databaseID: s("GalleyDittoDatabaseID"),
            mode: s("GalleyDittoConnectMode").isEmpty ? "server" : s("GalleyDittoConnectMode"),
            serverURL: s("GalleyDittoServerURL"),
            developmentToken: s("GalleyDittoDevelopmentToken"),
            offlineLicenseToken: s("GalleyDittoOfflineLicenseToken"),
            sharedKey: s("GalleyDittoSharedKey"),
            meshOnly: s("GalleyMeshOnly").lowercased() != "false"
        )
    }
}
