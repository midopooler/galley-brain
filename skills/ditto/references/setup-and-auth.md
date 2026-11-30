# Setup and authentication (Ditto SDK 5.2.0)

Contents: versions and install · connect modes · credentials · Node/TypeScript skeleton · Swift skeleton · Kotlin skeleton · permissions · keeping a peer offline · shutting down

## Versions and install

| SDK | Package | Toolchain (5.2.0) |
| - | - | - |
| Node / JS | `npm install @dittolive/ditto@5.2.0` (pin the exact version) | Node 18 LTS or newer. Ships native addons, including `linux-arm64` (Raspberry Pi is listed as supported). On Node, `init()` loads the native addon. |
| Swift | SwiftPM only: `https://github.com/getditto/DittoSwiftPackage`, exact version `5.2.0`, product `DittoSwift` (CocoaPods was retired in v5) | **Xcode 26.2+ and Swift 6.2+**, iOS 15+ |
| Kotlin / Android | `com.ditto:ditto-kotlin:5.2.0` from Maven Central | minSdk 24, **compileSdk 36**, JDK 17, **Kotlin 2.3.x** (the module depends on kotlin-stdlib 2.3.21) |

Python and Go SDKs exist but are Public Preview. v5 meshes interoperate with v4.11+ peers. [§1]

## Connect modes (v5 replaced v4 identities)

| v4 identity | v5 `DittoConfig` connect | Offline forever? |
| - | - | - |
| `OnlinePlayground(appId, token)` | `server(url)` + an expiration handler that logs in with the **development** provider | No: each device must reach Ditto Server once |
| `OnlineWithAuthentication` | `server(url)` + your own auth provider | Same |
| `OfflinePlayground(appId)` | `smallPeersOnly()` + `setOfflineOnlyLicenseToken(token)` | Yes, needs a licence token |
| `SharedKey(appId, key)` | `smallPeersOnly(privateKey: key)` + licence token | Yes, needs a licence token |
| `Manual` | Removed | — |

Facts that change how you write the code [§3]:
- `smallPeersOnly` can't sync until activated with an offline licence token. Errors look like `activation/not-activated` or `activation/license-token-expired`. Licence tokens are generally issued by Ditto under a production agreement, appear on the Portal's Connect tab, and expire after 30 days by default.
- In `server` mode, *"applications must connect to Ditto Server first before going offline."* We measured the SDK scheduling a certificate refresh about **3.0 days** after login. So each device needs an online "gate" at least every 3 days.
- On a fresh store, the expiration handler fires immediately with 0 seconds remaining: that first call *is* the login. In JS, `sync.start()` throws in server mode if no handler is set.
- `ditto.auth` is null/absent in `smallPeersOnly` (guard it).
- Development mode: every device shares one certificate with full read/write access. Fine for demos with synthetic data, not for production. The token ends up inside your app binary, so don't publish those builds.
- `smallPeersOnly` with `privateKey: null` means **no transport encryption**. Generate a shared key with `ditto-authtool generate-shared-key`, or `openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -outform pem | openssl pkcs8 -topk8 -nocrypt -outform der | base64`.

Where the values come from: the Ditto Portal → your database → **Connect → SDK** (database ID, server URL) and **Access → Authentication** (development token).

## Credentials

- Put them in a gitignored file (`.env`, a local `.xcconfig`, `local.properties`) and commit an `.env.example` with empty values.
- **Never name them `DITTO_*`.** Ditto's core treats every `DITTO_`-prefixed environment variable as a system parameter and logs *"The Ditto environment variable … is set, but it is not a known system parameter"* [§15 #8]. Use `MYAPP_DITTO_DATABASE_ID`, `MYAPP_DITTO_SERVER_URL`, `MYAPP_DITTO_DEV_TOKEN`.

## Node / TypeScript skeleton

Runs as written with `@dittolive/ditto@5.2.0` (our Raspberry Pi brain and Mac peers use exactly these calls).

