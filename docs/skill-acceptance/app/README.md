# P2P notes (Ditto SDK 5.2)

A minimal command-line notes app for Node.js + TypeScript. Each machine keeps its own copy of the notes and syncs **directly with nearby machines** over the local network (LAN) or Apple's peer-to-peer Wi-Fi (AWDL). After each machine has signed in to Ditto once, it keeps working with no internet.

- `run`: a live peer. It lists the notes it has, prints each new note as it arrives from another device, and adds a note for every line you type.
- `add "text"` / `list`: one-shot commands against the local store. A note added while `run` isn't running syncs the next time it is.

Notes are kept in their own collection, `cli_notes`, and marked `SmallPeersOnly`, so **they are never uploaded to Ditto's cloud**. The only way a note can reach another machine is peer to peer.

## Setup (on each machine)

Needs Node.js 18 or newer (tested with Node 23.7 on macOS) and a Ditto database in development mode.

```bash
git clone <this repo> p2p-notes && cd p2p-notes
npm install
cp .env.example .env      # then fill in the three values
npm run build
```

`.env` (gitignored, never commit it) holds the values from the Ditto Portal. Both machines must use the **same** values:

| Variable | Where in the Ditto Portal |
| - | - |
| `NOTES_DITTO_DATABASE_ID` | your database → Connect → SDK |
| `NOTES_DITTO_SERVER_URL` | your database → Connect → SDK |
| `NOTES_DITTO_DEV_TOKEN` | your database → Access → Authentication (development token) |

**Go online once.** Start `run` once on each machine with internet access. It prints `* Logged in to Ditto (development mode)`, and Ditto caches a certificate in the data folder. After that the machine syncs with no internet. The certificate needs a refresh about every 3 days, so connect each machine to the internet at least that often.

## Running it

```bash
node dist/notes.js run --name laptop-a        # or: npm start -- --name laptop-a
```

```
* "laptop-a" is syncing. Data: …/ditto-data/local
--- 2 note(s) in the local store ---
[16:43:09] laptop-a: buy milk
[16:43:12] laptop-b: call the plumber
---
* peers: laptop-b via AccessPoint
* Ditto Server: connected (notes are still not uploaded: SmallPeersOnly)
```

Type a line and press Enter to add a note. In-app commands: `/list` (all notes), `/peers` (direct links and the transport each one uses), `/quit` (or Ctrl-C).

| Option | Meaning |
| - | - |
| `--name NAME` | Device name shown to other peers and stored as the note's author (default: the hostname) |
| `--data DIR` | Where this peer's database lives (default `ditto-data/local` in the project). Two peers on one computer need two folders. |
| `--offline` | Don't connect to Ditto Server at all. Sync only with nearby peers. Needs one earlier online run with the same `--data`. |

