# Galley Brain: plan (Phase 0)

> An offline AI assistant for airline cabin crew. A Raspberry Pi "brain" answers crew questions from a synthetic crew manual. Questions, streamed answers, incident notes and photos sync over a Ditto peer-to-peer mesh (Bluetooth LE, AWDL, Wi-Fi Aware, LAN), with no internet.

All Ditto facts and API calls here come from [`ditto-notes.md`](ditto-notes.md) (§ numbers below point into it).

---

## 1. Decisions

| Area | Decision | Why |
| - | - | - |
| Ditto SDK version | **5.2.0** on all three platforms | Current stable on npm, Maven and SwiftPM (§1). 5.3.0 is at rc.2; we upgrade only after it ships and we've re-verified. |
| Pi SDK | **Node.js (TypeScript)**, `@dittolive/ditto@5.2.0`, Node **26 LTS** | GA, the Pi is listed as a supported device, a linux-arm64 native addon ships in the package. One process handles mesh, RAG and the dashboard server (§2). Python/Go SDKs are still preview. |
| Android | Kotlin 2.3.x + Jetpack Compose, `com.ditto:ditto-kotlin:5.2.0`, compileSdk 36, minSdk 26 | SDK requirements (§1). minSdk 26 keeps modern APIs; Ditto itself supports 24. |
| iOS | SwiftUI, `DittoSwift` 5.2.0 via SwiftPM, **Xcode 26.2+**, deployment target iOS 17 | Swift SDK 5.1+ needs Swift 6.2 (§1). iOS 17 gives us `@Observable`. |
| Identity | **Config flag** with two modes. **A "gate sync"**: `server` + development token; each device authenticates online once, then flies offline. **B "air-gapped"**: `smallPeersOnly` + shared key + offline license token. | `smallPeersOnly` won't sync without a license token (§3). Mode A works today. Mode B is the honest "airplane" story if Ditto issues us a token. |
| Data never leaves the mesh | In Mode A, set `USER_COLLECTION_SYNC_SCOPES` to `SmallPeersOnly` for every app collection, re-applied at each launch | So the demo proves the mesh, not the cloud, carried the data (§6). |
| LLM | llama.cpp `llama-server` (pinned tag, built from source on the Pi) + **Qwen2.5-1.5B-Instruct Q4_K_M** (Apache-2.0). Fallback for a Pi 4: Qwen2.5-0.5B-Instruct Q4_K_M. A/B candidate: Qwen3-1.7B. | Your suggested baseline. All Apache-2.0. Prompt processing on the Pi drives time-to-first-token, so we keep the context small. |
| Embeddings | **bge-small-en-v1.5 Q8_0 GGUF** (MIT) from `ggml-org/bge-small-en-v1.5-Q8_0-GGUF`, served by a second `llama-server --embedding` | Small and good at English retrieval. Same runtime as the LLM, so no ONNX dependency. |
| Vector index | **In-memory brute-force cosine** over manual chunks (a few hundred), persisted to a JSON + Float32 cache keyed by content hash. Plus a simple keyword boost for exact terms ("AED", "EpiPen"). | Ditto has no vector search (§11). At this corpus size brute force takes well under a millisecond, and sqlite-vec or hnswlib would add native build risk on the Pi for no gain. |
| Answer streaming | **Document sync**, appending chunks to a MAP | Data Streams are preview and Swift/Kotlin only (§10). Answers must persist and reach devices several hops away. |
| Dashboard | Served by the brain process: static page + WebSocket that pushes the Pi's presence graph (§7) and question/answer events | The presence graph already includes indirect peers and per-link transport types. |
| Language/runtime pins | Kept in `docs/versions.md` (created in Phase 1) and enforced by lockfiles: `package-lock.json`, Gradle version catalog, `Package.resolved` | Ground rule: pin everything. |
| Repo license | **MIT** (my default, easy to change) | Most permissive for a sample. The Ditto SDK stays under its own binary license (§14). |

---

## 2. Architecture