```ts
import path from 'node:path'
import { Authenticator, Ditto, DittoConfig, Logger, init } from '@dittolive/ditto'

type Note = { _id: string; body: string; author: string; createdAt: number } // `type`, not `interface` (see dql-and-data.md)

await init()                                     // loads the native addon on Node
Logger.minimumLogLevel = 'Warning'

const ditto = await Ditto.open(new DittoConfig({
  databaseID: process.env.NOTES_DITTO_DATABASE_ID!,
  connect: { mode: 'server', url: process.env.NOTES_DITTO_SERVER_URL! },
  // or: connect: { mode: 'smallPeersOnly', privateKey: sharedKey }  (+ ditto.setOfflineOnlyLicenseToken(token))
  // ABSOLUTE path: a relative one resolves under Ditto's own root, not the working directory (see below).
  // One directory per peer: two peers on one machine need two.
  persistenceDirectory: path.resolve('ditto-data', 'peer-a'),
}))

// Server mode: the handler performs the login, and must exist before sync.start().
await ditto.auth.setExpirationHandler(async (d) => {
  const r = await d.auth.login(process.env.NOTES_DITTO_DEV_TOKEN!, Authenticator.DEVELOPMENT_PROVIDER)
  if (r.error) console.error(`login failed (offline? Ditto retries): ${r.error.message}`)
})

ditto.deviceName = 'Mac notes'
await ditto.presence.setPeerMetadata({ n: 'Mac notes' })          // tiny, visible to every peer

// Keep notes on the mesh only (resets on every open, so run it every launch, before sync.start()).
await ditto.store.execute('ALTER SYSTEM SET USER_COLLECTION_SYNC_SCOPES = :scopes', { scopes: { notes: 'SmallPeersOnly' } })

const subscription = ditto.sync.registerSubscription('SELECT * FROM notes')   // what peers send me (no ORDER BY / LIMIT)
const observer = ditto.store.registerObserver(                                // what my store holds; handler BEFORE args
  'SELECT * FROM notes ORDER BY createdAt DESC LIMIT 50',
  (result) => {
    const notes = result.items.map((item) => item.value as Note)
    render(notes)
  },
)

ditto.sync.start()

export async function addNote(body: string) {
  const note: Note = { _id: crypto.randomUUID(), body, author: ditto.deviceName, createdAt: Date.now() }
  await ditto.store.execute('INSERT INTO notes DOCUMENTS (:note) ON ID CONFLICT DO NOTHING', { note })
}
```

Notes:
- **`persistenceDirectory`:** a relative path is resolved under `Ditto.DEFAULT_ROOT_DIRECTORY` (macOS `~/Library/Application Support/ditto`, Linux `~/.local/share/ditto`, Windows `~/AppData/Roaming/ditto`), not the current directory. Leaving it out uses `ditto-<databaseID>` in that root. `ditto.absolutePersistenceDirectory` shows the real path. Opening a directory that another running instance holds throws a `DittoError` with code `persistenceDirectoryLocked`, so one-shot CLI commands can't share a folder with a running peer [§16b].
- `new DittoConfig(id, connect, persistenceDirectory?)` also exists; the options object is clearer. `systemParameters` can go in the config (5.2+) so they apply before startup [§4].
- Node prints a cosmetic *"some trace filter directives would enable traces that are disabled statically"* warning at startup; ignore it [§16a].
- On macOS, keep Node peers on LAN and AWDL (Bluetooth off) unless the process's parent app has a Bluetooth usage description; otherwise macOS kills the process (see presence-and-transports.md).

## Swift skeleton

From our iOS app (SwiftUI, Swift 6 strict concurrency). `import Foundation` explicitly: v5 no longer re-exports it [§4].

```swift
import DittoSwift
import Foundation

@MainActor final class NotesStore: ObservableObject {
    @Published var notes: [Note] = []
    private var ditto: Ditto?
    private var subscriptions: [DittoSyncSubscription] = []
    private var observers: [DittoStoreObserver] = []

    func start(databaseID: String, serverURL: String, devToken: String) async {
        do {
            let d = try await Ditto.open(config: DittoConfig(databaseID: databaseID,
                                                             connect: .server(url: URL(string: serverURL)!)))
            // or: connect: .smallPeersOnly(privateKey: key), then `try d.setOfflineOnlyLicenseToken(licence)`
            ditto = d
            d.auth?.expirationHandler = { ditto, _ in          // first call on a fresh install = the login
                ditto.auth?.login(token: devToken, provider: .development) { _, error in
                    if let error { print("login failed (offline? will retry): \(error)") }
                }
            }
            observers.append(try d.store.registerObserver(query: "SELECT * FROM notes ORDER BY createdAt DESC LIMIT 200") { [weak self] result in
                let decoded = result.items.compactMap { try? JSONDecoder().decode(Note.self, from: $0.jsonData()) }
                Task { @MainActor in self?.notes = decoded }   // hop to the main actor with plain values
            })
            d.deviceName = "Sam's iPhone"
            try? d.presence.setPeerMetadata(["n": "Sam"])
            let args: [String: Any?] = ["scopes": ["notes": "SmallPeersOnly"]]
            _ = try await d.store.execute(query: "ALTER SYSTEM SET USER_COLLECTION_SYNC_SCOPES = :scopes", arguments: args)
            subscriptions.append(try d.sync.registerSubscription(query: "SELECT * FROM notes"))
            try d.sync.start()                                  // iOS shows the Bluetooth / Local Network prompts here
        } catch {
            print("Couldn't start Ditto: \(error)")
        }
    }

    func add(_ note: Note) async {
        guard let d = ditto else { return }
        let args: [String: Any?] = ["note": ["_id": note.id, "body": note.body, "createdAt": note.createdAt]]
        _ = try? await d.store.execute(query: "INSERT INTO notes DOCUMENTS (:note) ON ID CONFLICT DO NOTHING", arguments: args)
    }
}
```