One-shot commands (they can't run while `run` is using the same `--data` folder; Ditto locks it):

```bash
node dist/notes.js add "pick up the keys" --name laptop-a
node dist/notes.js list
```

## Two machines

1. Do the setup on both machines, and start `run` once on each while online.
2. Put them near each other:
   - **Same Wi-Fi or wired network** → they link over LAN (`via AccessPoint`).
   - **Two Macs, no shared network**: leave Wi-Fi switched on but not joined to any network. They should link over AWDL (`via P2PWiFi`).
   - **Linux**: LAN should work as is. Bluetooth LE needs BlueZ ≥ 5.66 and some setup; this README doesn't cover it.

   Only the single-Mac check below has actually been run (two processes, linked over LAN and AWDL). The two-machine steps follow from it but haven't been tried on separate machines yet.
   - On macOS the app turns Bluetooth off, because macOS kills a Node process that uses Bluetooth when Terminal (or your IDE) has no Bluetooth usage description. LAN and AWDL don't need that permission.
3. `node dist/notes.js run --name laptop-a` on one, `node dist/notes.js run --name laptop-b` on the other.
4. Wait for `* peers: laptop-b via …` on A (and the reverse on B), then type a note on A. B prints:

   ```
   << received [16:44:08] laptop-a: hello from A
   ```

## Proving a note travelled device to device, not through the cloud

Use any of these; the first two together are conclusive.

1. **Cut the cloud out.** On both machines run `node dist/notes.js run --offline --name …`. `--offline` removes the Ditto Server URL, so the app never opens a connection to the cloud. It shows `* Ditto Server: not connected`, and Ditto logs a "webSocketURLs is empty" warning; both are expected. For a stronger test, also take the internet away: unplug the router's uplink, or join the Macs to no network at all (AWDL). A note that still arrives can only have come from the other machine.
2. **Read the link it used.** The `* peers:` line and `/peers` show each direct link and its transport:
   `AccessPoint` = LAN, `P2PWiFi` = Apple AWDL, `Bluetooth` = BLE. A cloud link would show as `Ditto Server: connected` (a WebSocket), never as a peer.
3. **The cloud never has a copy.** Every peer marks `cli_notes` as `SmallPeersOnly` (`ALTER SYSTEM SET USER_COLLECTION_SYNC_SCOPES`) before sync starts, so even while online no machine uploads notes to Ditto Server. The server has nothing to pass on.
4. **Store and forward.** Stop B, add notes on A (`add` or `run`), turn off the internet, start B with `--offline`: the notes appear on B as soon as the `* peers:` line shows A.

Other devices that use the same Ditto database ID (other apps, phones) also show up in `* peers:`. That's normal: they can see this peer, but they don't store or relay `cli_notes` unless they subscribe to it.

## Checking it on one computer

`scripts/local-sync-check.mjs` starts two peers as separate processes (`check-a` and `check-b`, each with its own database under `ditto-data/`), adds a note on each, and waits for the other process to print it:

```bash
npm run build
npm run check:local                 # first time: online, so each peer logs in once
npm run check:local -- --offline    # then: no Ditto Server connection at all
```

Output from an offline run on a Mac (Ditto's own log lines trimmed, and other devices on the same database removed from the `peers` line):

```
--- waiting for A and B to link (OFFLINE: no Ditto Server) ---
  +0.3s [A] * Ditto Server: not connected
  +0.3s [A] * "check-a" is syncing OFFLINE (no Ditto Server). Data: …/ditto-data/check-a
  +1.3s [A] * peers: check-b via AccessPoint, check-b via P2PWiFi
  +1.3s [A] >> added [16:43:18] check-a: hello from check-a 9d40c9
  +1.3s [B] << received [16:43:18] check-a: hello from check-a 9d40c9
  +1.3s [B] >> added [16:43:18] check-b: hello from check-b b7bbc9
  +1.3s [A] << received [16:43:18] check-b: hello from check-b b7bbc9
--- result ---
A -> B: "hello from check-a 9d40c9" arrived in 7 ms
B -> A: "hello from check-b b7bbc9" arrived in 32 ms
PASS (offline: neither peer was connected to Ditto Server)
```

## Things you'll see in the log

- `some trace filter directives would enable traces that are disabled statically`: printed by Ditto's native library at startup. Harmless.
- `no valid JWT … cannot request X.509 certificate`: Ditto hasn't logged in yet. It goes away after the first online `run`.
- `webSocketURLs is empty`: expected with `--offline`.

## Caveats

- **Development mode is for demos.** Every device shares one certificate with full read and write access, and the token sits in `.env`. Use real authentication (or Ditto's offline licence mode) for production.
- Ditto locks a data folder while a process uses it. Two peers on one computer need two `--data` folders.
- Bluetooth isn't used on macOS (see above). Between a Mac and a phone, use LAN or AWDL.

## Files

- `src/notes.ts`: the whole app (open Ditto → login handler → sync scope → subscription → observer → presence → `sync.start()`)
- `scripts/local-sync-check.mjs`: the two-process check
- `.env.example`: the variables to fill in (`.env` itself is gitignored)
