# DQL and data modelling (Ditto SDK 5.2.0)

Contents: one API · INSERT · UPDATE and field paths · SELECT, DELETE · MAPs vs arrays · typed fields · size limits · reading results per platform · doc vs SDK conflicts

## One API on every platform

`store.execute(query, args)`; the v4 query builder is gone [§5].

| Platform | Call |
| - | - |
| JS | `await ditto.store.execute(query, args)` → result with `.items` (each has `.value`) and `.mutatedDocumentIDsV2()` |
| Swift | `try await ditto.store.execute(query:arguments:)`; items expose `jsonData()` (decode with `JSONDecoder`) |
| Kotlin | `suspend fun execute(query, arguments)`; items expose `jsonString()`. Results are auto-closed: **copy values out inside the call or callback, never keep `QueryResultItem`s** |

Always pass values as named arguments (`:name`) rather than formatting them into the query string.

## INSERT

```sql
INSERT INTO notes DOCUMENTS (:note) ON ID CONFLICT DO NOTHING
```

- Give every document a client-generated `_id` (a UUID) so the same write can be retried.
- Conflict options: `FAIL` (default), `DO NOTHING`, `DO UPDATE`, `DO MERGE`, `DO UPDATE_LOCAL_DIFF` [§5].
- Verified: inserting an existing `_id` with the default throws *"Insert failed … Document CRDT error"*; `ON ID CONFLICT DO NOTHING` succeeds and changes nothing [§16b].

## UPDATE and field paths

```sql
UPDATE answers SET status = 'done', chunks.c0007 = :piece UNSET draft WHERE _id = :id
```

- Dot paths write inside nested objects; the arrow syntax (`->`) was **removed in v5** [§5].
- **Unquoted path segments must not contain `-` or start with a digit.** `SET m.pi-galley = 1` fails with *"DQL parser error: Unexpected token -"*, and `SET m.1abc = 1` also fails. Quote such segments with backticks: ``SET m.`pi-galley` = 1``, ``SET m.`1abc` = 1``; the stored keys are `pi-galley` and `1abc` [§16b]. This matters whenever a key comes from data (a device id, a user id): quote it, or restrict it to letters, digits and `_` without a leading digit.
- `RETURNING` is available on `UPDATE` [§5].

## SELECT and DELETE

- `SELECT * FROM notes WHERE author = :a ORDER BY createdAt DESC LIMIT 50` works in `execute` and in observers. **Not** in subscriptions (they reject `ORDER BY`, `LIMIT` and joins) [§6, §16b].
- `DELETE FROM notes WHERE _id = :id` works, and **the deletion syncs**: documents deleted on one peer disappeared from every linked device (a fresh peer afterwards never received them). `mutatedDocumentIDsV2()` (JS) lists what changed [§16b].

## Model shared data as MAPs, not arrays

v5 is schema-free by default (`DQL_STRICT_MODE=false`). Objects are **MAPs that merge field by field**; scalars and arrays are registers, so the last write replaces the whole value [§5].

- Two devices that each add an item to the same **array** at the same time: one item is lost.
- Two devices that each add a key to the same **map** (`SET comments.<id> = :c`): both survive.

So use `{ <id>: item }` maps for anything several devices edit concurrently (comments, claims, streamed text pieces), and reserve arrays for values that one writer replaces whole.

## Typed fields (attachments)

Fields with a declared type need the `COLLECTION` keyword and a definition [§5]:

```sql
INSERT INTO COLLECTION notes (photo ATTACHMENT) DOCUMENTS (:doc)
SELECT * FROM COLLECTION notes (photo ATTACHMENT) WHERE _id = :id
```

See attachments.md.

## Size limits

- Documents: soft limit **256 KiB** (warning), hard limit **5 MiB** (writes fail since 5.1) [§5].
- Bluetooth LE carries roughly **20 KB/s** (Ditto's figure), so keep frequently updated documents small and batch high-frequency updates (for example, every ~250 ms rather than per token) [§5].
- Binary data belongs in attachments, which sit outside the document store and don't count toward these limits [§9].

## Local-only system collections (5.2)

`system:system_info`, `system:request_history`, `system:sync_degradations` (documents that aren't syncing). They never replicate [§5, §12].

## TypeScript note

Define document shapes with `type`, not `interface`: TypeScript interfaces aren't assignable to the SDK's `DQLQueryArguments` [§16a].

```ts
type Note = { _id: string; body: string; createdAt: number }        // works as an execute() argument
```

## Where the docs and the shipped 5.2.0 SDK disagree [§15]

When they conflict, follow the shipped types.

| Docs say | Shipped SDK | Use |
| - | - | - |
| Swift presence `localPeer.peerKeyString` | `DittoPeer.peerKey` | `peerKey` |
| `connectionType` everywhere | Swift `DittoConnection.type`; Kotlin/JS `connectionType` | per platform |
| Some transport examples still show v4 constructors | v5 `DittoConfig` | the skeletons in setup-and-auth.md |
| "Online Playground" | Renamed **development** mode / `DittoAuthenticationProvider.development` | development |
| Kotlin presence snippet uses `peerMetadata = mapOf(...).toDittoJson()` | `setPeerMetadata(Map)` convenience | `setPeerMetadata(Map)` |
| JS: `new DittoConfig(id, connect)` vs `new DittoConfig({databaseID, connect})` | Both overloads exist | options object |
| (not documented) | Ditto's core reads every `DITTO_*` environment variable as a system parameter | never name app config `DITTO_*` |
