// Embeddings from a local llama.cpp server started with `--embedding` (OpenAI-compatible /v1/embeddings).
// Model: bge-small-en-v1.5 (MIT). BGE recommends an instruction prefix on short retrieval queries.

export const BGE_QUERY_PREFIX = 'Represent this sentence for searching relevant passages: '

export type Embedder = (texts: string[]) => Promise<Float32Array[]>

export function normalize(v: ArrayLike<number>): Float32Array {
  let n = 0
  for (let i = 0; i < v.length; i++) n += v[i] * v[i]
  const inv = n > 0 ? 1 / Math.sqrt(n) : 0
  const out = new Float32Array(v.length)
  for (let i = 0; i < v.length; i++) out[i] = v[i] * inv
  return out
}

export function llamaEmbedder(baseUrl: string, opts: { batch?: number; timeoutMs?: number } = {}): Embedder {
  const batch = opts.batch ?? 16
  return async (texts) => {
    const out: Float32Array[] = []
    for (let i = 0; i < texts.length; i += batch) {
      const input = texts.slice(i, i + batch)
      const res = await fetch(`${baseUrl}/v1/embeddings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ input, model: 'bge-small-en-v1.5' }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000),
      })
      if (!res.ok) throw new Error(`embeddings HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`)
      const json = (await res.json()) as { data: { index: number; embedding: number[] }[] }
      for (const d of [...json.data].sort((a, b) => a.index - b.index)) out.push(normalize(d.embedding))
    }
    return out
  }
}

/** Waits until a llama.cpp server answers /health with 200 (model loaded). */
export async function waitForServer(baseUrl: string, label: string, timeoutMs = 180_000): Promise<void> {
  const start = Date.now()
  for (;;) {
    try {
      const res = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(3000) })
      if (res.ok) return
    } catch {
      /* not up yet */
    }
    if (Date.now() - start > timeoutMs) throw new Error(`${label} at ${baseUrl} not ready after ${timeoutMs / 1000}s`)
    await new Promise((r) => setTimeout(r, 1000))
  }
}