```mermaid
flowchart LR
  subgraph Mesh["Ditto mesh (BLE / AWDL / Wi-Fi Aware / LAN), no internet"]
    A["Android crew phone<br/>Kotlin + Compose"]
    B["Android crew phone"]
    I["iPhone / iPad<br/>SwiftUI"]
    P["Raspberry Pi: Galley Brain<br/>Node + Ditto 5.2"]
    A <-- BLE / Wi-Fi Aware --> B
    B <-- BLE --> P
    I <-- BLE --> P
    A <-- BLE --> I
  end
  subgraph PiBox["On the Pi (localhost only)"]
    L["llama-server :8080<br/>Qwen2.5-1.5B Q4_K_M"]
    E["llama-server :8081 --embedding<br/>bge-small-en-v1.5"]
    V["RAG: chunker + cosine index<br/>manuals/*.md"]
    D["Dashboard HTTP + WebSocket :8787"]
  end
  P --- L & E & V & D
  D -. "Ethernet cable or HDMI" .-> M["Mac browser / monitor<br/>(dashboard)"]
```

**Request flow**
1. A crew member asks on device A. The app inserts a `questions` doc (`status = pending`). The `_id` is a UUID generated on the client.
2. Ditto relays it hop by hop. Every relay works because every crew device subscribes to `questions` and `answers` (§6 multi-hop rule).
3. The brain's observer sees a pending question it can claim. It writes a claim, retrieves the top 3 manual chunks, and streams from `llama-server`.
4. The brain appends answer chunks every 250 ms, or every 16 tokens, whichever comes first.
5. Every device's `answers` observer re-renders as chunks arrive, on device A and every other device on the way.
6. When done, the brain writes `text`, `sources`, `tokensPerSec`, `status = done`, and sets the question to `answered`.

---

## 3. Data model (DQL, schema-free v5 defaults)

All timestamps are **epoch milliseconds from the writer's own clock** and are display-only. **We never subtract timestamps written by different devices**, because Android clocks can drift by seconds and an offline Pi has no RTC or NTP. Latency is measured on a single device's monotonic clock (§6 below). Ditto's own guidance: [Timestamps](https://docs.ditto.live/best-practices/timestamps).

### `questions`
```json
{
  "_id": "uuid-v4 (client)",
  "text": "Where is the AED on the A321?",
  "askedBy": { "name": "Priya", "deviceName": "Crew 3A", "platform": "android" },
  "zone": "aft-galley", "seat": "32C",
  "createdAt": 1764460800000,
  "status": "pending | answering | answered | failed",
  "claims": { "<brainId>": 1764460801000 }
}
```
- Insert with `INSERT INTO questions DOCUMENTS (:q) ON ID CONFLICT DO NOTHING`, so app retries are idempotent (§5).
- `claims` is a **MAP**, so claims from brains that were partitioned from each other all survive the merge (§5 schema-free MAPs).

### `answers`
```json
{
  "_id": "<questionId>:<brainId>",
  "questionId": "…", "brainId": "pi-galley-1",
  "status": "streaming | done | failed | superseded",
  "chunks": { "0000": "The AED is stowed", "0001": " in the forward…" },
  "chunkCount": 2,
  "text": "(full text, written once at the end)",
  "sources": { "medical-aed-02": { "title": "AED: location & use", "file": "medical.md", "score": 0.82 } },
  "model": "qwen2.5-1.5b-instruct-q4_k_m", "tokensPerSec": 9.4, "ttftMs": 2100,
  "startedAt": 1764460801200, "finishedAt": 1764460809900
}
```
- **Why a `chunks` MAP instead of rewriting one `text` string?** With v5 field-level merging, each flush (`UPDATE answers SET chunks.c0007 = :piece, chunkCount = 8 WHERE _id = :id`) should only sync the new key, about 100 bytes, instead of the whole growing string. BLE gives roughly 20 KB/s (§5). Estimated cost: 4 flushes/s × (~100 B text + CRDT overhead) ≈ **0.5–1 KB/s per active answer per hop**. **This is an estimate; Phase 2 measures it** (bytes from `system:` metrics where available, and the arrival cadence logged on clients).
- Chunk keys are zero-padded so ordering is lexicographic. Clients concatenate in key order. If keys are missing while streaming, render what's there; `text` is authoritative once `status = done`.

