// In-memory vector index over the manual chunks (Ditto has no vector search: docs/ditto-notes.md §11).
// A few dozen chunks: brute-force cosine is microseconds, so no ANN library or native build on the Pi.
// Vectors are cached on disk keyed by a hash of (model, chunk text), so restarts don't re-embed.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { BGE_QUERY_PREFIX, type Embedder } from './embed.ts'
import { type Chunk, chunkMarkdown, chunkText } from './chunker.ts'

export interface Hit {
  chunk: Chunk
  score: number
  cosine: number
  keyword: number
}

const STOP = new Set(
  'the a an and or of to in on for with is are was be how what where when who which do does i we my our your it this that at by from as can should if any there their them about into'.split(
    ' ',
  ),
)

export function queryTerms(q: string): string[] {
  return [...new Set(q.toLowerCase().match(/[a-z0-9][a-z0-9-]{2,}/g) ?? [])].filter((t) => !STOP.has(t))
}

/** Upper-case codes in the question (AED, EMK, NFML, PBE, FAK) are strong signals. */
export function acronyms(q: string): string[] {
  return [...new Set(q.match(/\b[A-Z]{2,5}\b/g) ?? [])]
}

/** Small lexical boost (max 0.15) so exact terms win ties that embeddings blur. */
export function keywordScore(question: string, text: string): number {
  const lower = text.toLowerCase()
  let s = 0
  for (const t of queryTerms(question)) if (lower.includes(t)) s += 0.02
  for (const a of acronyms(question)) if (new RegExp(`\\b${a}\\b`).test(text)) s += 0.06
  return Math.min(s, 0.15)
}

export function dot(a: Float32Array, b: Float32Array): number {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

/**
 * Keeps the top hit plus any others scoring within `maxGap` of it. Weakly related sections otherwise reach the
 * model and a small model may copy their steps (seen: "severe turbulence" answered with anaphylaxis steps).
 * A shorter prompt also means a faster first token on the Pi.
 */
export function selectHits(hits: Hit[], maxGap = 0.05): Hit[] {
  if (!hits.length) return hits
  const top = hits[0].score
  return hits.filter((h, i) => i === 0 || top - h.score <= maxGap)
}

export class ManualIndex {
  readonly chunks: Chunk[]
  private readonly vectors: Float32Array[]
  private readonly embedder: Embedder

  private constructor(chunks: Chunk[], vectors: Float32Array[], embedder: Embedder) {
    this.chunks = chunks
    this.vectors = vectors
    this.embedder = embedder
  }

  static loadChunks(manualsDir: string): Chunk[] {
    return readdirSync(manualsDir)
      .filter((f) => f.endsWith('.md'))
      .sort()
      .flatMap((f) => chunkMarkdown(f, readFileSync(join(manualsDir, f), 'utf8')))
  }

  static async build(opts: { manualsDir: string; embedder: Embedder; cachePath: string; modelId: string }) {
    const chunks = ManualIndex.loadChunks(opts.manualsDir)
    const keyOf = (c: Chunk) => createHash('sha256').update(opts.modelId).update('\0').update(chunkText(c)).digest('hex').slice(0, 32)
    const cache: Record<string, number[]> = existsSync(opts.cachePath) ? JSON.parse(readFileSync(opts.cachePath, 'utf8')) : {}
    const missing = chunks.filter((c) => !cache[keyOf(c)])
    if (missing.length) {
      const vecs = await opts.embedder(missing.map(chunkText))
      missing.forEach((c, i) => (cache[keyOf(c)] = Array.from(vecs[i])))
      const live = new Set(chunks.map(keyOf))
      for (const k of Object.keys(cache)) if (!live.has(k)) delete cache[k]
      mkdirSync(dirname(opts.cachePath), { recursive: true })
      writeFileSync(opts.cachePath, JSON.stringify(cache))
    }
    const vectors = chunks.map((c) => Float32Array.from(cache[keyOf(c)]))
    return { index: new ManualIndex(chunks, vectors, opts.embedder), embedded: missing.length }
  }

  /** For tests: build from precomputed vectors. */
  static fromVectors(chunks: Chunk[], vectors: Float32Array[], embedder: Embedder): ManualIndex {
    return new ManualIndex(chunks, vectors, embedder)
  }

  async search(question: string, k = 3): Promise<Hit[]> {
    const [q] = await this.embedder([BGE_QUERY_PREFIX + question])
    return this.rank(question, q, k)
  }

  rank(question: string, q: Float32Array, k = 3): Hit[] {
    return this.chunks
      .map((chunk, i) => {
        const cosine = dot(q, this.vectors[i])
        const keyword = keywordScore(question, chunkText(chunk))
        return { chunk, cosine, keyword, score: cosine + keyword }
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, k)
  }
}
