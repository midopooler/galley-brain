# Attachments: photos and files (Ditto SDK 5.2.0)

Sources: [§9] of the project's verified notes (Ditto docs "Large binary files" plus the shipped Swift/Kotlin/JS declarations). Galley Brain didn't ship attachments, so the code below is from the docs and type declarations, not from a device run.

## The model

- A blob is stored outside the document store. A document references it by a **token** in a field declared as `ATTACHMENT`.
- Attachments are **immutable**: to change one, create a new attachment and `UPDATE` the field with the new token.
- **Small peers never fetch attachment data automatically.** A device gets the blob only when a document it has references the token and the app calls fetch.
- Blobs don't count toward the 256 KiB / 5 MiB document limits.

## Create

| Platform | Call |
| - | - |
| Swift | `try await ditto.store.newAttachment(path:metadata:)` or `newAttachment(data:metadata:)` |
| Kotlin | `ditto.store.newAttachment(pathOrInputStream, metadata)`; closeable, so use `.use { }` |
| JS | `await ditto.store.newAttachment(pathOrData, metadata)` |

Metadata is a `string → string` map (filename, MIME type).

## Store the token

The field needs a declared type, which needs the `COLLECTION` keyword:

```sql
INSERT INTO COLLECTION notes (photo ATTACHMENT) DOCUMENTS (:doc)
-- :doc = { _id, body, photo: <attachment token> }
```

## Fetch

```sql
SELECT * FROM COLLECTION notes (photo ATTACHMENT) WHERE _id = :id
```

The `photo` field holds a token `{ id, len, metadata }`. Fetch it:

- **Swift:** `try ditto.store.fetchAttachment(token:deliverOn:onFetchEvent:) -> DittoAttachmentFetcher`; events `.completed(attachment)`, `.progress`, `.deleted`. **Keep a reference to the fetcher** until it completes.
- **Kotlin:** `suspend store.fetchAttachment(tokenMap, onFetchProgress)` → `DittoAttachmentFetchResult.Completed | Deleted`.
- **JS:** `await ditto.store.fetchAttachment(token, (event) => …)`; `event.type` is `'Completed' | 'Progress' | 'Deleted'`.

## Size over Bluetooth

BLE carries roughly 20 KB/s, so a 200 KB JPEG takes about 10 s per hop. Resize and compress on the device before creating the attachment (we targeted ≤ 150 KB), and show progress.