### `notes` (incident / handover log)
```json
{ "_id": "uuid", "author": {…}, "zone": "fwd-galley", "kind": "incident | handover | info",
  "body": "Pax 14C nut allergy, EpiPen located…", "createdAt": 1764460800000,
  "photo": "<ATTACHMENT token>" }
```
- `INSERT INTO COLLECTION notes (photo ATTACHMENT) DOCUMENTS (:note)`. Photos are resized to ≤ 150 KB on the device first. Receivers fetch on demand (§9).

### `devices`
None. We use **presence** instead (§7). Each app sets tiny peer metadata: `{ "r": "crew" | "brain", "n": "Priya", "z": "aft" }`. The "brain in range" banner and hop counts come from a BFS over the presence graph's connections.

### Subscriptions per role
| Role | Subscriptions | Observers |
| - | - | - |
| Crew device | `SELECT * FROM questions`, `SELECT * FROM answers`, `SELECT * FROM notes` (all needed so the device can relay; §6) | Same collections with `ORDER BY createdAt DESC LIMIT 50` (sorting is allowed in observers only) |
| Brain | Same three subscriptions | `SELECT * FROM questions WHERE status = 'pending' OR status = 'answering'` |

Unbounded subscriptions are fine for a demo (one flight's worth of data). A production version would scope them by `flightId` and evict old flights; that will be listed under README limitations.

---

## 4. Robustness

| Case | Behaviour |
| - | - |
| **Brain not reachable** | The client checks presence for any peer with `r = "brain"`. If there's none, it shows **"Queued · will answer when the brain is in range"**. The question stays `pending`; nothing is lost. When a path appears, the brain picks it up. *This is one of the demo beats.* |
| **Only one brain answers** | A brain claims by writing `claims.<brainId> = now`. **Winner = smallest `(claimedAt, brainId)`** across all claims it can see. Before every flush, a brain checks it's still the winner; if not, it stops and marks its answer `superseded`. Clients show the winner's answer, or failing that any `done` answer. This is deterministic even when two brains claimed while partitioned. |
| **Brain crash or restart** | On startup the brain looks for questions it claimed that aren't `answered`. It restarts them with a fresh answer doc and resets `chunks`. Stale-claim takeover by another brain (lease idle for more than 30 s on the *observer's* monotonic clock) is designed now and tested in Phase 2 if we run a second brain (the M4 Pro Mac can run one; Node supports macOS arm64). |
| **Duplicate questions** | Client UUID + `ON ID CONFLICT DO NOTHING` covers retries. The brain also deduplicates the same normalized text from the same device within 2 minutes (marked `duplicateOf`). |
| **App restart / rejoin** | State lives in Ditto's local store. Subscriptions and observers are registered once at app start (§6: not inside auth callbacks). CRDT merge on rejoin is automatic. Test steps go in Phase 1's TESTING section. |
| **Dev-mode certificate expiry (Mode A)** | Log `refreshing token in …` on first login. Before filming, re-open every app online ("gate sync"). If expiry is short, document it. |

---

## 5. The demo's hard part: multi-hop on a table

On a table every device is within BLE range of every other device, so "2 hops from the Pi" **won't happen naturally**. Two honest options; we'll film both if we can:

1. **"Table mode": enforced topology, clearly labelled.** Each device's peer metadata carries a position in a scripted cabin layout. `presence.connectionRequestHandler` (fires on inbound *and* outbound connections, §7) **denies links that would be "out of range"** in that layout, e.g. phone A may only link to B and C, and only B and C may link to the Pi. The dashboard shows a "Simulated range: ON" badge. The kill-node beat then happens for real: power off B, and the answer keeps flowing through C. To be verified: deny blocks the direct link but doesn't stop routing through others (open question §16.3 in the notes).
2. **"Aisle mode": real range.** Put the Pi at one end of a hallway or house and phones spaced out, with Wi-Fi off on the Pi side so only BLE remains. Less predictable, but fully real. DEMO.md will have both scripts.

