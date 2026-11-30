// Dev tool: ask the RAG pipeline a question without Ditto. Prints the retrieved sections and streams the answer.
// Usage: npm run rag -- "Where is the AED?"
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildMessages, streamChat } from '../llm.ts'
import { ManualIndex, selectHits } from '../rag/index.ts'
import { llamaEmbedder, waitForServer } from '../rag/embed.ts'

const question = process.argv.slice(2).join(' ').trim()
if (!question) {
  console.error('usage: npm run rag -- "your question"')
  process.exit(1)
}
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const llm = process.env.LLM_URL ?? 'http://127.0.0.1:8080'
const emb = process.env.EMBED_URL ?? 'http://127.0.0.1:8081'
await waitForServer(emb, 'embedding server', 60_000)
await waitForServer(llm, 'chat server', 60_000)
const { index } = await ManualIndex.build({
  manualsDir: join(repoRoot, 'manuals'),
  embedder: llamaEmbedder(emb),
  cachePath: join(repoRoot, 'brain', 'data', 'index-cache.json'),
  modelId: 'bge-small-en-v1.5-q8_0',
})
const t0 = performance.now()
const hits = selectHits(await index.search(question, 3))
console.log(`retrieval ${Math.round(performance.now() - t0)} ms`)
hits.forEach((h, i) =>
  console.log(`  [${i + 1}] ${h.chunk.file} › ${h.chunk.heading}  (cos ${h.cosine.toFixed(3)} + kw ${h.keyword.toFixed(2)})`),
)
let first: number | undefined
let tokens = 0
process.stdout.write('\n')
for await (const ev of streamChat(llm, buildMessages(question, hits))) {
  if ('delta' in ev) {
    first ??= performance.now() - t0
    tokens++
    process.stdout.write(ev.delta)
  } else if (ev.done.genTokens) {
    console.log(`\n\nTTFT ${Math.round(first ?? 0)} ms · ${ev.done.genTokens} tokens · ${ev.done.tokensPerSec?.toFixed(1)} tok/s · prompt ${ev.done.promptTokens} tokens in ${Math.round(ev.done.promptMs ?? 0)} ms`)
  }
}
if (!first) console.log('(no tokens)')
