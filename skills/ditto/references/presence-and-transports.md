# Presence and transports (Ditto SDK 5.2.0)

Contents: presence graph · peer metadata · connection request handler · transport config · what works where · Linux/Raspberry Pi Bluetooth · macOS Node peers · timings we measured

## Presence graph

Same shape on every SDK; field names differ [§7]:

| | Swift | Kotlin | JS |
| - | - | - | - |
| Graph | `DittoPresenceGraph { localPeer, remotePeers }` | same, plus `serializeToJson()` | `PresenceGraph { localPeer, remotePeers }` |
| Peer key | `peerKey` (not `peerKeyString`) | `peerKey` | `peerKey` |
| Peer fields | `connections, deviceName, isConnectedToDittoServer, os, dittoSDKVersion, isCompatible, peerMetadata` | same, plus `address` | same |
| Connection | `DittoConnection { id, type, peer1, peer2 }` | `{ id, connectionType, peer1, peer2 }` | `{ id, connectionType, peer1, peer2 }` |
| Types | `.bluetooth .accessPoint .p2pWiFi .webSocket .multicast` | `Bluetooth AccessPoint P2PWiFi WebSocket Multicast` | same strings as Kotlin |
| Observe | `presence.observe(didChangeHandler:) -> DittoObserver` | `presence.observe(): Flow<DittoPresenceGraph>` | `presence.observe(handler)` → `.stop()` |

- `remotePeers` includes every peer known **directly or through other peers**, so one device can draw the whole mesh with per-link transports. Hop counts: breadth-first search over the connections from the local peer [§7].
- What we saw on devices: `AccessPoint` for LAN (same Wi-Fi network), `P2PWiFi` for Apple AWDL, `Bluetooth` for BLE, `WebSocket` for Ditto Server [§16a]. We had only one Android phone, so we never saw how a Wi-Fi Aware link is reported.
- Connection ids are deterministic per pair and transport (for example `"1<->2:Bluetooth"`) [§7].
- Remote peers' `isConnectedToDittoServer` can be stale; trust it only for the local peer [§16a].
- Kotlin: Ditto's `DittoPeerOs` values are `Ios`, `Android`, `Linux`, `MacOS`, … [§16a]. Close presence observers, or collect the Flow in a lifecycle scope [§7].

## Peer metadata

`setPeerMetadata(...)` (Swift `try`, JS `await`, Kotlin `Map`). It's sent in every connection handshake and visible to **every** peer, so keep it tiny and non-sensitive (a role, a short display name). It can be empty when a peer first appears [§7].

## Connection request handler

Called for inbound **and** outbound connections after the handshake, with `{peerKey, connectionType, peerMetadata, identityServiceMetadata}`. It must always return allow or deny [§7]:

- Swift: `@Sendable (DittoConnectionRequest) async -> DittoConnectionRequestAuthorization` (`.allow` / `.deny`)
- Kotlin: `DittoPresence.ConnectionRequestHandler { req -> DittoConnectionRequestAuthorization.Allow }` (suspend)
- JS: `ditto.presence.connectionRequestHandler = async (req) => 'allow' | 'deny'`

Use for table-top demos ("pretend this phone is out of range"): deny a peer by its metadata, then turn the P2P transports off for ~1.5 s and back on, so existing links are re-made through the handler. Verified: a deny blocks only the direct link; data still relays through other peers [§16a]. Sync groups (`transportConfig.global.syncGroup`) are an optimisation, not security [§7].

## Transport config

All P2P transports are on by default. Change them only through `updateTransportConfig`; building a fresh config object does **not** turn the defaults on. Changes apply immediately, even while syncing [§8].

```swift
ditto.updateTransportConfig { c in c.peerToPeer.bluetoothLE.isEnabled = true; c.peerToPeer.lan.isEnabled = true; c.peerToPeer.awdl.isEnabled = true }
```
```kotlin
ditto.updateTransportConfig { c -> c.peerToPeer.bluetoothLe.enabled = true; c.peerToPeer.lan.enabled = true; c.peerToPeer.wifiAware.enabled = true }
```
```ts
ditto.updateTransportConfig((c) => { c.peerToPeer.bluetoothLE.isEnabled = true; c.peerToPeer.lan.isEnabled = true; c.peerToPeer.awdl.isEnabled = true })
```