Healing time depends on Ditto detecting the dead peer (under 15 s in v5, §8) and BLE connection setup (seconds). Ditto doesn't open a new BLE link as a fallback when Wi-Fi drops (§8), so the script must make sure the backup path (A↔C) is **already connected** before B is killed. The dashboard shows it.

### Expected transports in airplane mode, router off (§2)
iOS↔iOS: AWDL + BLE · Android↔Android: Wi-Fi Aware + BLE · iOS↔Android: BLE · **Pi↔anyone: BLE only**. Optional "cabin Wi-Fi" mode: the Pi runs a hotspot with no uplink, like real aircraft cabin Wi-Fi, so devices that join it also get LAN.

---

## 6. Measurement (our own demo only, no benchmarks)

- **End-to-end latency** is measured on the asking device's monotonic clock: tap "Ask" → first chunk rendered → `done` rendered. Hop count and transports at that moment come from presence.
- **Brain-side** (Pi monotonic clock): retrieval ms, TTFT, tokens/s, flush count.
- Flush cadence: start at **250 ms / 16 tokens**. Phase 2 tries 150 / 250 / 500 ms on a 2-hop BLE path and keeps the smoothest setting that doesn't build a backlog. The result and the reasons go in `docs/streaming.md`.
- Per the ground rules, we publish only our own numbers for our own demo, with no comparisons against Couchbase or any other database (§14 in the notes).

---

## 7. Repo layout (target)

```
./                      (this folder is the repo root, "galley-brain")
  android/              Kotlin + Compose app                 (Phase 1)
  ios/                  SwiftUI app                          (Phase 1)
  brain/                Node/TS brain + setup.sh             (Phase 2)
  dashboard/            static mesh visualizer               (Phase 3)
  manuals/              synthetic crew manuals (markdown)    (Phase 2)
  skills/ditto/         agent skill                          (Phase 4)
  docs/                 ditto-notes.md, plan.md, versions.md, streaming.md
  DEMO.md  README.md  LICENSE  .env.example
```
**Secrets**: brain → `.env` (gitignored). Android → `android/local.properties` (gitignored) → `BuildConfig`. iOS → `ios/Config/Secrets.xcconfig` (gitignored), with a committed `Secrets.example.xcconfig`.

---

## 8. Phases and acceptance

| Phase | Deliverable | I verify | You verify on devices |
| - | - | - | - |
| **0** (this) | `ditto-notes.md`, `plan.md`, repo scaffold | Sources cross-checked against the shipped 5.2.0 types | Answer the open questions (§10) |
| **1 Mesh skeleton** | Android + iOS apps: notes list/compose, questions list, **Mesh debug screen** (peers, hop count, transport per link), config for Mode A/B | Both apps build from the CLI. Unit tests (Ditto behind an interface, §13). iOS simulator ↔ a Node peer on the Mac over LAN (the simulator can do LAN/AWDL, not BLE) | 3 devices in airplane mode (BT/Wi-Fi on) see each other's notes within seconds; transports shown correctly |
| **2 Brain** | `brain/` (Node), `setup.sh` (fresh Raspberry Pi OS 64-bit: BlueZ checks, Node 26, llama.cpp build, models with checksums, systemd units), `manuals/` (synthetic), claim and streaming | RAG quality on a question set, brain-on-Mac ↔ iOS simulator end to end, streaming cadence logs | Question from a phone 2 hops from the Pi gets a streamed, cited answer; latency logged |
| **3 Polish** | Crew UI (big text, dark "night flight" mode, zone/seat tags, quick-question chips), dashboard with live graph, "simulated range" table mode, `DEMO.md` with the 2-minute shot list | Dashboard against recorded presence JSON; UI screenshots in simulator/emulator | Full rehearsal: 6+ devices, kill a middle node, heal |
| **4 Skill** | `skills/ditto/SKILL.md` + references, sourced only from `ditto-notes.md` | Fresh Claude Code run using only the skill builds a 2-device P2P notes app; transcript recorded | Optional: run that app on 2 devices |
| **5 Realm → Ditto kit** | Separate folder or repo, later | | |

