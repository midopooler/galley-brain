import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chunkMarkdown, chunkText } from '../src/rag/chunker.ts'
import { ManualIndex, acronyms, keywordScore, queryTerms, selectHits, type Hit } from '../src/rag/index.ts'
import { normalize } from '../src/rag/embed.ts'
import { parseSseData, shouldFlush, buildMessages } from '../src/llm.ts'
import { chunkKey, claimWinner, sanitizeBrainId } from '../src/answerer.ts'

const md = `# Medical equipment (Aerolume AL-21, synthetic)

> Fictional procedures and locations for a demo. Not for real operations.

## AED: location and use

The AED is in the forward galley, stowage F3.

## Portable oxygen bottles

Four bottles.
### Sub point
Row 13 right.
`

test('chunker: one chunk per ##/### section, disclaimer dropped, stable ids', () => {
  const c = chunkMarkdown('medical-equipment.md', md)
  assert.deepEqual(
    c.map((x) => x.id),
    ['medical-equipment.md#aed-location-and-use', 'medical-equipment.md#portable-oxygen-bottles', 'medical-equipment.md#sub-point'],
  )
  assert.ok(!c.some((x) => /Fictional/.test(x.body)))
  assert.equal(chunkText(c[0]), 'Medical equipment — AED: location and use\nThe AED is in the forward galley, stowage F3.')
})

test('the real manuals chunk into short, cited sections', () => {
  const chunks = ManualIndex.loadChunks(new URL('../../manuals', import.meta.url).pathname)
  assert.ok(chunks.length >= 30, `expected >= 30 sections, got ${chunks.length}`)
  for (const c of chunks) assert.ok(c.body.split(/\s+/).length < 300, `${c.id} is too long for one chunk`)
  assert.ok(chunks.some((c) => c.id === 'medical-equipment.md#aed-location-and-use'))
})

test('keyword boost: terms and acronyms, capped', () => {
  assert.deepEqual(queryTerms('Where is the AED?'), ['aed'])
  assert.deepEqual(acronyms('Where is the AED and EMK?'), ['AED', 'EMK'])
  assert.ok(keywordScore('Where is the AED?', 'The AED is in F3') > keywordScore('Where is the AED?', 'Oxygen bottles'))
  assert.ok(keywordScore('a b c AED EMK FAK PBE NFML extra words here', 'AED EMK FAK PBE NFML extra words here') <= 0.15)
})

test('ranking: keyword boost breaks near-ties but cannot override a clearly better match', () => {
  const chunks = chunkMarkdown('m.md', md)
  const vec = (x: number, y: number) => normalize([x, y])
  const q = vec(0.6, 0.8)
  // Near-tie: AED section cos 0.96 vs "Sub point" cos 1.0. The AED keyword boost (+0.08) wins.
  const nearTie = ManualIndex.fromVectors(chunks, [vec(0.8, 0.6), vec(0, 1), vec(0.6, 0.8)], async () => [])
  assert.equal(nearTie.rank('Where is the AED?', q, 2)[0].chunk.heading, 'AED: location and use')
  // Clear gap: AED cos 0.6 vs 0.99. Similarity wins; the boost is capped at 0.15.
  const gap = ManualIndex.fromVectors(chunks, [vec(1, 0), vec(0, 1), vec(0.7, 0.7)], async () => [])
  assert.equal(gap.rank('Where is the AED?', q, 2)[0].chunk.heading, 'Sub point')
})

test('SSE parsing: deltas, then a done event with llama.cpp timings', () => {
  assert.deepEqual(parseSseData('{"choices":[{"delta":{"content":"Hi"}}]}'), [{ delta: 'Hi' }])
  const end = parseSseData(
    '{"choices":[{"delta":{},"finish_reason":"stop"}],"timings":{"prompt_n":300,"prompt_ms":900,"predicted_n":40,"predicted_ms":4000,"predicted_per_second":10}}',
  )
  assert.deepEqual(end, [{ done: { promptTokens: 300, promptMs: 900, genTokens: 40, genMs: 4000, tokensPerSec: 10 } }])
  assert.deepEqual(parseSseData('[DONE]'), [])
})

test('flush policy: 250 ms or 16 tokens, never empty', () => {
  assert.equal(shouldFlush(0, 1000), false)
  assert.equal(shouldFlush(3, 100), false)
  assert.equal(shouldFlush(3, 260), true)
  assert.equal(shouldFlush(16, 10), true)
})

test('claims: earliest wins, ties broken by brain id; ids are DQL-safe', () => {
  assert.equal(claimWinner(undefined), undefined)
  assert.equal(claimWinner({ pi_b: 200, pi_a: 300 }), 'pi_b')
  assert.equal(claimWinner({ pi_b: 200, pi_a: 200 }), 'pi_a')
  assert.equal(sanitizeBrainId('pi-galley-1'), 'pi_galley_1')
  assert.equal(sanitizeBrainId('1brain'), 'b_1brain')
  assert.equal(chunkKey(7), 'c0007')
})

test('prompt numbers excerpts to match citations', () => {
  const c = chunkMarkdown('medical-equipment.md', md)
  const msgs = buildMessages('Where is the AED?', [{ chunk: c[0], score: 1, cosine: 1, keyword: 0 }])
  assert.match(msgs[1].content, /Excerpt 1: AED: location and use \(medical-equipment\)/)
  assert.match(msgs[1].content, /^Question: Where is the AED\?/)
})

test('selectHits keeps the top hit and only close runners-up', () => {
  const h = (score: number) => ({ score }) as Hit
  assert.deepEqual(selectHits([h(0.665), h(0.609), h(0.608)]).map((x) => x.score), [0.665], 'turbulence case: unrelated runners-up dropped')
  assert.deepEqual(selectHits([h(0.789), h(0.765), h(0.668)]).map((x) => x.score), [0.789, 0.765], 'AED case: close second kept')
  assert.deepEqual(selectHits([]), [])
})
