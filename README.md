# Galley Brain

**An offline AI assistant for airline cabin crew, running over a [Ditto](https://ditto.com) peer-to-peer mesh.**

At 35,000 ft there's no reliable internet. A small onboard box (a Raspberry Pi) runs a local LLM over a crew manual. Crew phones and tablets form a Ditto mesh over Bluetooth LE, peer-to-peer Wi-Fi and LAN. Anyone can ask a question; the Pi answers; the answer streams in token by token on every device, including devices several hops away from the Pi.

> **Status: Phase 4 (Ditto agent skill) done.** [`skills/ditto/`](skills/ditto) teaches a coding agent to write correct Ditto v5 code. In the acceptance run, a fresh Claude Code session built a working peer-to-peer notes app using only the skill; it then synced between a Mac and the Raspberry Pi with both offline ([record](docs/skill-acceptance/README.md)). The demo itself (Phase 3): a question asked on an iPhone 2 hops from the Pi gets a streamed, cited answer, and switching off a relay mid-answer doesn't stop it ([DEMO.md](DEMO.md)). Verified Ditto v5.2 notes: [`docs/ditto-notes.md`](docs/ditto-notes.md).

The airline, manuals and procedures in this project are **fictional and synthetic**. They're not real airline procedures and must not be used for real operations.

[![Watch: how the Galley Brain mesh works (4 min)](https://img.youtube.com/vi/FCh3OFfJshU/maxresdefault.jpg)](https://youtu.be/FCh3OFfJshU)

*▶ [Watch the 4-minute explainer on YouTube](https://youtu.be/FCh3OFfJshU): how the mesh forms, how answers hop between phones, and what happens when a relay dies mid-answer.*

<img src="docs/images/dashboard-2hop.png" alt="Mesh dashboard: the brain, a Pixel linked directly, and an iPhone 2 hops away; the relayed path is lit while an answer streams in, with its manual section">

*The mesh dashboard while an answer streams to an iPhone that can only reach the Pi through the Pixel ("gwen"). The iPhone's direct link is refused with simulated range.*

<p>
  <img src="docs/images/iphone-ask.png" width="260" alt="iPhone Ask screen: brain reachable at 2 hops, a cited answer, and quick-question chips">
  <img src="docs/images/android-mesh.png" width="260" alt="Android mesh debug screen: this device, transports, peers and links">
</p>

## What it will show

- 6+ devices in airplane mode (Bluetooth/Wi-Fi on), router off.
- A question typed on a phone that is **out of direct range of the Pi** gets a cited answer that **streams in live**, relayed through other crew devices.
- Kill a device in the middle and watch the mesh **heal** on a live dashboard.
- If the brain is out of reach, the question waits as **"Queued: will answer when the brain is in range"** and gets answered as soon as a path exists.

## How the mesh works

Short animations of what happens on the mesh, drawn from behaviour we verified on our devices (sped up; the captions give measured times). All seven scenes, the evidence behind each and a voice-over script are in [`docs/explainers/`](docs/explainers/README.md).

**A question from out of the brain's range** hops to the Pi through other phones, and the answer streams back piece by piece:

![Asking the brain from out of range](docs/explainers/gif/05-ask-the-brain.gif)

**A relay dies mid-answer**, and the answer keeps arriving through the other one, because Ditto syncs over every link:

![Losing a relay mid-answer](docs/explainers/gif/06-relay-fails.gif)

More: [devices find each other](docs/explainers/gif/01-mesh-forms.gif) · [a note travels hop by hop](docs/explainers/gif/02-note-syncs.gif) · [only subscribers relay](docs/explainers/gif/03-relay-rule.gif) · [a late joiner catches up](docs/explainers/gif/04-late-joiner.gif) · [no path yet? the question waits](docs/explainers/gif/07-queued.gif) · [narrated video on YouTube](https://youtu.be/FCh3OFfJshU) · [silent full video (MP4)](docs/explainers/mp4/galley-brain-mesh-explainer.mp4)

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
| [`dashboard/`](dashboard) | Live mesh graph, Q&A feed and demo controls. Plain HTML/JS served by the brain over Server-Sent Events (no internet or build step) | ✅ Phase 3 |
| [`manuals/`](manuals) | Synthetic crew manuals for the fictional airline Aerolume | ✅ |
| [`skills/ditto/`](skills/ditto) | Agent skill for writing Ditto v5 code, distilled from this build | ✅ Phase 4 |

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
**Dashboard:** open `http://galley-brain.local:8787` on a laptop. To make a phone reach the brain only through other devices on a table, untick it under *Simulated range* (this writes `/var/lib/galley-brain/topology.json`, which you can also edit by hand). With the router off, connect the laptop to the Pi with an Ethernet cable: see [DEMO.md](DEMO.md#dashboard-without-the-router).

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

## The Ditto agent skill

[`skills/ditto/`](skills/ditto) packages what this build taught us about Ditto v5 for coding agents (Claude Code and others that read `SKILL.md` skills). It covers:
- the v5 mental model and a build order;
- the mistakes we hit, each with its fix;
- patterns that worked on the mesh;
- Node/TypeScript, Swift and Kotlin skeletons taken from code that ran on our devices.

Every statement points to a section of [`docs/ditto-notes.md`](docs/ditto-notes.md). It complements Ditto's own docs MCP server: that answers what the API is, and the skill covers how to build with it without the traps.

To use it in another project, copy `skills/ditto/` to that project's `.claude/skills/ditto/` (or `~/.claude/skills/ditto/` for all projects). [`evals/two-device-notes-node/`](skills/ditto/evals/two-device-notes-node) is the acceptance test, in the format `claude plugin eval` reads.

## Roadmap

| Phase | Goal | State |
| - | - | - |
| 0 | Research + plan | ✅ |
| 1 | Mesh skeleton: Android + iOS notes/questions sync offline; mesh debug screen | ✅ verified on Pixel 9a + iPhone 15 Pro + Mac |
| 2 | The brain: Pi joins the mesh, RAG over manuals, streamed and cited answers | ✅ 2-hop answer verified ([streaming.md](docs/streaming.md)) |
| 3 | Demo polish: crew UI, live mesh dashboard, "kill a node" walkthrough, `DEMO.md` | ✅ dashboard, quick questions and kill-a-node rehearsed on devices; router-unplugged run pending |
| 4 | Ditto agent skill (`skills/ditto/`) | ✅ fresh agent built a 2-device notes app with it ([record](docs/skill-acceptance/README.md)) |

## Limitations (so far)

- **Sign-in needs internet once per device.** We use Ditto's development mode, which signs in through Ditto Server once and then works offline for about 3 days. A truly air-gapped setup needs a Ditto offline license token (supported in config as `smallPeersOnly`).
- Development mode gives every device full read/write access to the database. That's fine for synthetic demo data, not for production.
- The development token is compiled into the demo apps. Don't publish these builds.
- iOS restricts Bluetooth for background apps; keep the app in the foreground on relay iPhones.
- **The dashboard has no login.** Anyone who can reach the Pi on port 8787 can change the simulated range or delete all demo data. Run it only on a network you control (or the direct cable in DEMO.md).
- Answers come from a small (1.5B) model and occasionally condense a step, for example dropping a condition. Each answer lists the manual section it used; that section is the authority.

## Licenses

| Component | License |
| - | - |
| This repository's code and synthetic manuals | MIT ([LICENSE](LICENSE)) |
| Ditto SDKs (Swift, Kotlin, JS) | Ditto Binary License (proprietary; a Ditto account is required) |
| llama.cpp | MIT |
| Qwen2.5-1.5B-Instruct GGUF | Apache-2.0 |
| bge-small-en-v1.5 GGUF | MIT |
| Node.js | MIT |
| TypeScript, `@types/node` (dev dependencies of `brain/` and the skill acceptance app) | Apache-2.0, MIT |
| Kokoro-82M voice model and kokoro-onnx (narration for the YouTube explainer only; not shipped in the apps) | Apache-2.0, MIT |

This is an independent community project. It isn't affiliated with or endorsed by DittoLive Incorporated.
