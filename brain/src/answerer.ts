// The brain loop: watch the mesh for questions, claim one, retrieve manual excerpts, stream an answer
// into Ditto in small appended chunks, and mark the question answered. Design: docs/plan.md §3–§4.
//
// Document shapes (shared with the apps):
//   questions/{id}: { text, status: pending|answering|answered|failed, claims: { <brainId>: ms }, ... }
//   answers/{questionId}:{brainId}:{startedAt}: { questionId, brainId, status: streaming|done|failed|superseded,
//       chunks: { c0000: "text", ... }, chunkCount, text, sources: [...], model, ttftMs, retrievalMs, genTokens,
//       tokensPerSec, startedAt, updatedAt, finishedAt }
import type { Ditto, StoreObserver } from '@dittolive/ditto'
import { buildMessages, shouldFlush, streamChat } from './llm.ts'
import { type ManualIndex, selectHits } from './rag/index.ts'

export interface BrainOptions {
  /** [A-Za-z0-9_] only: used as a DQL field name in questions.claims (docs/ditto-notes.md, DQL identifiers). */
  brainId: string
  llmUrl: string
  modelName: string
  flushMs?: number
  flushTokens?: number
  topK?: number
  log?: (msg: string) => void
}

type QuestionDoc = { _id: string; text?: string; status?: string; claims?: Record<string, number> }

/** Deterministic winner among claims: earliest claim time, then smallest brain id (docs/plan.md §4). */
export function claimWinner(claims: Record<string, number> | undefined): string | undefined {
  const entries = Object.entries(claims ?? {}).filter(([, t]) => typeof t === 'number')
  entries.sort(([a, ta], [b, tb]) => ta - tb || (a < b ? -1 : a > b ? 1 : 0))
  return entries[0]?.[0]
}

export const chunkKey = (n: number) => `c${String(n).padStart(4, '0')}`

export function sanitizeBrainId(raw: string): string {
  const id = raw.replace(/[^A-Za-z0-9_]/g, '_')
  return /^[A-Za-z_]/.test(id) ? id : `b_${id}`
}

export class Answerer {
  private observer?: StoreObserver
  private queue: QuestionDoc[] = []
  private inFlight = new Set<string>()
  private handled = new Set<string>()
  private busy = false
  private readonly log: (m: string) => void
  private readonly ditto: Ditto
  private readonly index: ManualIndex
  private readonly o: BrainOptions

  constructor(ditto: Ditto, index: ManualIndex, o: BrainOptions) {
    this.ditto = ditto
    this.index = index
    this.o = o
    this.log = o.log ?? ((m) => console.log(m))
  }

  start() {
    // Pending questions, plus ones still "answering" (e.g. this brain restarted mid-answer).
    this.observer = this.ditto.store.registerObserver<QuestionDoc>(
      "SELECT * FROM questions WHERE status = 'pending' OR status = 'answering' ORDER BY createdAt ASC",
      (result) => {
        for (const item of result.items) {
          const q = item.value as QuestionDoc
          if (this.handled.has(q._id) || this.inFlight.has(q._id) || this.queue.some((x) => x._id === q._id)) continue
          const winner = claimWinner(q.claims)
          if (winner && winner !== this.o.brainId) continue // another brain owns it
          this.queue.push(q)
        }
        void this.pump()
      },
    )
  }

  stop() {
    this.observer?.cancel()
  }

  private async pump() {
    if (this.busy) return
    this.busy = true
    try {
      while (this.queue.length) {
        const q = this.queue.shift()!
        this.inFlight.add(q._id)
        try {
          await this.answer(q)
        } catch (e) {
          this.log(`! failed on question ${q._id}: ${(e as Error).message}`)
          await this.exec("UPDATE questions SET status = 'failed' WHERE _id = :id", { id: q._id }).catch(() => {})
        } finally {
          this.inFlight.delete(q._id)
          this.handled.add(q._id)
        }
      }
    } finally {
      this.busy = false
    }
  }

  private exec(query: string, args: Record<string, unknown>) {
    return this.ditto.store.execute(query, args as never)
  }

  private async stillWinner(questionId: string): Promise<boolean> {
    const r = await this.ditto.store.execute<QuestionDoc>('SELECT * FROM questions WHERE _id = :id', { id: questionId })
    const doc = r.items[0]?.value as QuestionDoc | undefined
    return claimWinner(doc?.claims) === this.o.brainId
  }