- `Ditto.openSync(config:)` also exists. Keep one instance for the app's lifetime.
- `presence.observe` and `auth.observeStatus` take non-`@Sendable` closures; mark them `@Sendable` explicitly under Swift 6 [§16a].
- **Info.plist:** `NSBluetoothAlwaysUsageDescription`, `NSBluetoothPeripheralUsageDescription`, `NSLocalNetworkUsageDescription`, `NSBonjourServices = ["_http-alt._tcp."]`, and `UIBackgroundModes` `bluetooth-central` + `bluetooth-peripheral` [§4].

## Kotlin (Android) skeleton

From our Android app. The v5 package is `com.ditto.kotlin` (v4 was `live.ditto`). There's no `Context` parameter: AndroidX Startup handles it [§4].

```kotlin
import com.ditto.kotlin.*   // DittoConfig, DittoFactory, DittoAuthenticationProvider, …

class NotesRepository(private val scope: CoroutineScope) {
    private var ditto: Ditto? = null
    private val subscriptions = mutableListOf<DittoSyncSubscription>()
    val notes = MutableStateFlow<List<Note>>(emptyList())

    fun open(databaseId: String, serverUrl: String, devToken: String) {
        val d = DittoFactory.create(                                   // not suspend; keep ONE instance (Application)
            DittoConfig(
                databaseId = databaseId,
                connect = DittoConfig.Connect.Server(url = serverUrl),
                // or DittoConfig.Connect.SmallPeersOnly(privateKey = key), then d.setOfflineOnlyLicenseToken(licence)
            ),
        )
        ditto = d
        d.auth?.expirationHandler = { dd, _ ->                         // suspend lambda; auth is null in SmallPeersOnly
            runCatching { dd.auth?.login(token = devToken, provider = DittoAuthenticationProvider.development()) }
        }
        scope.launch {
            d.store.observe("SELECT * FROM notes ORDER BY createdAt DESC LIMIT 200") { result ->
                // Copy values out here: result items are closed after this lambda.
                result.items.mapNotNull { runCatching { json.decodeFromString<Note>(it.jsonString()) }.getOrNull() }
            }.catch { Log.e("Notes", "observer", it) }.collect { notes.value = it }
        }
    }

    // Call after the runtime-permission prompt (see Permissions).
    suspend fun startSync() {
        val d = ditto ?: return
        d.deviceName = "Priya's Pixel"
        d.presence.setPeerMetadata(mapOf("n" to "Priya"))
        d.store.execute("ALTER SYSTEM SET USER_COLLECTION_SYNC_SCOPES = :scopes", mapOf("scopes" to mapOf("notes" to "SmallPeersOnly")))
        subscriptions += d.sync.registerSubscription("SELECT * FROM notes")
        d.sync.start()
    }

    suspend fun add(body: String) {
        val note = mapOf(                                              // DQL arguments: plain maps, lists and scalars
            "_id" to UUID.randomUUID().toString(),
            "body" to body,
            "createdAt" to System.currentTimeMillis(),
        )
        ditto?.store?.execute("INSERT INTO notes DOCUMENTS (:note) ON ID CONFLICT DO NOTHING", mapOf("note" to note))
    }
}
```

- Cancel with `subscription.close()` / `observer.close()` (Kotlin uses `close`, Swift and JS use `cancel`) [§6].
- `store.observe(query) { … }` returns a `Flow`; `registerObserver(query, args) { result -> }` with a suspend handler also exists [§6].
- R8: `-keep class com.ditto.** { *; }` and `-keep, includedescriptorclasses class org.rustls.platformverifier.** { *; }` [§4].

## Permissions

- **Android:** the SDK's manifest merges in the Bluetooth, Wi-Fi Aware and LAN permissions. At runtime, `DittoSyncPermissions(activity).missingPermissions()`, ask with `ActivityResultContracts.RequestMultiplePermissions()`, then call `ditto.refreshPermissions()` once granted. Optional background sync: declare `com.ditto.kotlin.transports.DefaultDittoForegroundService` (`foregroundServiceType="connectedDevice"`), which starts and stops with `sync.start()`/`stop()`; its start can throw `SecurityException`, so start sync after the permission prompt [§4, §16a].
- **iOS:** the Info.plist keys above. iOS restricts Bluetooth for background apps, so relays should stay in the foreground [§4].
- **Linux:** BlueZ setup in presence-and-transports.md.

## Keeping a peer offline while its computer is online

To test "airplane mode" on a laptop or the Pi without disconnecting it, remove the server URLs after opening (needs a cached certificate from one earlier online run in server mode) [§16a]:

```ts
ditto.updateTransportConfig((c) => { c.connect.websocketURLs.splice(0) })
```

## Shutting down

Cancel observers and subscriptions, then `ditto.sync.stop()` and (JS) `await ditto.close()`. JS presence observers stop with `.stop()`.
