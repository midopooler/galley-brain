# How the Galley Brain mesh works: explainer animations

Seven short scenes that explain the Ditto mesh behind Galley Brain, the way the brain sees it. Each one comes as a GIF (960×540, for READMEs) and an MP4 (1920×1080, for videos), and [`mp4/galley-brain-mesh-explainer.mp4`](mp4/galley-brain-mesh-explainer.mp4) strings them together with a title card.

Everything shown is behaviour we verified on real devices or in Ditto's docs (sources below). The animation is sped up and not to scale; the captions give the times we actually measured.

| # | Scene | What it explains | Length |
| - | - | - | - |
| 1 | [Devices find each other](gif/01-mesh-forms.gif) | Discovery over Bluetooth LE and peer-to-peer Wi-Fi; which transports link which devices; the brain's view of hops | 17 s |
| 2 | [A note travels hop by hop](gif/02-note-syncs.gif) | A document syncs to every linked device that subscribes, and each one stores and passes it on | 15 s |
| 3 | [Only subscribers relay](gif/03-relay-rule.gif) | A device relays only what its own subscriptions match, so every crew device subscribes to everything | 16 s |
| 4 | [A device that joins late catches up](gif/04-late-joiner.gif) | Data is stored, not just sent: a newcomer gets the history from the nearest device | 15 s |
| 5 | [Asking the brain from out of range](gif/05-ask-the-brain.gif) | A question hops to the Pi; the Pi finds the manual section and streams the answer back in pieces | 22 s |
| 6 | [Losing a relay mid-answer](gif/06-relay-fails.gif) | Pieces sync over every link, so the answer survives a relay dying; the brain notices 7–10 s later | 22 s |
| 7 | [No path yet? The question waits](gif/07-queued.gif) | Offline-first: a question queues on the phone and syncs as soon as a path exists | 20 s |

### 1 · Devices find each other
![Devices find each other](gif/01-mesh-forms.gif)

### 2 · A note travels hop by hop
![A note travels hop by hop](gif/02-note-syncs.gif)

### 3 · Only subscribers relay
![Only subscribers relay](gif/03-relay-rule.gif)

### 4 · A device that joins late catches up
![A device that joins late catches up](gif/04-late-joiner.gif)

### 5 · Asking the brain from out of range
![Asking the brain from out of range](gif/05-ask-the-brain.gif)

### 6 · Losing a relay mid-answer
![Losing a relay mid-answer](gif/06-relay-fails.gif)

### 7 · No path yet? The question waits
![No path yet? The question waits](gif/07-queued.gif)

## Why each scene is drawn the way it is

| Shown | Evidence |
| - | - |
| Pi ↔ phones over Bluetooth only; iPhone ↔ Android over Bluetooth; Android ↔ Android can add Wi-Fi Aware; iPhone ↔ iPhone add Apple P2P Wi-Fi | Ditto's transport support per platform ([ditto-notes §2](../ditto-notes.md#2-which-sdk-runs-where-for-our-hardware)); Pi BLE links and iPhone AWDL links seen on our devices (§16a). We had one Android phone, so Android ↔ Android Wi-Fi Aware is from the docs, not our test. |
| The brain sees devices it reaches only through others | Presence graphs include indirect peers (§7); the dashboard showed "2 hops via …" (§16a) |
| A document goes to every linked subscriber, which stores it and passes it on | Ditto's multi-hop rule (§6); notes crossed 2 hops in 2.6–3.5 s (§16a) |
| A non-subscriber doesn't relay | *"A device can relay only the documents it stores, that is, the documents that its own subscriptions match"* (§6) |
| A late joiner gets existing documents | Subscriptions sync stored documents, not just new ones: a Mac peer with a fresh, empty store received the iPhone's existing notes as soon as they linked (§16a) |
| Answers stream as small pieces appended every ~250 ms | The brain's streaming design and measurements ([streaming.md](../streaming.md), §16b) |
| Both relays carry the pieces; the answer survives one dying; the brain drops it 7–10 s later | Phase 3 rehearsal: relays killed mid-answer were dropped after 6.7 s and 9.9 s and the answer completed ([DEMO.md](../../DEMO.md#rehearsal-results-2026-11-30), §16b) |
| A question waits as "queued" and syncs when a path appears | The apps' queued state (plan §4); store-and-forward seen in the Phase 4 acceptance run ([skill-acceptance](../skill-acceptance/README.md)) |
| The "Brain's Bluetooth range" circle | On our table, range is **simulated** (the brain refuses chosen direct links). In a real cabin it would be distance. |

The phone on the right mirrors the real crew app's Ask screen: it shows QUEUED until the brain claims a question, then ANSWERING, then ANSWERED with its source. Crew names are fictional.

