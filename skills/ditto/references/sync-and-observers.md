# Sync: subscriptions, observers, multi-hop, scopes (Ditto SDK 5.2.0)

Contents: two different jobs · subscriptions · observers · multi-hop · sync scopes · pattern: streaming text · pattern: one worker per job

## Two different jobs

| | Subscription | Observer |
| - | - | - |
| Question it answers | "What should **other peers** send me?" | "Tell me when **my local store** changes" |
| Call | `ditto.sync.registerSubscription(query, args)` | `ditto.store.registerObserver(...)` / Kotlin `store.observe(...)` |
| Changes what syncs? | Yes | No |
| `ORDER BY` / `LIMIT` / joins | **Rejected** (*"Unsupported feature: Limit or Order by"*) | Allowed |

A screen that shows shared data needs both: a broad subscription so the data arrives, and an observer (with sorting and limits) to render it [§6, §16b].

## Subscriptions

- Register them **once, at app start**, and keep them stable. Don't create them inside auth callbacks or on every screen visit [§6].
- Keep them broad (`SELECT * FROM notes`, or a `WHERE` that matches what this device needs). Sorting and paging belong in observers.
- Cancel: Swift/JS `subscription.cancel()` (`isCancelled`); Kotlin `subscription.close()` (`isClosed`) [§6].

## Observers

Signatures [§6]:
- **JS:** `ditto.store.registerObserver(query, handler, args?)`. The **handler comes before the args.** Handler receives a result; read `result.items.map(i => i.value)`. Cancel with `observer.cancel()`.
- **Swift:** `try ditto.store.registerObserver(query:arguments:deliverOn: = .main, handler:) -> DittoStoreObserver`. Decode `item.jsonData()`. Cancel with `observer.cancel()`.
- **Kotlin:** `store.observe(query) { result -> /* map to plain values */ }` returns a `Flow`; or `registerObserver(query, arguments) { result -> }` with a suspend handler; close with `observer.close()`. Copy values out inside the lambda.

Behaviour:
- *"A local write may not be delivered to store observers before the write operation returns."* Don't read observer state right after `execute` and expect your write there [§6].
- Observers see local data immediately, before sync starts, so a UI can render offline from the first frame.

## Multi-hop

*"A device can relay only the documents it stores, that is, the documents that its own subscriptions match."* [§6]

If phone B sits between A and C, B must subscribe to the collection, or nothing crosses from A to C. In a mesh app, give every device the same broad subscriptions unless you deliberately want a device not to relay.

Verified on devices: notes crossed 2 hops (Mac ↔ iPhone ↔ Pixel, each pair sharing only one radio) in 2.6–3.5 s once links were warm; streamed answers reached a phone 2 Bluetooth hops from a Raspberry Pi with ~0.2–0.3 s added by the hops [§16a, §16b].

## Sync scopes (keep data on the devices)

```sql
ALTER SYSTEM SET USER_COLLECTION_SYNC_SCOPES = :scopes
-- :scopes = { notes: 'SmallPeersOnly', questions: 'SmallPeersOnly' }
-- values: 'AllPeers' | 'BigPeerOnly' | 'SmallPeersOnly' | 'LocalPeerOnly'
```

- **Resets every time Ditto opens.** Run it on every launch, before `sync.start()`, or put it in `DittoConfig` system parameters (5.2+) [§6].
- It controls what a device **sends**. A device that's online still downloads documents other peers uploaded to Ditto Server. If nothing should ever reach the server, every device must set the scope [§16a].
- With development mode, devices sign in online. Setting `SmallPeersOnly` keeps app data out of the cloud while they're connected [§3].

## Pattern: streaming text to other devices

Used to stream LLM answers to phones over Bluetooth; verified 2 hops away [§16b].

1. Insert the document once: `{ _id, questionId, status: 'streaming', chunks: {}, chunkCount: 0 }`.
2. Every ~250 ms or ~16 tokens (whichever comes first), append the new text under a zero-padded key:
   `UPDATE answers SET chunks.c0007 = :piece, chunkCount = 8, updatedAt = :t WHERE _id = :id`
3. Readers sort the keys of `chunks` and concatenate them.
4. When finished: `SET text = :full, status = 'done'` (plus any stats).

Why: MAP keys merge per field, so pieces never overwrite each other; batching keeps writes small for Bluetooth's ~20 KB/s; zero-padded keys sort correctly as strings. We didn't verify whether each update ships only the new key on the wire, so don't promise that.

## Pattern: exactly one worker per job

When several devices could take the same job (two "brains" answering one question):

1. Claim: ``UPDATE questions SET claims.`<workerId>` = :now, status = 'answering' WHERE _id = :id`` (a MAP, so concurrent claims merge).
2. Winner = the smallest `(claimedAt, workerId)` among the claims this device can see.
3. Before each write of results, check you're still the winner; if not, stop.
4. Give each attempt its own result document (`_id = <job>:<worker>:<startTime>`), so a late loser never overwrites the winner's output.

Quote the worker id with backticks, or keep it to letters, digits and `_` without a leading digit (see dql-and-data.md). We ran this with one brain; the two-brain race is designed but untested.
