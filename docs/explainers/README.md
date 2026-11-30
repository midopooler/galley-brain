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

## Voice-over script

Written to fit each scene's length (about 2.5 words a second), for when you record the explainer video over the MP4s. The on-screen captions say roughly the same, so the GIFs work without sound.

**Title (4 s).** "How do you run an AI assistant at thirty-five thousand feet, with no internet at all?"

**1 · Devices find each other (17 s).** "There's no router on this plane. Just a Raspberry Pi running a local model, and the crew's phones. Each device advertises over Bluetooth and peer-to-peer Wi-Fi, and they link up on their own. Dee is out of the Pi's range, so she links through the crew near her. The brain sees the whole mesh, even devices three hops away."

**2 · A note travels hop by hop (15 s).** "Ana, at the back, writes a note. Ditto syncs it to every linked phone that subscribes to notes, and each one stores a copy and passes it on, until it reaches the brain. On our devices, two hops took about three seconds."

**3 · Only subscribers relay (16 s).** "There's one rule that makes this work. A device only relays what it stores, and it only stores what it subscribes to. Dee doesn't subscribe, so the note stops at her. The moment she does, it flows straight through. That's why every crew phone subscribes to everything."

**4 · A late joiner catches up (15 s).** "Nothing here is a message that disappears once it's sent. Everything is stored on every device. When Eli comes on shift and walks into range, the nearest phone gives him the whole history. He never needs to be near the brain."

**5 · Asking the brain from out of range (22 s).** "Ana's out of the brain's range. She taps a quick question. It syncs through Ben and Chen to the Pi, which claims it and finds the right page of the crew manual. Then the answer streams back a few words at a time, each piece syncing through the mesh. On our devices, the first words reached a phone two hops away in two to seven seconds."

**6 · Losing a relay mid-answer (22 s).** "Now let's break something. The answer is coming through Ben and Chen at the same time, because Ditto syncs over every link, not one route. Ben's phone dies. The answer just keeps coming through Chen. The brain only notices Ben is gone seven to ten seconds later, and by then it doesn't matter."

**7 · No path yet (20 s).** "And if there's no path at all? Ana asks anyway. The question waits on her phone. When Ben walks up the aisle and links to both of them, it syncs to the brain and the answer comes straight back. Offline-first means nothing is lost while the mesh is broken."

## YouTube version with voice-over

**Published: [https://youtu.be/FCh3OFfJshU](https://youtu.be/FCh3OFfJshU)**

[`youtube/`](youtube/README.md) builds a narrated, roughly 4½-minute cut for YouTube. The voice is Kokoro-82M (open-source, run locally). The animation is time-warped so every caption moment lands on its spoken line. It comes with closed captions (.srt), chapters, a thumbnail and the description. One command: `node docs/explainers/youtube/make-video.mjs`.

## Using and changing them

- **Play live:** open [`mesh-explainer.html`](mesh-explainer.html) in a browser. It plays the scenes in a loop, with buttons, pause and a scrubber. Screen-record it if you want to talk over it live.
- **Re-render** after editing a scene (needs Google Chrome and ffmpeg; no npm packages):
  ```bash
  node docs/explainers/render.mjs --full            # every scene + the combined video
  node docs/explainers/render.mjs relay-fails       # one scene
  node docs/explainers/render.mjs --stills 3,9 queued   # PNG stills for review
  ```
  Each frame is drawn by `renderAt(t)`, so renders are exact and repeatable.
- **Embed in a README:** `![Losing a relay mid-answer](docs/explainers/gif/06-relay-fails.gif)`. For an MP4 that plays inline on GitHub, drag it into the README editor on github.com, which uploads it as an attachment.
