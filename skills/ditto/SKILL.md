---
name: ditto
description: Write correct Ditto v5 code (SDK 5.x) for offline-first apps that sync peer to peer over Bluetooth LE, Wi-Fi and LAN, in Swift/iOS, Kotlin/Android and JavaScript/Node (including Linux and Raspberry Pi). Use this skill whenever a task touches Ditto, DittoSwift, ditto-kotlin, @dittolive/ditto, DQL, sync subscriptions, store observers, mesh or multi-hop sync, Ditto presence, transports or attachments, or when porting Ditto v4 code to v5, even if the user only says "sync between phones without internet" or "make these devices share data offline". It gives the v5 mental model, a build order, per-platform code that ran on real devices, and the mistakes that cost real debugging time.
---

# Ditto v5

Everything here was verified against **Ditto SDK 5.2.0** (Swift, Kotlin, JS/Node) in November 2026, while building Galley Brain: an offline AI assistant whose iPhones, Android phones and a Raspberry Pi sync over a Ditto mesh. Each fact comes from Ditto's docs, the SDKs' shipped type declarations, or something we ran on devices. `[§N]` points to the matching section of the project's `docs/ditto-notes.md`.

## Before you write Ditto code

1. **Check the SDK version** the project uses (`package.json`, `build.gradle(.kts)` / version catalog, `Package.resolved`). This skill is for 5.x. v4 code is common in tutorials and in model training data, and it does not compile against v5. Signs of v4: `DittoIdentity`, `OnlinePlayground`, `import live.ditto.*`, `ditto.store.collection("x").find(...)`, `observeLocal`, and the `->` arrow in DQL. Don't mix the two.
2. **Don't invent APIs.** If something isn't covered here, look in this order: the SDK's shipped declarations (Node: `node_modules/@dittolive/ditto/types/ditto.d.ts`; Swift: the `.swiftinterface` inside the DittoSwift xcframework; Kotlin: the `ditto-kotlin-<version>-sources.jar` on Maven Central), then Ditto's docs (`https://docs.ditto.live/llms.txt`, any page + `.md`, or the docs MCP server at `https://docs.ditto.live/mcp`). Where docs and shipped types disagree, the types win; `references/dql-and-data.md` lists the conflicts we found. If you still can't confirm an API, say so instead of guessing.
3. **Plan to test sync on real devices.** Android emulators have no Bluetooth, LAN or Wi-Fi Aware, and the iOS simulator has no Bluetooth [§13]. Two Node processes on one computer *can* sync over LAN, which is the quickest way to check sync logic [§16a].

## Five ideas that make v5 code correct

1. **One `Ditto` instance per app**, opened from `DittoConfig(databaseID, connect)`. The connect mode decides authentication: `server` (sign in through Ditto Server, including development mode) or `smallPeersOnly` (needs an offline licence token) [§3, §4].
2. **All data access is DQL** through `store.execute(query, args)`. The v4 query builder is gone [§5].
3. **Subscriptions and observers do different jobs.** A subscription says what *other peers* should send you. An observer tells you when *your local store* changes. A live UI of shared data needs both [§6].
4. **A device relays only the documents it stores**, which means the ones its own subscriptions match. For multi-hop sync, every device that should pass data on must subscribe to it [§6].
5. **Documents are schema-free and objects are MAPs** that merge field by field. Two devices writing different keys of one map don't overwrite each other, while arrays and scalars are replaced whole. Model anything edited concurrently as a map keyed by id [§5].

## Build order for a new app

Follow this order. Several steps only work before `sync.start()`, and getting it wrong fails quietly.

1. **Pick the connect mode.**

   | Mode | Use it when | Needs | Works with no internet |
   | - | - | - | - |
   | `server` + development provider | Prototypes, demos, anything you can set up yourself today | Database ID, server URL and development token from the Ditto Portal | After **one online sign-in per device**; the SDK schedules a certificate refresh about 3 days later, so bring each device online at least that often [§3] |
   | `smallPeersOnly` + shared key | Fully air-gapped production | An **offline licence token** (issued by Ditto, usually under a production agreement; 30 days by default) plus a shared key | Yes |

   Default to development mode unless the user has an offline licence token. Never pass `privateKey: null` to `smallPeersOnly`: that turns off transport encryption [§3].

   **One database ID is one mesh.** Every app and test using the same database ID links up, shows up in presence, and shares collections *by name*. Give each app (and each experiment) its own database, or at least collection names nobody else uses. Never point a test at a database that real devices use [§16b].
