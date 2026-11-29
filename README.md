# Galley Brain

**An offline AI assistant for airline cabin crew, running over a [Ditto](https://ditto.com) peer-to-peer mesh.**

At 35,000 ft there's no reliable internet. A small onboard box (a Raspberry Pi) runs a local LLM over a crew manual. Crew phones and tablets form a Ditto mesh over Bluetooth LE, peer-to-peer Wi-Fi and LAN. Anyone can ask a question; the Pi answers; the answer streams in token by token on every device, including devices several hops away from the Pi.

> **Status: Phase 0 (research & plan).** No app code yet. See [`docs/plan.md`](docs/plan.md) for the architecture and roadmap, and [`docs/ditto-notes.md`](docs/ditto-notes.md) for the verified Ditto v5.2 API notes every line of code will trace back to.

The airline, manuals and procedures in this project are **fictional and synthetic**. They're not real airline procedures and must not be used for real operations.

## What it will show

- 6+ devices in airplane mode (Bluetooth/Wi-Fi on), router off.
- A question typed on a phone that is **out of direct range of the Pi** gets a cited answer that **streams in live**, relayed through other crew devices.
- Kill a device in the middle and watch the mesh **heal** on a live dashboard.
- If the brain is out of reach, the question waits as **"Queued: will answer when the brain is in range"** and gets answered as soon as a path exists.

## Architecture (planned)

```mermaid
flowchart LR
  A["Android crew phones<br/>Kotlin + Compose"] <-- "BLE / Wi-Fi Aware" --> B["iPhone / iPad<br/>SwiftUI"]
  A <-- BLE --> P["Raspberry Pi brain<br/>Node + Ditto 5.2<br/>llama.cpp + RAG"]
  B <-- BLE --> P
  P --> D["Mesh dashboard<br/>(live presence graph)"]
```

| Part | Stack |
| - | - |
| `android/` | Kotlin 2.3, Jetpack Compose, Ditto Kotlin SDK 5.2.0 |
| `ios/` | SwiftUI, Ditto Swift SDK 5.2.0 (SwiftPM) |
| `brain/` | Node 26 LTS + TypeScript, Ditto JS SDK 5.2.0, llama.cpp `llama-server`, Qwen2.5-1.5B-Instruct, bge-small-en-v1.5 |
| `dashboard/` | Static web page, WebSocket feed of the Pi's Ditto presence graph |
| `manuals/` | Synthetic crew manuals (markdown) |

## Roadmap

| Phase | Goal | State |
| - | - | - |
| 0 | Research + plan | ✅ done |
| 1 | Mesh skeleton: Android + iOS notes/questions sync offline; mesh debug screen | next |
| 2 | The brain: Pi joins the mesh, RAG over manuals, streamed and cited answers | |
| 3 | Demo polish: crew UI, live mesh dashboard, "kill a node" walkthrough, `DEMO.md` | |
| 4 | Ditto agent skill (`skills/ditto/`) | |

## Licenses

| Component | License |
| - | - |
| This repository's code and synthetic manuals | MIT ([LICENSE](LICENSE)) |
| Ditto SDKs (Swift, Kotlin, JS) | Ditto Binary License (proprietary; a Ditto account is required) |
| llama.cpp | MIT |
| Qwen2.5-1.5B-Instruct / 0.5B-Instruct (GGUF) | Apache-2.0 |
| bge-small-en-v1.5 (GGUF) | MIT |

This is an independent community project. It isn't affiliated with or endorsed by DittoLive Incorporated.
