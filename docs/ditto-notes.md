# Ditto notes (verified 2026-11-29)

This file is the single source of truth for every Ditto API used in Galley Brain. **If an API is not in here, we don't use it until it has been verified and added.** Each section lists its sources.

## How this was verified

| ID | Source | What it is |
| - | - | - |
| **[docs]** | `https://docs.ditto.live/llms.txt` → each page's `.md` export, fetched 2026-11-29 | Official v5 ("latest") docs |
| **[js-types]** | `npm pack @dittolive/ditto@5.2.0` → `types/ditto.d.ts` | Public TypeScript declarations shipped in the JS/Node SDK |
| **[kt-src]** | `com.ditto:ditto-kotlin:5.2.0-sources.jar` on Maven Central | Public Kotlin facade sources (published by Ditto) |
| **[swift-if]** | `DittoSwift.xcframework.zip` 5.2.0 (SHA-256 `a26ba4c0…8b4f`, matches `Package.swift` checksum) → `arm64-apple-ios.swiftinterface` | Public Swift module interface |
| **[registry]** | npm dist-tags, Maven `maven-metadata.xml`, `git ls-remote` on `getditto/DittoSwiftPackage`, PyPI JSON | Released version numbers |

We only read public API surfaces (docs, type declarations, published source jars, module interfaces). We don't decompile or disassemble any binaries; the Ditto Binary License forbids that.