After each phase: commit, update README, stop and send you a test checklist.

---

## 9. Risks

| Risk | Impact | Mitigation |
| - | - | - |
| No offline license token | Can't claim "never touched the internet" | Mode A ("gate sync") with sync scopes set to `SmallPeersOnly`, described honestly in the README. Ask Ditto for a demo token. |
| Dev-mode certificate expiry | Demo devices drop out mid-shoot | Measured: the SDK schedules a refresh ~3.0 days after login (notes §3). Re-auth every device at the "gate" right before filming |
| Pi BLE ↔ iOS quirks (BlueZ) | Pi invisible to iPhones | Apply Ditto's BlueZ steps (`-P battery`, `ControllerMode = le`, `setcap`) in `setup.sh`. Fallbacks: USB BT 5 dongle, or "cabin Wi-Fi" hotspot mode |
| Everyone in range on a table | No real multi-hop | Table mode (labelled, connection handler) + aisle mode (real range) |
| LLM time-to-first-token on the Pi | Demo feels slow | Top 3 chunks of ~200 tokens each, short system prompt, `cache_prompt`, 0.5B fallback. A "Brain is thinking…" state is part of the UX |
| BLE throughput (~20 KB/s) | Choppy streaming, slow photos | Append-only chunk MAP, measured cadence, photos ≤ 150 KB |
| Clock skew (no RTC/NTP offline) | Bogus latency or ordering | Never subtract cross-device timestamps; claim order breaks ties deterministically |
| iOS backgrounding limits BLE | Relay phone stops relaying | Keep demo apps in the foreground with screen-awake on. Android foreground service |
| Wi-Fi Aware not on every Android | Fewer fast links | Fine: BLE still works. Debug screen shows what's available |
| Toolchain too old here | Can't build 5.2 apps | **Xcode 16.4 → 26.2+** (also needed to deploy to iOS 26 devices). **Android Studio 2024.2 → current**, plus the API 36 platform |
| Ditto SDK is proprietary | "Open source" claim | The repo code is MIT; the README states clearly that the Ditto SDK is under the Ditto Binary License and needs a Ditto account |

---

## 10. Open questions for you (blocking Phase 1)

**Hardware confirmed so far (2026-11-29):** Raspberry Pi 5 **8 GB** (CanaKit, 128 GB SD) on Raspberry Pi OS Lite 64-bit (Debian 13 trixie), BlueZ 5.82, glibc 2.41, reachable as `galley-brain.local` (see [pi-setup.md](pi-setup.md)) · Pixel 9a (latest Android) · iPhone 15 Pro (latest iOS 26.x, so Xcode 26.x is needed to deploy) · MacBook Air M1 · M4 Pro Mac. That's 5 possible mesh nodes; 1–3 cheap extra Android phones are needed for the 6+ device demo.

1. ~~**Hardware**~~: answered (Pi 5 8 GB, Raspberry Pi OS Lite 64-bit).
2. **Ditto Portal**: please create a database (free account) and put the **Database ID, URL and development token** in a local `.env` (I'll give you the exact file). Without them nothing can sync, even in tests. OK to start Phase 1 in Mode A?
3. **Offline license token**: can you request one (Portal → Connect tab; it needs the "Access offline-only licenses" permission, or ask Ditto support or your DevRel contact)? That unlocks the real air-gapped story.
4. **Toolchain upgrades**: OK for you to upgrade Xcode to 26.2+ and Android Studio to current, and install the Android API 36 platform? (I won't do these myself.)
5. **Apple signing**: free or paid developer account? Team ID? A free account works, but builds expire after 7 days.
6. **Fictional airline name**: "Aurora" is a real airline (Russian regional carrier, IATA HZ), so I'd avoid "Aurora Air". Proposal: **"Aerolume"** (I found no airline by that name). Your pick?
7. **Dashboard display**: HDMI monitor on the Pi, or your Mac's browser over a direct Ethernet cable to the Pi (no router)?
8. **Repo**: MIT OK? Public GitHub repo name `galley-brain`? (I won't push anywhere until you say so.)