  private async answer(q: QuestionDoc) {
    const { brainId } = this.o
    const question = (q.text ?? '').trim()
    if (!question) return
    const t0 = performance.now()
    const startedAt = Date.now()

    // 1. Claim (MAP field: concurrent claims from partitioned brains all survive the merge).
    await this.exec(`UPDATE questions SET claims.${brainId} = :t, status = 'answering' WHERE _id = :id`, {
      t: startedAt,
      id: q._id,
    })
    if (!(await this.stillWinner(q._id))) {
      this.log(`- question ${q._id} claimed by another brain; skipping`)
      return
    }

    // 2. Retrieve.
    const hits = selectHits(await this.index.search(question, this.o.topK ?? 3))
    const retrievalMs = Math.round(performance.now() - t0)
    const sources = hits.map((h, i) => ({
      n: i + 1,
      file: h.chunk.file,
      heading: h.chunk.heading,
      score: Math.round(h.score * 1000) / 1000,
    }))
    const answerId = `${q._id}:${brainId}:${startedAt}`
    await this.exec('INSERT INTO answers DOCUMENTS (:a) ON ID CONFLICT DO NOTHING', {
      a: {
        _id: answerId,
        questionId: q._id,
        brainId,
        status: 'streaming',
        chunks: {},
        chunkCount: 0,
        text: '',
        sources,
        model: this.o.modelName,
        retrievalMs,
        startedAt,
        updatedAt: startedAt,
      },
    })
    this.log(`> "${question}" → ${sources.map((s) => `${s.file}#${s.heading}`).join(' | ')} (${retrievalMs} ms)`)

    // 3. Stream, appending a chunk every flushMs / flushTokens (only the new chunk key syncs: v5 field-level MAP merge).
    let full = ''
    let pending = ''
    let pendingTokens = 0
    let chunkCount = 0
    let lastFlush = performance.now()
    let ttftMs: number | undefined
    let tokens = 0
    let done: { tokensPerSec?: number; genTokens?: number; promptMs?: number } = {}
    const genStart = performance.now()
    const flush = async () => {
      if (!pending) return
      const piece = pending
      pending = ''
      pendingTokens = 0
      lastFlush = performance.now()
      const key = chunkKey(chunkCount++)
      await this.exec(`UPDATE answers SET chunks.${key} = :piece, chunkCount = :n, updatedAt = :t WHERE _id = :id`, {
        piece,
        n: chunkCount,
        t: Date.now(),
        id: answerId,
      })
    }

    for await (const ev of streamChat(this.o.llmUrl, buildMessages(question, hits))) {
      if ('delta' in ev) {
        ttftMs ??= Math.round(performance.now() - t0)
        full += ev.delta
        pending += ev.delta
        pendingTokens++
        tokens++
        if (shouldFlush(pendingTokens, performance.now() - lastFlush, this.o.flushMs, this.o.flushTokens)) {
          await flush()
          if (chunkCount % 8 === 0 && !(await this.stillWinner(q._id))) {
            await this.exec("UPDATE answers SET status = 'superseded' WHERE _id = :id", { id: answerId })
            this.log(`- lost the claim for ${q._id} mid-answer; stopped`)
            return
          }
        }
      } else {
        done = ev.done
      }
    }
    await flush()

    // 4. Finish: full text is authoritative once status = done.
    const genMs = performance.now() - genStart
    const tokensPerSec = done.tokensPerSec ?? (tokens / genMs) * 1000
    await this.exec(
      `UPDATE answers SET text = :text, status = 'done', ttftMs = :ttft, genTokens = :n, tokensPerSec = :tps,
         totalMs = :total, finishedAt = :t, updatedAt = :t WHERE _id = :id`,
      {
        text: full.trim(),
        ttft: ttftMs ?? null,
        n: done.genTokens ?? tokens,
        tps: Math.round(tokensPerSec * 10) / 10,
        total: Math.round(performance.now() - t0),
        t: Date.now(),
        id: answerId,
      },
    )
    await this.exec("UPDATE questions SET status = 'answered' WHERE _id = :id", { id: q._id })
    this.log(
      `✓ answered ${q._id}: ${chunkCount} chunks, ${done.genTokens ?? tokens} tokens, ` +
        `TTFT ${ttftMs} ms, ${tokensPerSec.toFixed(1)} tok/s, total ${Math.round(performance.now() - t0)} ms`,
    )
  }
}