2. **Keep credentials out of git**: a gitignored `.env` or config file, plus a committed `.env.example`. **Don't name your variables `DITTO_*`.** Ditto's core reads every `DITTO_`-prefixed environment variable as one of its own system parameters and logs a warning for each one it doesn't know. Use your app's prefix, such as `NOTES_DITTO_DATABASE_ID` [§15 #8].
3. **Open Ditto and set the auth handler before starting sync.** In server mode the expiration handler does the login; it fires immediately on a fresh install, and `sync.start()` throws in JS if no handler is set [§3].
4. **Keep data off the cloud if it should stay on devices.** Run `ALTER SYSTEM SET USER_COLLECTION_SYNC_SCOPES = :scopes` with `{collection: 'SmallPeersOnly'}`. Do it **before `sync.start()`, on every launch**, because the setting resets each time Ditto opens. It controls what a device *sends*; a device that is online can still download what other peers uploaded [§6, §16a].
5. **Register subscriptions once at startup**: `SELECT * FROM notes`, or with a `WHERE`. Subscriptions reject `ORDER BY` and `LIMIT` with *"Unsupported feature: Limit or Order by"*, so sort and limit in observers instead [§6, §16b].
6. **Use observers for UI.** `ORDER BY`/`LIMIT` work there. Extract plain values inside the handler; in Kotlin the result items are closed after the callback [§5, §6].
7. **Write with `execute`.** Use client-generated ids (UUIDs) and `INSERT … ON ID CONFLICT DO NOTHING` so retries are harmless; a plain `INSERT` of an existing id throws [§16b]. Update fields with `UPDATE … SET a.b = :v WHERE _id = :id`.
8. **Set `deviceName` and small peer metadata, handle platform permissions, then `sync.start()`.** On Android, request `DittoSyncPermissions(activity).missingPermissions()` and call `ditto.refreshPermissions()` once granted. On iOS, add the Bluetooth and Local Network Info.plist keys [§4].
9. **Test with two real peers**, then with phones in airplane mode (Bluetooth and Wi-Fi on), to prove the mesh and not the cloud carried the data.

Complete per-platform skeletons that do all of the above are in `references/setup-and-auth.md`.

## Common mistakes (most of them hit while building Galley Brain)

| Symptom | Cause | Fix |
| - | - | - |
| Code from a tutorial doesn't compile (`DittoIdentity`, `collection().find`) | v4 API | Use `DittoConfig` + `connect`, and DQL through `execute` [§3, §5] |
| A test app receives documents nobody wrote in it, or leaks test data onto other devices | It shares a database ID and a collection name with another app | Separate database per app or test; unique collection names [§16b] |
| Node: data folder isn't where you expect; second process fails with `persistenceDirectoryLocked` | A relative `persistenceDirectory` resolves under Ditto's root (e.g. `~/Library/Application Support/ditto`); one instance per folder | Pass an absolute path, one folder per peer [§16b] |
| Bluetooth errors (L2CAP aborts) on a Linux machine running two Ditto processes | Both processes use the one Bluetooth adapter | One Bluetooth-using Ditto process per machine; turn BLE off in any extra one [§16b] |
| Ditto logs *"environment variable … is not a known system parameter"* | App config named `DITTO_*` | Rename with your own prefix [§15 #8] |
| Data reaches direct neighbours but never crosses 2 hops | The middle device doesn't subscribe to that collection | Every relay subscribes [§6] |
| `registerSubscription` throws *"Unsupported feature: Limit or Order by"* | `ORDER BY`/`LIMIT` in a subscription | Subscribe broadly; sort and limit in the observer [§16b] |
| DQL parser error *"Unexpected token -"* in `SET claims.pi-1 = …` | Unquoted path segment with `-` or a leading digit | Quote it: ``SET claims.`pi-1` = …`` [§16b] |
| Retried insert throws *"Insert failed … Document CRDT error"* | Default `ON ID CONFLICT FAIL` | `ON ID CONFLICT DO NOTHING` (or `DO UPDATE` / `DO MERGE`) [§5, §16b] |
| App data still uploads to the cloud after one fix | Sync scopes reset on every open | Re-apply `ALTER SYSTEM SET USER_COLLECTION_SYNC_SCOPES` each launch, before `sync.start()` [§6] |
| A device syncs on day 1 but not after a few days offline | Development-mode certificate needs a refresh (~3 days) | Bring it online once; plan an online "gate" before offline use [§3] |
| JS observer gets the args object as its callback | `registerObserver(query, handler, args)`: **handler comes before args** in JS | Follow the JS order [§6] |
| TypeScript: document type "not assignable to DQLQueryArguments" | `interface` types | Use `type` aliases for document shapes [§16a] |
| Kotlin crash or garbage values when reading results later | Kept `QueryResultItem`s outside the callback | Copy values out inside the lambda [§5] |
| Reading your own write right after `execute` shows old observer state | Observers may fire after `execute` returns | Use the `execute` result, or wait for the observer [§6] |
| Node process killed on macOS when Bluetooth is enabled | macOS kills a Node process that uses Bluetooth if its parent app (Terminal, an IDE, a CLI) lacks a Bluetooth usage description | On a Mac use LAN/AWDL for Node peers, or run on Linux [§16a] |
| Android app fails its first login while the phone is locked | Doze blocks network; Ditto retries every 60 s | Unlock the phone; start sync after the permission prompt [§16a] |
| New synced items don't appear in a list until you scroll | Not Ditto: list UIs (Compose `LazyColumn` with keys) keep the scroll position when items are inserted above | Scroll to the top when new items arrive and the user is already there [§16a] |
| Presence says a remote peer is "connected to Ditto Server" when it's offline | Remote peers' `isConnectedToDittoServer` can be stale | Trust it only for the local peer [§16a] |

## Patterns that worked on a real mesh

- **Live text over the mesh (for example, an LLM answer streaming to phones 2 hops away):** insert the document once, then append pieces to a MAP with sortable keys, `UPDATE answers SET chunks.c0007 = :piece, chunkCount = 8 WHERE _id = :id`, every ~250 ms or ~16 tokens rather than per token. Readers concatenate the keys in order. When finished, write the full `text` and `status = 'done'`. MAP keys merge safely, and the batching respects Bluetooth's ~20 KB/s [§5, §16b].
- **Exactly one worker per job:** each worker writes `claims.<workerId> = <timestamp>` and the earliest claim wins. Check it is still the winner before each write. Worker ids become field names, so either keep them to letters, digits and `_` without a leading digit, or quote them in backticks [§16b].
- **Mesh view:** the presence graph lists every peer the local device knows, directly or through others, with each connection's transport. Breadth-first search over the connections gives hop counts [§7].
- **Table-top "out of range" demos:** a `connectionRequestHandler` that denies a peer (matched by its metadata), then briefly turning transports off and on so existing links are re-made. It blocks only the direct link; data still relays through other peers [§7, §16a].
- **Losing a relay mid-sync is fine** if another path already exists: in our rehearsal, the dead relay left the presence graph after 7–10 s, and the far device still got the whole answer. Ditto doesn't open a new Bluetooth link as a fallback when a Wi-Fi link drops, so make sure the backup links exist first [§8, §16b].

## Reference files

Read the one that matches the task; each is self-contained.

- `references/setup-and-auth.md`: installing each SDK, connect modes and tokens, **complete skeletons for Node/TypeScript, Swift and Kotlin** (open → auth → scopes → subscribe → observe → write → start), permissions, running a peer offline.
- `references/dql-and-data.md`: `INSERT`/`UPDATE`/`DELETE`/`SELECT`, conflict handling, field paths and quoting, MAPs vs arrays, size limits, reading results on each platform, doc-vs-SDK discrepancies.
- `references/sync-and-observers.md`: subscriptions, observers, multi-hop, sync scopes, cancelling, and the streaming and claim patterns in detail.
- `references/presence-and-transports.md`: presence graph fields per platform, peer metadata, connection request handler, transport config, which transports work where, Linux/Raspberry Pi Bluetooth setup, timings we measured.
- `references/attachments.md`: photos and files: creating, storing tokens, fetching, sizes over Bluetooth.
