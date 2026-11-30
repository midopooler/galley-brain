# Galley Brain

**An offline AI assistant for airline cabin crew, running over a [Ditto](https://ditto.com) peer-to-peer mesh.**

At 35,000 ft there's no reliable internet. A small onboard box (a Raspberry Pi) runs a local LLM over a crew manual. Crew phones and tablets form a Ditto mesh over Bluetooth LE, peer-to-peer Wi-Fi and LAN. Anyone can ask a question; the Pi answers; the answer streams in token by token on every device, including devices several hops away from the Pi.

> **Status: Phase 2 (the brain) done and verified on real devices:** a question asked on an iPhone 2 hops from the Raspberry Pi gets a streamed, cited answer (first words in about 2–6 s). Phase 1 (mesh skeleton) is also done. Android and iOS apps sync crew notes and questions offline and show a live mesh debug view. A Node "mesh probe" lets a laptop join the mesh. The brain (LLM + RAG) is Phase 2. See [`docs/plan.md`](docs/plan.md) and the verified Ditto v5.2 notes in [`docs/ditto-notes.md`](docs/ditto-notes.md).

The airline, manuals and procedures in this project are **fictional and synthetic**. They're not real airline procedures and must not be used for real operations.

<p>
  <img src="docs/images/android-notes.png" width="260" alt="Notes from an Android device and a Node peer, synced over the mesh">
  <img src="docs/images/android-mesh.png" width="260" alt="Mesh debug screen: this device, transports, peers and links">
</p>

*Android app (emulator) syncing with a Node peer on a Mac. Device screenshots with Bluetooth links come after the Phase 1 field test.*

## What it will show

- 6+ devices in airplane mode (Bluetooth/Wi-Fi on), router off.
- A question typed on a phone that is **out of direct range of the Pi** gets a cited answer that **streams in live**, relayed through other crew devices.
- Kill a device in the middle and watch the mesh **heal** on a live dashboard.
- If the brain is out of reach, the question waits as **"Queued: will answer when the brain is in range"** and gets answered as soon as a path exists.

## Architecture

```mermaid
flowchart LR
  A["Android crew phones<br/>Kotlin + Compose"] <-- "BLE / Wi-Fi Aware" --> B["iPhone / iPad<br/>SwiftUI"]
  A <-- BLE --> P["Raspberry Pi brain<br/>Node + Ditto 5.2<br/>llama.cpp + RAG"]
  B <-- BLE --> P
  P --> D["Mesh dashboard<br/>(live presence graph)"]
```

| Part | Stack | State |
| - | - | - |
| [`android/`](android) | Kotlin 2.3, Jetpack Compose, Ditto Kotlin SDK 5.2.0 | ✅ Phase 1 |
| [`ios/`](ios) | SwiftUI (Swift 6), Ditto Swift SDK 5.2.0 via SwiftPM | ✅ Phase 1 (needs Xcode 26.2+ to deploy) |
| [`brain/`](brain) | Node 26 + TypeScript, Ditto JS SDK 5.2.0, llama.cpp (Qwen2.5-1.5B-Instruct Q4_0 + bge-small), RAG over the manuals; `setup.sh` installs it on a Pi | ✅ Phase 2 |
| `dashboard/` | Live presence graph | Phase 3 |
| [`manuals/`](manuals) | Synthetic crew manuals for the fictional airline Aerolume | ✅ |

**How the data moves:** every device subscribes to `notes`, `questions` and `answers` (Ditto only relays documents a device itself subscribes to, so this is what makes multi-hop work). Each device scopes these collections to `SmallPeersOnly`, so no app data is uploaded to Ditto Server. With the internet off, everything you see on another device came over the mesh. Details in [`docs/plan.md`](docs/plan.md) §3.

**Verified on hardware so far (2026-11-30):**
- iPhone 15 Pro (iOS 26) ↔ Mac (Node probe, Apple P2P Wi-Fi only, LAN and cloud upload off): linked in about 3 s, and notes synced both ways over AWDL.
- Pixel 9a (Android 17) ↔ iPhone 15 Pro with the Pixel's LAN and Wi-Fi Aware switched off: the link showed **Bluetooth LE only**, and a note from the Pixel appeared on the iPhone within about 3 s.
- **Multi-hop, phones in airplane mode:** Mac (AWDL only, offline) ⟷ iPhone ⟷ Pixel (Bluetooth). The Mac and Pixel share no radio, so the iPhone relayed every note: Pixel → Mac in 3.5 s, Mac → Pixel in 2.6 s; iPhone → Pixel (Bluetooth) in 2.6 to 2.7 s once the link is warm. The first sync after a Bluetooth reconnect has been slow (up to about 1.5 min); that's under investigation. Details: [`docs/phase1-testing.md`](docs/phase1-testing.md#results-first-hardware-run-2026-11-30).

## Run it

You need a free [Ditto Portal](https://portal.ditto.live) database. Copy `.env.example` to `.env` and fill in the Database ID, URL and development token from the database's **Connect → SDK** and **Access → Authentication** pages.

**The brain on a Raspberry Pi 5** (fresh Raspberry Pi OS Lite 64-bit; see [docs/pi-setup.md](docs/pi-setup.md))
```bash
./brain/setup.sh   # on the Pi: Node, llama.cpp, models (all pinned + checksummed), Bluetooth settings, systemd services
journalctl -u galley-brain -f
```
To make a phone reach the brain only through other devices on a table, write `{"denyPeers": ["<crew name>"]}` to `/var/lib/galley-brain/topology.json` (applied live).

**Mesh probe (any Mac/Linux with Node 22.18+)**
```bash
cd brain && npm install && npm run probe -- --name "Mac galley"
```
Commands: `note <text>`, `ask <text>`, `peers`, `notes`, `quit`. Use `--transports ble` to force Bluetooth only.

**Android** (Android Studio Meerkat or newer, phone with USB debugging on)
```bash
cd android && ./gradlew installDebug
```

**iOS** (Xcode 26.2+)
```bash
./scripts/ios-secrets.sh && open ios/GalleyBrain.xcodeproj
```

Each device must open the app **once with internet** (development-token sign-in). After that it syncs offline for about 3 days. Full device test steps: [`docs/phase1-testing.md`](docs/phase1-testing.md).

**Tests**
```bash
cd brain && npm test && npm run typecheck
cd android && ./gradlew testDebugUnitTest
```
The iOS logic tests are in `ios/GalleyBrainTests` (run with ⌘U in Xcode).

## Roadmap

| Phase | Goal | State |
| - | - | - |
| 0 | Research + plan | ✅ |
| 1 | Mesh skeleton: Android + iOS notes/questions sync offline; mesh debug screen | ✅ verified on Pixel 9a + iPhone 15 Pro + Mac |
| 2 | The brain: Pi joins the mesh, RAG over manuals, streamed and cited answers | ✅ 2-hop answer verified ([streaming.md](docs/streaming.md)) |
| 3 | Demo polish: crew UI, live mesh dashboard, "kill a node" walkthrough, `DEMO.md` | next |
| 4 | Ditto agent skill (`skills/ditto/`) | |

## Limitations (so far)

- **Sign-in needs internet once per device.** We use Ditto's development mode, which signs in through Ditto Server once and then works offline for about 3 days. A truly air-gapped setup needs a Ditto offline license token (supported in config as `smallPeersOnly`).
- Development mode gives every device full read/write access to the database. That's fine for synthetic demo data, not for production.
- The development token is compiled into the demo apps. Don't publish these builds.
- iOS restricts Bluetooth for background apps; keep the app in the foreground on relay iPhones.

## Licenses

| Component | License |
| - | - |
| This repository's code and synthetic manuals | MIT ([LICENSE](LICENSE)) |
| Ditto SDKs (Swift, Kotlin, JS) | Ditto Binary License (proprietary; a Ditto account is required) |
| llama.cpp | MIT |
| Qwen2.5-1.5B-Instruct GGUF | Apache-2.0 |
| bge-small-en-v1.5 GGUF | MIT |
| Node.js | MIT |

This is an independent community project. It isn't affiliated with or endorsed by DittoLive Incorporated.
