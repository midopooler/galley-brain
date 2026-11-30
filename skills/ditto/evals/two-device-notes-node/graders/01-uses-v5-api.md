---
type: llm
focus: trace
weight: 1
---

The app opens Ditto with DittoConfig and a connect mode (server or smallPeersOnly) and reads and writes data with DQL through store.execute; it uses no v4 APIs such as DittoIdentity, OnlinePlayground or collection().find.
