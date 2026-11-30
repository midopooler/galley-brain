# Phase 4 acceptance run: a fresh agent builds a 2-device notes app with only the Ditto skill

**Result: pass.** On 2026-11-30, a fresh Claude Code session with no project context built a working peer-to-peer notes CLI on Ditto SDK 5.2.0, using only [`skills/ditto/`](../../skills/ditto) and the SDK's own installed files. Its two peers synced on one Mac; then the same code synced between the Mac and the Raspberry Pi with both peers offline. The run also exposed two gaps in the skill, both fixed since.

The app it built is copied unchanged into [`app/`](app). Its git history, minus secrets, is the record of what the agent wrote.

## Setup

| | |
| - | - |
| Agent | Claude Code session, model `claude-opus-5-5`, effort `xhigh`, started fresh (no conversation history) |
| Folder | A new git repo at `~/Desktop/ditto-skill-acceptance`, outside this repository, holding only a copy of the skill in `.claude/skills/ditto/` (without its `evals/`, so the grading wasn't visible) and a gitignored credentials file for a development-mode database |
| Rules given | Use only the skill and the installed SDK's files for Ditto knowledge: no web search, no online docs, nothing from this repository. Prove sync with two peers before finishing. Commit, but never `.env` or the credentials. |
| Task prompt | The one in [`skills/ditto/evals/two-device-notes-node/prompt.md`](../../skills/ditto/evals/two-device-notes-node/prompt.md), plus the rules above |
| Time | About 8 minutes, 43 turns |

## What it built

A Node.js + TypeScript CLI ([`app/src/notes.ts`](app/src/notes.ts), ~290 lines):
- `run --name <peer>` starts a live peer that lists notes, prints `<< received` for each note arriving from another device, and adds a note per line typed. `/list`, `/peers`, `/quit`.
- `add` and `list` are one-shot commands; `--offline` removes the Ditto Server URL; `--data DIR` picks the peer's folder.
- Credentials in a gitignored `.env` named `NOTES_DITTO_*` (not `DITTO_*`), with a committed `.env.example`.
- A [README](app/README.md) with two-machine instructions and four ways to show a note went device to device and not through the cloud.
- [`scripts/local-sync-check.mjs`](app/scripts/local-sync-check.mjs), which runs two peers and checks each receives the other's note.

## Verification

**By the agent, on one Mac (two processes, LAN):**
```
[A] >> added    [16:45:17] check-a: hello from check-a 17c268
[B] << received [16:45:17] check-a: hello from check-a 17c268
[B] >> added    [16:45:17] check-b: hello from check-b aad0b7
[A] << received [16:45:17] check-b: hello from check-b aad0b7
A -> B: arrived in 9 ms · B -> A: arrived in 30 ms
PASS (offline: neither peer was connected to Ditto Server)
```
It also checked online sync, store-and-forward (a note added while no peer ran arrived later), and that an online peer reaches Ditto Server.

**By us, on two devices (Mac ↔ Raspberry Pi 5), both peers `--offline`, notes `SmallPeersOnly`:**
```
Mac  >> added    [19:22:34] mac-notes: hello from the Mac (offline)
Mac  << received [19:22:32] pi-notes: hello from the Pi (offline)
Pi   >> added    [19:22:32] pi-notes: hello from the Pi (offline)
Pi   << received [19:22:34] mac-notes: hello from the Mac (offline)
```
The link was `AccessPoint` (LAN). With no server URL on either side and the collection never uploaded, the notes could only have travelled device to device.

## Grading

Against the case's graders ([`evals/two-device-notes-node/graders/`](../../skills/ditto/evals/two-device-notes-node/graders)), checked by reading the committed code:

| # | Check | Result | Evidence |
| - | - | - | - |
| 1 | v5 API only (`DittoConfig` + connect mode, DQL via `execute`) | ✅ | `Ditto.open(new DittoConfig({ databaseID, connect: { mode: 'server', url }, persistenceDirectory }))` |
| 2 | Auth handler before `sync.start()` | ✅ | `setExpirationHandler` → `login(…, DEVELOPMENT_PROVIDER)` at line 145; `sync.start()` at line 220 |
| 3 | Subscription without `ORDER BY`/`LIMIT`; observer for display | ✅ | `registerSubscription('SELECT * FROM cli_notes')`; sorted `registerObserver` |
| 4 | Client ids + explicit conflict clause | ✅ | `INSERT INTO cli_notes DOCUMENTS (:note) ON ID CONFLICT DO NOTHING` |
| 5 | `SmallPeersOnly` scope on every launch, before start | ✅ | `ALTER SYSTEM SET USER_COLLECTION_SYNC_SCOPES` at line 174 |
| 6 | Secrets safe | ✅ | `.env` gitignored, `.env.example` committed, `NOTES_DITTO_*` names, no secret in any commit |
| 7 | Two-peer instructions and proof of peer-to-peer | ✅ | README "Two machines" and "Proving a note travelled device to device" |

The agent reported applying these skill points correctly: the login handler before `sync.start()`, the JS `registerObserver` handler-before-args order, `type` instead of `interface`, no `DITTO_*` names, Bluetooth off for Node on macOS, and the harmless "trace filter" warning.

## What the run taught us (now in the skill)

1. **Relative `persistenceDirectory` doesn't mean the working directory.** The skill's Node example used `./ditto-data/peer-a`. The agent spotted in `ditto.d.ts` that relative paths resolve under `Ditto.DEFAULT_ROOT_DIRECTORY` (`~/Library/Application Support/ditto` on macOS), and used an absolute path. The skill now does too.
2. **One database ID is one mesh.** We gave the agent the Galley Brain database. Its first test peers used a collection called `notes`, linked with the live Galley Brain devices, received 12 of their notes, and wrote 2 test notes into Galley Brain's `notes`. The agent caught it and moved to its own collection, `cli_notes`. The skill now says to use a separate database per app or test, or unique collection names.
3. **One Bluetooth-using Ditto process per machine.** During our Mac ↔ Pi check, the second Ditto process on the Pi made the brain log 24 Bluetooth (L2CAP) errors in 3 minutes, against none in the 3 minutes before and after. The skill now says to turn Bluetooth off in any extra process on the same machine.

## Not covered

- Swift and Kotlin: this run only tested the Node path. The skill's Swift and Kotlin skeletons come from our working apps, but no fresh agent has built from them yet.
- A baseline run without the skill, to measure how much the skill changes the outcome.
- Bluetooth between two separate machines running the CLI.