Where the docs and the shipped types disagree, **the shipped types win**. Each conflict is listed in [§15](#15-doc-vs-sdk-discrepancies-found).

---

## 1. Versions

| SDK | Latest stable | Notes | Source |
| - | - | - | - |
| Swift (`DittoSwift`, SwiftPM only) | **5.2.0** | 5.3.0-rc.2 tagged; CocoaPods retired in v5 | [registry], [docs: Swift compat](https://docs.ditto.live/sdk/latest/compatibility/swift) |
| Kotlin / Android (`com.ditto:ditto-kotlin`) | **5.2.0** | Rewritten in Kotlin Multiplatform for v5 | [registry], [docs: Kotlin install](https://docs.ditto.live/sdk/latest/install-guides/kotlin) |
| JavaScript / Node (`@dittolive/ditto`) | **5.2.0** | `latest` dist-tag; ships `node/ditto.linux-arm64.node` | [registry], [js-types] |
| Python (`dittolive-ditto`) | 5.2.0.dev0 | **Public Preview** | [registry], [docs: Python compat](https://docs.ditto.live/sdk/latest/compatibility/python) |
| Go | 5.0.0-go-preview.3 | **Public Preview** | [docs: Go compat](https://docs.ditto.live/sdk/latest/compatibility/go) |
| C++ / Rust / C# / Java (server) | 5.2.0 | GA; not used here | [docs] |

- v4 gets 18 months of LTS (to Dec 2027). v5 meshes interoperate with v4.11+ peers. [docs: What's new in v5](https://docs.ditto.live/sdk/latest/v5-whats-new)
- 5.2 highlights that matter to us: AWDL self-recovery, Wi-Fi Aware meshes of 3+ Android devices no longer split into pairs, BLE on Android no longer crashes when L2CAP can't open, faster reconnects to recently seen peers. [docs: release notes hub](https://docs.ditto.live/sdk/latest/release-notes-hub/kotlin)

### Toolchain requirements

| Platform | Requirement | Source |
| - | - | - |
| Swift SDK ≥ 5.1 | **Xcode 26.2+ and Swift 6.2+**. The 5.2.0 interface is built with Swift 6.2.4, so Swift 5.0.x is the last line that works with Xcode 16. iOS 15+ deployment target. | [docs: Swift compat], [swift-if] header |
| Kotlin SDK 5.2.0 | minSdk 24, **compileSdk 36**, JDK 17. The published module depends on **kotlin-stdlib 2.3.21** and kotlinx-coroutines 1.9.0, so the app should use Kotlin 2.3.x. | [docs: Kotlin install], `ditto-kotlin-5.2.0.module` on Maven |
| Node SDK | Node 18 LTS+; Linux ARM64 listed as "Ubuntu 22.04 LTS and later"; **Raspberry Pi explicitly listed as a supported device** | [docs: Node compat](https://docs.ditto.live/sdk/latest/compatibility/nodejs) |
| Linux BLE (any SDK) | **BlueZ ≥ 5.66**, plus iOS-interop tweaks (see §8) | [docs: Bluetooth on Linux](https://docs.ditto.live/sdk/latest/deployment/bluetooth-on-linux) |

---

## 2. Which SDK runs where (for our hardware)

Transport support from the compatibility pages. ✅ = supported, — = not supported.

| Device | SDK | BLE | AWDL | Wi-Fi Aware | LAN | WebSocket |
| - | - | - | - | - | - | - |
| iPhone / iPad | Swift | ✅ | ✅ | — | ✅ | ✅ |
| Android phone | Kotlin | ✅ | — | ✅ | ✅ | ✅ |
| Android **emulator** | Kotlin | — | — | — | — | ✅ |
| iOS **simulator** | Swift | — | ✅ | — | ✅ | ✅ |
| Raspberry Pi (Linux aarch64) | Node / C++ / Rust / C# / Python (preview) / Go (preview) | ✅ | — | — | ✅ | ✅ |

**What this means with airplane mode on and the router off** (my inference from the table; to be confirmed on devices):

- iOS ↔ iOS: AWDL + BLE
- Android ↔ Android: Wi-Fi Aware + BLE (Wi-Fi Aware needs hardware support on each phone)
- iOS ↔ Android: **BLE only**
- Pi ↔ anything: **BLE only**, unless the Pi hosts a Wi-Fi hotspot (then LAN works for devices that join it)

Sources: [docs: Mesh networking](https://docs.ditto.live/key-concepts/mesh-networking), compatibility pages for [Swift](https://docs.ditto.live/sdk/latest/compatibility/swift), [Kotlin](https://docs.ditto.live/sdk/latest/compatibility/kotlin), [Node](https://docs.ditto.live/sdk/latest/compatibility/nodejs), [C++](https://docs.ditto.live/sdk/latest/compatibility/cpp).

**Decision for the Pi: Node.js (TypeScript) SDK 5.2.0.** It's GA (Python and Go are preview), the Pi is listed by name, the npm tarball ships `ditto.linux-arm64.node`, and one process can run Ditto, the RAG pipeline, the llama.cpp HTTP client and the dashboard web/WebSocket server.

---

## 3. Identity, auth and licensing in v5 (the big one)

v5 removed the v4 `DittoIdentity` types. Instead, `DittoConfig` takes a **connect mode**:

| v4 identity | v5 equivalent | Works with no internet ever? |
| - | - | - |
| `OnlinePlayground(appId, token)` | `Connect.Server(url)` + `auth.expirationHandler` that calls `auth.login(token, development provider)` | **No.** Each device must reach Ditto Server once to get a certificate, then it syncs P2P offline until that certificate expires. |
| `OnlineWithAuthentication` | `Connect.Server(url)` + custom provider | Same as above |
| `OfflinePlayground(appId)` | `Connect.SmallPeersOnly()` + `setOfflineOnlyLicenseToken(token)` | Yes, **license token required** |
| `SharedKey(appId, key)` | `Connect.SmallPeersOnly(privateKey = key)` (+ license token) | Yes, **license token required** |
| `Manual(...)` | Removed | — |

Source: [docs: Kotlin v4→v5 migration, identity table](https://docs.ditto.live/sdk/latest/migration-guides/kotlin-v4); the same mapping appears in the Swift, Node and Rust guides.

Facts:

1. **`smallPeersOnly` can't sync until it's activated with an offline license token.** From [js-types] `setOfflineOnlyLicenseToken`: *"You cannot initiate sync with `Ditto` before you have activated it. The offline license token is only valid for the `smallPeersOnly` mode."* Error codes include `activation/not-activated` and `activation/license-token-expired`.
2. Offline license tokens are "generally issued by Ditto personnel to customers with a production agreement". When issued, they appear on the Portal **Connect** tab and need the *Access offline-only licenses* role permission. They expire after **30 days by default**. [docs: Getting SDK connection details](https://docs.ditto.live/cloud/portal/getting-sdk-connection-details)
3. Server/development mode: *"Server authenticated applications must connect to Ditto Server first before going offline."* After login, *"client re-authentication does not occur until the device's local certificate expires"*. [docs: Troubleshooting](https://docs.ditto.live/sdk/latest/deployment/troubleshooting)
   - **Measured 2026-11-29** (Node SDK 5.2.0 on macOS, galley-brain database, development token): first login and WebSocket connection took **4.0 s**. The SDK then logged `notifying login provider in 259186 seconds` and `Requesting refresh of X.509 cert in 259132 seconds`, i.e. **about 3.0 days**. That's when the SDK *tries to refresh*; the certificate itself may last longer, which we haven't measured. Working rule: **every device must come online (the "gate") at least once every 3 days.**
   - On a fresh store the expiration handler fires right away with `secondsRemaining = 0`; that first call is the login.
4. In development mode *"all devices share the same certificate"*, with no per-device identity or permissions. Shared key mode is also all-or-nothing access. Both are fine for a demo with synthetic data. [docs: FAQ](https://docs.ditto.live/home/faq)
5. `smallPeersOnly` with `privateKey: null` means **no transport encryption** ([js-types] `DittoConfigConnectSmallPeersOnly`). Always pass a shared key.
6. Shared keys are generated with `ditto-authtool generate-shared-key` or `openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -outform pem | openssl pkcs8 -topk8 -nocrypt -outform der | base64` (on macOS, drop `-w 0`). [docs: Auth & authorization](https://docs.ditto.live/key-concepts/authentication-and-authorization)
7. `ditto.auth` is **null/absent in `smallPeersOnly`** (Kotlin docs: "guard with `?.let {}`"). In server mode, `sync.start()` **throws if no expiration handler is set** ([js-types] `DittoConfigConnectServer`).

**Consequence for the demo** (decision in `plan.md`): we support both modes behind a config flag.
- **Mode A, "gate sync"** (works today): `server` + development token. Every device opens the app online once before the flight, then goes into airplane mode. To keep crew data from going to the cloud while devices are online, set collection sync scopes to `SmallPeersOnly` (§6).
- **Mode B, "air-gapped"** (preferred if we get a token): `smallPeersOnly` + shared key + offline license token.

---

## 4. Initialization (verified signatures)

### Kotlin (Android) — [kt-src] `DittoConfig.kt`, `DittoFactory.kt`, `Ditto.kt`
```kotlin
import com.ditto.kotlin.*            // v5 package is com.ditto.kotlin (v4 was live.ditto)

val config = DittoConfig(
    databaseId = BuildConfig.DITTO_DATABASE_ID,
    connect = DittoConfig.Connect.Server(url = BuildConfig.DITTO_SERVER_URL),   // url: String
    // or: DittoConfig.Connect.SmallPeersOnly(privateKey = BuildConfig.DITTO_SHARED_KEY)
)
val ditto = DittoFactory.create(config)          // not suspend; keep ONE instance in Application
ditto.auth?.let { auth ->                         // null in SmallPeersOnly
    auth.expirationHandler = { d, _ ->            // suspend lambda
        d.auth?.login(token = DEV_TOKEN, provider = DittoAuthenticationProvider.development())
    }
}
// SmallPeersOnly only: ditto.setOfflineOnlyLicenseToken(LICENSE)
ditto.deviceName = "Crew 3A · Priya"              // public var deviceName: String
ditto.sync.start()
```
- Android `Context` is handled internally by `DittoInitializer` (AndroidX Startup), so no context parameter. [docs: Kotlin migration]
- Runtime permissions: `DittoSyncPermissions(activity).missingPermissions()`, then launch a `RequestMultiplePermissions` launcher, then call **`ditto.refreshPermissions()`** once granted. [docs: Kotlin install]
- Optional background sync: declare `com.ditto.kotlin.transports.DefaultDittoForegroundService` (type `connectedDevice`). It starts and stops with `sync.start()`/`sync.stop()`. [docs: Kotlin install]
- R8: `-keep class com.ditto.** { *; }` and `-keep, includedescriptorclasses class org.rustls.platformverifier.** { *; }`. [docs: Kotlin install]

### Swift (iOS) — [swift-if]
```swift
import DittoSwift
import Foundation   // v5 no longer re-exports Foundation

let config = DittoConfig(databaseID: dbID,
                         connect: .server(url: URL(string: serverURL)!))   // or .smallPeersOnly(privateKey: key)
let ditto = try await Ditto.open(config: config)        // also Ditto.openSync(config:)
ditto.auth?.expirationHandler = { ditto, _ in           // @Sendable async
    ditto.auth?.login(token: devToken, provider: .development) { _, error in /* log */ }
}
// smallPeersOnly only: try ditto.setOfflineOnlyLicenseToken(license)
ditto.deviceName = "Crew 1C · Sam"
try ditto.sync.start()
```
- Info.plist: `NSBluetoothAlwaysUsageDescription`, `NSBluetoothPeripheralUsageDescription`, `NSLocalNetworkUsageDescription`, `NSBonjourServices = ["_http-alt._tcp."]`. Background Modes: *Uses Bluetooth LE accessories* and *Acts as a Bluetooth LE accessory*. [docs: Swift install](https://docs.ditto.live/sdk/latest/install-guides/swift)

### Node (Pi brain) — [js-types]
```ts
import { init, Ditto, DittoConfig, Authenticator } from '@dittolive/ditto'
await init()     // on Node this loads the native addon; the CDN WASM fetch is web-only [docs: JS install]
const config = new DittoConfig({
  databaseID,
  connect: { mode: 'server', url },           // or { mode: 'smallPeersOnly', privateKey }
  persistenceDirectory: '/var/lib/galley-brain/ditto',
})
const ditto = await Ditto.open(config)
await ditto.auth.setExpirationHandler(async (d, secs) => {
  await d.auth.login(devToken, Authenticator.DEVELOPMENT_PROVIDER)
})
// smallPeersOnly only: ditto.setOfflineOnlyLicenseToken(license)
ditto.deviceName = 'Galley Brain'
ditto.sync.start()
```
- `DittoConfig` constructors: `new DittoConfig(options)` or `new DittoConfig(id, connect, persistenceDirectory?)`. `systemParameters` can be set in the config (5.2+) so they apply before startup. [js-types]
- **To verify on the Pi:** `init()` works with no network.

---

## 5. DQL essentials we rely on

- Single API: `store.execute(query, args)` on every platform. The legacy query builder is gone in v5. [docs: What's new]
  - Kotlin: `suspend fun execute(...)`. Results are auto-closed; **extract plain values inside the lambda and never keep `QueryResultItem`s around** (use-after-free / memory). [docs: observing], [kt-src]
  - Swift: `try await ditto.store.execute(query:arguments:)`. JS: `await ditto.store.execute(query, args)`.
- **Schema-free by default in v5** (`DQL_STRICT_MODE=false`): objects are **MAPs** and merge field by field, scalars and arrays are registers. Dot-notation `SET a.b = …` works. [docs: Strict mode](https://docs.ditto.live/dql/strict-mode), [docs: UPDATE](https://docs.ditto.live/dql/update)
  - Prefer MAPs over arrays for anything edited concurrently. [docs: glossary "MAP"]
- `INSERT INTO c DOCUMENTS (:doc) ON ID CONFLICT [FAIL | DO NOTHING | DO UPDATE | DO MERGE | DO UPDATE_LOCAL_DIFF]`. The default is `FAIL`. [docs: INSERT](https://docs.ditto.live/dql/insert)
- `UPDATE c SET f = :v, m.k = :v2 UNSET x WHERE _id = :id [RETURNING …]`. [docs: UPDATE]
- Typed fields need a collection definition and the `COLLECTION` keyword: `INSERT INTO COLLECTION notes (photo ATTACHMENT) DOCUMENTS (:doc)`, `SELECT * FROM COLLECTION notes (photo ATTACHMENT) WHERE …`. [docs: attachments]
- Arrow syntax (`->`) for maps was **removed in v5**. [docs: UPDATE]
- Document size: soft limit **256 KiB** (logs a warning), hard limit **5 MiB** (writes fail; enforced since 5.1). [docs: Document size limits](https://docs.ditto.live/best-practices/document-size-limits)
- **BLE effective throughput is roughly 20 KB/s** (Ditto's own figure). This drives our streaming design. [docs: Document size limits]
- Local virtual collections: `system:system_info`, `system:request_history`, `system:sync_degradations` (5.2). They never replicate. [docs: What's new], [release notes 5.2]

---

## 6. Sync: subscriptions vs observers, multi-hop, scopes

- **Subscription** (`ditto.sync.registerSubscription(query, args)`) = "what I want **other peers** to send me". **Observer** (`ditto.store.registerObserver(query, handler, args)`) = "tell me when my **local** store changes". Observers do not change what syncs. [docs: Managing subscriptions](https://docs.ditto.live/sdk/latest/sync/syncing-data), [docs: FAQ]
- Subscriptions **reject `LIMIT`, `ORDER BY` and joins**. Put those in observers or `execute`. [docs: Managing subscriptions]
- Keep subscriptions stable and register them at app start, not inside auth callbacks. [docs: Troubleshooting]
- Cancelling: Swift/JS `subscription.cancel()` and `isCancelled`; Kotlin `subscription.close()` and `isClosed`. [docs]
- **Multi-hop rule:** *"a device can relay only the documents it stores, that is, the documents that its own subscriptions match."* So every crew device must subscribe to `questions` and `answers`, otherwise answers can't hop through it. [docs: FAQ](https://docs.ditto.live/home/faq), [docs: glossary "Multi-hop Sync"](https://docs.ditto.live/home/glossary)
- **Observer delivery:** *"A local write may not be delivered to store observers before the write operation returns."* Don't read back observer state right after `execute`. [docs: Reacting to data changes](https://docs.ditto.live/sdk/latest/crud/observing-data-changes)
- Observer signatures:
  - Swift: `registerObserver(query:arguments:deliverOn: = .main, handler:) throws -> DittoStoreObserver`; cancel with `observer.cancel()`. [swift-if]
  - Kotlin: `registerObserver(query, arguments) { result -> }` with a **suspend** handler, or `observe()` returning `Flow`, or `collect()` for backpressure; close with `observer.close()`. [kt-src], [docs]
  - JS: `registerObserver(query, handler, args)`. **The handler comes before the args.** [js-types]
- **Sync scopes**: `ALTER SYSTEM SET USER_COLLECTION_SYNC_SCOPES = {coll: 'AllPeers' | 'BigPeerOnly' | 'SmallPeersOnly' | 'LocalPeerOnly'}`. The setting **resets on every Ditto init**, so re-apply it each launch or put it in `DittoConfig` system parameters (5.2+). [docs: Configuring collection sync](https://docs.ditto.live/sdk/latest/sync/sync-scopes)
- Remote small peers by address: `ALTER SYSTEM SET TRANSPORTS_DISCOVERED_PEERS = [{'address':'tcp://IP:PORT','type':'force'}]`. [docs: Customizing transports](https://docs.ditto.live/sdk/latest/sync/customizing-transport-configurations)

---

## 7. Presence (for the debug screen and the dashboard)

The graph shape is the same on all three SDKs. Field names differ:

| | Swift [swift-if] | Kotlin [kt-src] | JS [js-types] |
| - | - | - | - |
| Graph | `DittoPresenceGraph { localPeer, remotePeers }` + `allConnectionsByID()` | `DittoPresenceGraph { localPeer, remotePeers }` + `serializeToJson()` | `PresenceGraph { localPeer, remotePeers }` |
| Peer key | `peerKey` | `peerKey` | `peerKey` |
| Peer fields | `connections, deviceName, isConnectedToDittoServer, os, dittoSDKVersion, isCompatible, peerMetadata` | same, plus `address` | same |
| Connection | `DittoConnection { id, **type**, peer1, peer2 }` | `DittoConnection { id, **connectionType**, peer1, peer2 }` | `{ id, **connectionType**, peer1, peer2 }` |
| Types | `.bluetooth .accessPoint .p2pWiFi .webSocket .multicast` | `Bluetooth AccessPoint P2PWiFi WebSocket Multicast` | `'Bluetooth' 'AccessPoint' 'P2PWiFi' 'WebSocket' 'Multicast'` |
| Observe | `presence.observe(didChangeHandler:) -> DittoObserver` (also `graphPublisher()`) | `presence.observe(): Flow<DittoPresenceGraph>` | `presence.observe(handler) -> Observer` with `.stop()` |
| Set metadata | `try presence.setPeerMetadata([String: Any?])` | `presence.setPeerMetadata(Map)` or `peerMetadataJsonString` | `await presence.setPeerMetadata(obj)` |

- `remotePeers` contains every peer the local peer knows about, **directly or through other peers**. That gives us the full mesh topology (with per-link transport) from the Pi's point of view, which is exactly what the dashboard needs. [js-types] `PresenceGraph` docs
- Connection IDs are deterministic per peer pair and transport, e.g. `"1<->2:Bluetooth"`. [js-types]
- Peer metadata is sent during the connection handshake and is visible to everyone, so **keep it tiny and non-sensitive** (role, seat, short name). It may be empty when a peer first appears. [docs: Using mesh presence](https://docs.ditto.live/sdk/latest/sync/using-mesh-presence), [js-types]
- Android: always close presence observers, or collect the Flow in `lifecycleScope`. [docs]
- **Connection request handler**: `presence.connectionRequestHandler` receives `{peerKey, connectionType, peerMetadata, identityServiceMetadata}` and returns allow or deny. *"Triggered for both outbound and inbound connections … after the connection handshake is established."* It must always answer. [docs: Limiting connections](https://docs.ditto.live/sdk/latest/sync/handling-connection-requests)
  - Swift: `@Sendable (DittoConnectionRequest) async -> DittoConnectionRequestAuthorization` (`.allow` / `.deny`). Kotlin: `DittoPresence.ConnectionRequestHandler { req -> DittoConnectionRequestAuthorization.Allow }` (suspend). JS: `async (req) => 'allow' | 'deny'`.
  - We use this for the **table-top "simulated range" topology** (see plan).
- Sync groups (`transportConfig.global.syncGroup`, UInt32) are an optimization, not security. [docs: Limiting connections]

---

## 8. Transports

- **All P2P transports are on by default.** Only touch config through `updateTransportConfig`. Supplying a fresh custom config object does *not* turn the defaults on. Changes take effect immediately, even while sync is running. [docs: Customizing transports]
  - Swift: `ditto.updateTransportConfig { c in c.peerToPeer.bluetoothLE.isEnabled = true; c.peerToPeer.lan.isEnabled = true; c.peerToPeer.awdl.isEnabled = true }`. [swift-if]
  - Kotlin: `ditto.updateTransportConfig { c -> c.peerToPeer.bluetoothLe.enabled = true; c.peerToPeer.lan.enabled = true; c.peerToPeer.wifiAware.enabled = true }`. [kt-src]
  - JS: `ditto.updateTransportConfig(c => { c.peerToPeer.bluetoothLE.isEnabled = true; c.peerToPeer.lan.isEnabled = true })`. [js-types]
- *"In the event of a Wi-Fi network disruption … Ditto does not automatically try to establish a new independent Bluetooth LE connection as a fallback"*. It keeps the links it already has. **Relevant to the "kill a node" healing demo: start with BLE links already up.** [docs: Mesh networking]
- In big meshes Ditto limits interconnections and churns connections at random to avoid "islanding". BLE supports few concurrent connections and each one can take seconds to set up. [docs: Mesh networking]
- Peer crash detection: stops connection attempts in **under 15 s** (v5). [docs: What's new]
- Kotlin exposes `ditto.transportCondition: Flow<DittoTransportConditionEvent>` for transport health. [kt-src]
- **Linux / Pi BLE** [docs: Bluetooth on Linux]:
  1. BlueZ ≥ 5.66 (Raspberry Pi OS Bookworm and Trixie meet this; to be checked with `bluetoothctl --version`).
  2. Add `-P battery` to `ExecStart` of `bluetooth.service`. Otherwise iOS shows pairing prompts over and over.
  3. Set `ControllerMode = le` in `/etc/bluetooth/main.conf`.
  4. `sudo setcap 'cap_net_raw,cap_net_admin+eip' $(which hcitool)` for multiple advertisements.
- LAN discovery uses UDP multicast (v5) and mDNS/Bonjour on Apple (`_http-alt._tcp.`). [docs: What's new], [docs: Swift install]

---

## 9. Attachments (photos on incident notes)

- Create: Swift `try await store.newAttachment(path:metadata:)` or `newAttachment(data:metadata:)`. Kotlin `store.newAttachment(pathOrInputStream, metadata)`, closeable, used with `.use { }`. JS `await store.newAttachment(pathOrData, metadata)`. Metadata is a string→string map. [swift-if], [kt-src], [js-types], [docs: Large binary files](https://docs.ditto.live/sdk/latest/crud/working-with-attachments)
- Store the token in a doc with a declared type: `INSERT INTO COLLECTION notes (photo ATTACHMENT) DOCUMENTS (:doc)`.
- Read: `SELECT * FROM COLLECTION notes (photo ATTACHMENT) WHERE _id = :id` → token `{id, len, metadata}` → fetch:
  - Swift: `try store.fetchAttachment(token:deliverOn:onFetchEvent:) -> DittoAttachmentFetcher` with events `.completed(attachment)`, `.progress`, `.deleted`. **Keep the fetcher alive until it finishes.**
  - Kotlin: `suspend store.fetchAttachment(tokenMap, onFetchProgress)` → `DittoAttachmentFetchResult.Completed | Deleted`.
  - JS: `await store.fetchAttachment(token, event => event.type === 'Completed' | 'Progress' | 'Deleted')`.
- **Small peers never fetch attachment data automatically.** An attachment only syncs when a synced document references its token. Attachments are immutable: to change one, swap the token with `UPDATE`. Blobs sit outside the document store, so they don't count toward document size limits. [docs: Large binary files]
- Over BLE (about 20 KB/s), a 200 KB JPEG takes roughly 10 s per hop. **Resize and compress photos on the device** (target ≤ 150 KB) before creating the attachment.

---

## 10. Data Streams (considered, not used)

- New in 5.2, **Public Preview**, **Swift and Kotlin only**. Bidirectional raw bytes between two peers over named topics, relayed across hops without storing anything. Built on "NGN"; you opt in with `ngn_data_streams_enabled`. [docs: Data streams](https://docs.ditto.live/sdk/latest/sync/data-streams)
- **It's not available on Linux/Node**, and our answers need to be stored anyway (crew history, late joiners, devices several hops away and offline for a while). So answer streaming uses **document sync**. Worth revisiting if a Linux SDK gets Data Streams.

## 11. Vector search: Ditto has none

The docs index has no vector, embedding or similarity search features (searched every page; the only "embedding" hits are about embedding bytes in documents). **Embeddings and retrieval live on the Pi.** Ditto only syncs questions, answers, notes and citations.

## 12. Observability we can use

- `system:sync_degradations` shows documents that aren't syncing (5.2). [release notes 5.2]
- Preview DQL function that **traces how a change moves through the mesh** (5.2+). It needs `dql_enable_preview_mode` and must run in a write transaction before the change. Possible Phase 3 stretch: show the actual hop path of a question on the dashboard. [docs: Tracing document propagation](https://docs.ditto.live/sdk/latest/sync/tracing-document-propagation)
- Logs: look for `AuthClient: authentication request succeeded` / `refreshing token in N seconds`. [docs: Troubleshooting]

## 13. Testing guidance from Ditto

- Unit tests: wrap Ditto behind an interface and mock it. For a real instance in tests, use an offline identity with no license token and **don't start sync**. [docs: Testing](https://docs.ditto.live/sdk/latest/deployment/testing)
- Android emulators can't do BLE, LAN or Wi-Fi Aware, and the iOS simulator can't do BLE ([§2](#2-which-sdk-runs-where-for-our-hardware)). **Mesh behavior must be tested on real devices.**

## 14. License notes

- The SDK ships under the **"Ditto Binary License"** (`LICENSE.md` in the npm package): redistribution in binary form is allowed with the notice, **no reverse engineering**, and the Ditto name can't be used to endorse derived products without permission. The binary license has no benchmark clause. **We haven't reviewed the Ditto Portal terms of service**, so per the ground rules we publish no benchmarks or comparisons, only our own demo's end-to-end latency. Our README must not suggest Ditto endorses the project.

## 15. Doc vs SDK discrepancies found

| # | Docs say | Shipped 5.2.0 API says | Use |
| - | - | - | - |
| 1 | Swift presence: `localPeer.peerKeyString` | `DittoPeer.peerKey` ([swift-if]) | `peerKey` |
| 2 | (implied) `connectionType` everywhere | Swift `DittoConnection.type`; Kotlin/JS `connectionType` | per-platform |
| 3 | Transports page: "Some inline examples still show v4-era constructors" | v5 `DittoConfig` | §4 snippets |
| 4 | "Online Playground" in older pages | Renamed **development mode** / `DittoAuthenticationProvider.development` | development |
| 5 | Kotlin presence snippet uses `peerMetadata = mapOf(...).toDittoJson()` | `peerMetadata: DittoJsonSerializable.ObjectValue`, plus convenience `setPeerMetadata(Map)` | `setPeerMetadata(Map)` |
| 6 | Development-mode certificate lifetime | Not documented | **Measured: refresh scheduled ~3.0 days after login** (§3) |
| 7 | JS docs show both `new DittoConfig(id, connect)` and `new DittoConfig({databaseID, connect})` | Both overloads exist | options object |
| 8 | (not in the pages we read) | **Ditto's core reads every environment variable starting with `DITTO_` as a system parameter.** At init it logs `The Ditto environment variable database_id is set, but it is not a known system parameter…` for each unknown one. | Never name app config `DITTO_*`. Ours uses `GALLEY_DITTO_*`. |

## 16a. Verified while building Phase 1 (2026-11-30)

Things we ran, not just read:

| What | Result |
| - | - |
| Two Node peers on one Mac, LAN only, `SmallPeersOnly` sync scopes | Each saw the other as `AccessPoint` within ~2 s; a note inserted on one appeared on the other in ~1 s. |
| Android app (emulator, API 35, Apple silicon) ↔ Node peer on the host Mac | Notes and questions synced both ways. **The emulator formed a LAN (`AccessPoint`) link to the Mac**, although the compatibility table lists emulators as WebSocket-only. Treat this as an observation, not a guarantee. |
| Kotlin `store.observe(query) { result -> … }` | Returns `Flow<T>`; decoding `item.jsonString()` with kotlinx.serialization works for docs written by Node. |
| Kotlin `DittoPeer.peerMetadata` | A `DittoJsonSerializable.ObjectValue` that is also a `Map<String, DittoJsonSerializable>`; read values with `.stringOrNull`. `DittoPeerOs` names are `Ios`, `Android`, `Linux`, `MacOS`, … |
| Kotlin foreground service | `DittoForegroundService` start is declared `@Throws(SecurityException, ForegroundServiceStartNotAllowedException)`, so we **start sync only after the permission prompt**. |
| Swift query items | Expose `jsonData()` (Kotlin: `jsonString()`). Swift 6 strict mode compiles cleanly when Ditto callbacks are `@Sendable` closures that hop to the main actor with plain values. `presence.observe` and `auth.observeStatus` take non-`@Sendable` closures, so mark them `@Sendable` explicitly. |
| Xcode 16.4 (Swift 6.1.2) vs DittoSwift 5.2.0 (built with Swift 6.2.4) | Typechecking against the module interface works, but Ditto requires Xcode 26.2+, and deploying to iOS 26 devices needs Xcode 26 anyway. |
| JS `store.execute(query, args)` typing | TypeScript `interface` types aren't assignable to `DQLQueryArguments`; use `type` aliases for document shapes. |
| Node startup | The SDK prints a cosmetic `some trace filter directives would enable traces that are disabled statically` warning even with `RUST_LOG` unset. |
| **iPhone 15 Pro (iOS 26, Xcode 27.2 build) ↔ Node peer on a Mac with only AWDL enabled**, both `SmallPeersOnly` | Linked as `P2PWiFi` about 3 s after the Mac peer started. A note posted on the Mac (no LAN, no cloud upload) appeared on the iPhone; the Mac's fresh store got the iPhone's notes. The iPhone's presence dropped the Mac about 5 s after it quit. |
| Sync scopes direction | `SmallPeersOnly` controls what a device **sends**. A `SmallPeersOnly` device online still **downloads** documents that *other* peers uploaded to Ditto Server (our iPhone pulled notes an emulator test had uploaded). Matches the docs: scopes "control how documents on a device flow out". |
| Capturing a physical iPhone's screen | Xcode 27: `xcrun devicectl device capture screenshot --device <UDID> --destination shot.png`. Useful for scripted demo checks. |
| **Pixel 9a (Android 17) ↔ iPhone 15 Pro (iOS 26)**, Pixel LAN + Wi-Fi Aware off, both `SmallPeersOnly` | With all transports on they linked as `AccessPoint` + `Bluetooth`. With the Pixel limited to BLE the link showed `Bluetooth` only, and a note from the Pixel was on the iPhone in under ~3 s (first screenshot). |
| Android apps launched while the phone is locked/dozing | Login fails with `AuthenticationException: Could not connect to authentication server` (Doze blocks network). Ditto retries every 60 s and signs in once the phone is unlocked. |
| **Multi-hop relay, all offline** (Mac AWDL-only ⟷ iPhone ⟷ Pixel BLE-only) | The Mac saw the Pixel as "2 hops via iPhone" and vice versa. Notes crossed 2 hops in 2.6 to 3.5 s in both directions; the iPhone relayed because it subscribes to `notes` (§6 multi-hop rule). |
| **Node SDK on the Pi (Debian 13, BlueZ 5.82)** | Works as shipped (`ditto.linux-arm64.node`). After Ditto's BlueZ settings (`-P battery`, `ControllerMode = le`, user in `bluetooth` group) the Pi formed **Bluetooth LE links with both the iPhone and the Pixel**, plus LAN. |
| `connectionRequestHandler` for simulated range | Denying the iPhone's peer name on the Pi (then turning transports off/on so existing links are re-made) left the iPhone **2 hops via the Pixel**; Ditto routed answers through the Pixel with ~0.2–0.3 s added. Deny blocks only the direct link, not routing through others (answers §16 Q3). |
| First sync after a BLE reconnect (iOS ↔ Android) | Twice, the first document after the iPhone reconnected took about 1.5 to 2 min to cross the iPhone→Pixel BLE link; the same link then carried notes in 2.6 to 2.7 s. Cause unknown (initial sync handshake over BLE? GATT before L2CAP?). **To investigate with Ditto debug logs in Phase 3.** |
| Remote peers' `isConnectedToDittoServer` | Can be **stale** in other peers' presence graphs: the Pixel still showed as "online" to the Mac minutes after its network was gone. Only trust it for the local peer. |
| Taking a Node peer offline while the host stays online | `ditto.updateTransportConfig(c => c.connect.websocketURLs.splice(0))` after open: the peer stays authenticated from its cached certificate and never connects to Ditto Server (it logs a `webSocketURLs is empty` warning). Exposed as `--offline` on the mesh probe. |
| Node + Bluetooth on macOS | macOS **kills** a Node process that touches Bluetooth when its responsible app has no `NSBluetoothAlwaysUsageDescription` (Claude Code CLI, Terminal.app). AWDL and LAN don't need it. |
| App pitfall, not Ditto | Compose `LazyColumn` (with item keys) keeps the scroll position when new items are inserted above the first visible one, so documents that just synced in are invisible until you scroll. Follow new items while the user is at the top. |
| Android Studio 2026.2 upgrade assistant | Adds `gradle-daemon-jvm.properties` pinned to **JetBrains** JDK 21 with no download URL, so sync fails on Apple silicon ("No defined toolchain download url for MAC_OS on aarch64"). Fix: `./gradlew updateDaemonJvm --jvm-version=17` (no vendor), with the foojay resolver plugin in `settings.gradle.kts`. |
| Android Studio 2024.2 (Ladybug) + AGP 8.9.3 | Gradle sync fails: "Latest supported version is AGP 8.8.0", so no run configuration appears. Needs Android Studio Meerkat (2024.3.1) or newer. |

## 16b. Verified in Phases 2–4 (2026-11-30)

| What | Result |
| - | - |
| **DQL field paths** (Node 5.2.0, local store: `smallPeersOnly`, no licence, sync not started) | `SET m.abc_1 = …` works. `SET m.pi-galley = …` fails: *"DQL parser error: Unexpected token -"*. `SET m.1abc = …` fails (parser error). **Backtick-quoted** segments work: ``SET m.`pi-galley` = …`` and ``SET m.`1abc` = …`` store the keys `pi-galley` and `1abc`. |
| `INSERT` of an `_id` that already exists | The default (`FAIL`) throws *"Insert failed … Document CRDT error"*. `ON ID CONFLICT DO NOTHING` succeeds with 0 mutated documents, so client retries are idempotent. |
| Subscription with `ORDER BY` / `LIMIT` | `registerSubscription` throws *"Unsupported feature: Limit or Order by"*; the same query works in `execute` and observers (§6 confirmed). |
| `result.mutatedDocumentIDsV2()` (JS) | Lists the documents an `INSERT`/`UPDATE`/`DELETE` changed; `.length` gives the count. |
| Streaming text as MAP keys (Phase 2) | The brain appends `UPDATE answers SET chunks.c0007 = :piece, chunkCount = 8 WHERE _id = :id` every ~250 ms or 16 tokens; phones 2 hops away over BLE rendered it live, with ~0.2–0.3 s added by the hops ([streaming.md](streaming.md)). **Not verified:** whether each update ships only the new key over the wire. |
| Relay lost mid-stream (Phase 3 rehearsal, all-BLE mesh, phones in airplane mode) | Mac relay killed (SIGKILL) or Pixel Bluetooth turned off early in an answer: the brain's presence graph dropped it after 9.9 s and 6.7 s, and the asker 2 hops away still got the whole answer through the other relay ([DEMO.md](../DEMO.md#rehearsal-results-2026-11-30)). |
| **Relative `persistenceDirectory`** (JS) | Resolved under `Ditto.DEFAULT_ROOT_DIRECTORY`, **not the working directory**: macOS `~/Library/Application Support/ditto`, Linux `~/.local/share/ditto`, Windows `~/AppData/Roaming/ditto`. Omitted: `ditto-<databaseID>` in that root. `ditto.absolutePersistenceDirectory` gives the effective path; opening a directory another instance holds throws `persistenceDirectoryLocked`. [js-types] Found by the Phase 4 acceptance run. |
| **One database ID = one mesh** (Phase 4 acceptance run) | Test peers using our database linked straight away with the Galley Brain devices (they appear in presence) and, because they used a collection also called `notes`, received 12 Galley Brain notes and sent 2 test notes into it. Collections are shared by name across every app on the database. Use a separate database per app or test, or at least distinct collection names. |
| **Two Ditto processes with Bluetooth on one Linux machine** (Pi 5, BlueZ 5.82) | While a second Node peer ran with BLE on the Pi, the brain logged 24 BLE errors in 3 min (`Error reading from L2CAP … ConnectionAborted`, `Error writing to L2CAP … NotConnected`) against 0 in the 3 min before and after, and the second peer's Bluetooth link to the Mac kept dropping. Run one BLE-using Ditto process per machine, or turn BLE off in the extra one. |
| **`DELETE` syncs mesh-wide** (2026-11-30) | A short-lived Mac peer (LAN only) deleted 2 notes with `DELETE FROM notes WHERE _id = :id` while linked to the Pi, an iPhone, a Pixel and another Mac peer. A brand-new peer started afterwards synced the other 12 notes and neither deleted one, so no device still held them. |
| Phase 4 acceptance app, Mac ↔ Pi | Both peers `--offline` (no server URLs), notes `SmallPeersOnly`: a note from each machine reached the other over LAN (`AccessPoint`) within seconds. |
| Docs for AI assistants | Ditto runs a docs **MCP server at `https://docs.ditto.live/mcp`** (API reference, examples, anti-patterns), plus `https://docs.ditto.live/llms.txt` and a raw-Markdown export of every page (append `.md`). [docs: Connect AI Assistants](https://docs.ditto.live/home/mcp-integration) |

## 16. Open questions (Ditto-specific)

1. Can we get an **offline license token** for a portfolio/demo database? (Portal → Connect tab, or Ditto support/DevRel.) It decides between Mode A and Mode B.
2. ~~How long is the development-mode certificate valid?~~ Refresh is scheduled ~3.0 days after login (measured, §3). Still unknown: how long a device keeps syncing P2P *after* a missed refresh.
3. ~~Does a connection-handler deny stop routing?~~ No: it blocks only the direct link; relaying through other peers keeps working (verified on the Pi, §16a).
4. ~~Node SDK on Raspberry Pi OS (Debian)?~~ Works on Debian 13 (glibc 2.41), including BLE (§16a).
5. Does BLE between the Pi (BlueZ) and Android/iOS hold up through `sync.stop()`/`start()` churn and app backgrounding? (Field test.)