Connect to a known peer by address: `ALTER SYSTEM SET TRANSPORTS_DISCOVERED_PEERS = [{'address':'tcp://IP:PORT','type':'force'}]` [§6].

## What works where

| Device | BLE | AWDL | Wi-Fi Aware | LAN | WebSocket |
| - | - | - | - | - | - |
| iPhone / iPad | ✅ | ✅ | — | ✅ | ✅ |
| Android phone | ✅ | — | ✅ | ✅ | ✅ |
| Android emulator | — | — | — | — | ✅ |
| iOS simulator | — | ✅ | — | ✅ | ✅ |
| Linux / Raspberry Pi (Node, C++, Rust, …) | ✅ | — | — | ✅ | ✅ |

So with phones in airplane mode (Bluetooth and Wi-Fi on) and no router: iOS ↔ iOS use AWDL + BLE, Android ↔ Android use Wi-Fi Aware + BLE, and **iOS ↔ Android and anything ↔ Linux use BLE only** [§2]. One observation, not a guarantee: an Android emulator formed a LAN link to its host Mac [§16a].

Behaviour to design around [§8]:
- When a Wi-Fi link drops, Ditto keeps its existing links and does **not** open a new Bluetooth link as a fallback. For resilience, make sure backup links exist before you need them.
- BLE allows few concurrent connections, and each can take seconds to set up. Big meshes cap interconnections and churn links to avoid islands.
- Crashed peers: connection attempts stop in under 15 s (v5).

## Linux / Raspberry Pi Bluetooth

Required for BLE with iOS and Android peers [§8, §16a]:
1. BlueZ ≥ 5.66 (`bluetoothctl --version`; Raspberry Pi OS Bookworm and Trixie qualify).
2. Add `-P battery` to `ExecStart` of `bluetooth.service` (a systemd drop-in). Without it, iPhones show pairing prompts over and over.
3. `ControllerMode = le` in `/etc/bluetooth/main.conf`.
4. Put the service user in the `bluetooth` group.
5. For multiple advertisements: `sudo setcap 'cap_net_raw,cap_net_admin+eip' $(which hcitool)`.

Verified: the Node SDK on a Raspberry Pi 5 (Debian 13, BlueZ 5.82) formed BLE links with an iPhone and a Pixel.

**Run one Bluetooth-using Ditto process per machine.** When a second Node peer with BLE ran on the same Pi, the first one logged L2CAP errors (24 in 3 minutes, against none before and after) and the second one's Bluetooth link kept dropping. Turn BLE off (`c.peerToPeer.bluetoothLE.isEnabled = false`) in any extra process on the same machine, for example a CLI test peer [§16b].

Presence also shows every peer on the same **database**, including other apps' devices, because one database ID is one mesh [§16b].

## macOS Node peers

macOS kills a Node process that touches Bluetooth when its responsible app (Terminal, an IDE, a coding CLI) has no `NSBluetoothAlwaysUsageDescription`. Run Node peers on a Mac with Bluetooth off (`c.peerToPeer.bluetoothLE.isEnabled = false`) and use LAN or AWDL; AWDL and LAN don't need that permission [§16a].

## Timings we measured (our demo, not a benchmark)

| What | Result |
| - | - |
| Two Node peers on one Mac, LAN | Linked in ~2 s; a note arrived in ~1 s |
| iPhone ↔ Mac (AWDL only) | Linked ~3 s after start |
| Note across 2 hops, warm links | 2.6–3.5 s |
| First document after a Bluetooth reconnect (iOS ↔ Android) | Sometimes 1.5–2 min; cause not found. Warm links up before a demo |
| Relay killed or its Bluetooth turned off | Left the presence graph after 6.7–9.9 s; the far device kept receiving through another relay |
| iPhone drops a peer that quit | ~5 s |

[§16a, §16b]
