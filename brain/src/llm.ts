// Streaming chat completions from a local llama.cpp server (OpenAI-compatible /v1/chat/completions, SSE).
import type { Hit } from './rag/index.ts'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface StreamDone {
  /** llama.cpp's own timings when the server sends them (last SSE chunk), else undefined. */
  promptTokens?: number
  promptMs?: number
  genTokens?: number
  genMs?: number
  tokensPerSec?: number
}

export type StreamEvent = { delta: string } | { done: StreamDone }

/** Parses one SSE `data:` payload from llama-server into zero or more events. Pure, for tests. */
export function parseSseData(data: string): StreamEvent[] {
  if (data === '[DONE]') return []
  const json = JSON.parse(data) as {
    choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[]
    timings?: { prompt_n?: number; prompt_ms?: number; predicted_n?: number; predicted_ms?: number; predicted_per_second?: number }
  }
  const out: StreamEvent[] = []
  const delta = json.choices?.[0]?.delta?.content
  if (delta) out.push({ delta })
  if (json.choices?.[0]?.finish_reason || json.timings) {
    const t = json.timings
    if (t || json.choices?.[0]?.finish_reason)
      out.push({
        done: {
          promptTokens: t?.prompt_n,
          promptMs: t?.prompt_ms,
          genTokens: t?.predicted_n,
          genMs: t?.predicted_ms,
          tokensPerSec: t?.predicted_per_second,
        },
      })
  }
  return out
}

export async function* streamChat(
  baseUrl: string,
  messages: ChatMessage[],
  opts: { maxTokens?: number; temperature?: number; signal?: AbortSignal } = {},
): AsyncGenerator<StreamEvent> {
  const res = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      messages,
      stream: true,
      temperature: opts.temperature ?? 0.2,
      max_tokens: opts.maxTokens ?? 320,
      // Guards against small-model repetition loops (llama.cpp samplers).
      repeat_penalty: 1.1,
      repeat_last_n: 128,
      dry_multiplier: 0.8,
      cache_prompt: true, // reuse the KV cache for the shared system prompt prefix
      timings_per_token: false,
    }),
    signal: opts.signal,
  })
  if (!res.ok || !res.body) throw new Error(`chat HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const decoder = new TextDecoder()
  let buf = ''
  let sawDone = false
  for await (const part of res.body) {
    buf += decoder.decode(part as Uint8Array, { stream: true })
    let nl: number
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim()
      buf = buf.slice(nl + 1)
      if (!line.startsWith('data:')) continue
      for (const ev of parseSseData(line.slice(5).trim())) {
        if ('done' in ev) {
          if (sawDone && !ev.done.genTokens) continue
          sawDone = true
        }
        yield ev
      }
    }
  }
}

// No inline [n] citations: the apps list the cited sections under every answer, and asking a small quantized
// model to emit "[1], [2]…" made it loop on markers (measured: Qwen2.5-1.5B Q4_0, see docs/streaming.md).
export const SYSTEM_PROMPT = `You are Galley Brain, the onboard assistant for Aerolume cabin crew.
You answer a crew member's question using the crew manual excerpts that come with it. Excerpt 1 is the most relevant.
If an excerpt gives steps for the situation, list those steps in order as a numbered list. Otherwise answer in one to three short sentences.
Copy exact locations, stowage numbers and codes from the excerpts. Do not add anything that is not in the excerpts.
Start directly with the answer. Do not restate the question.
Only if none of the excerpts is about the question, reply: "I can't find that in the crew manuals. Ask the purser."`

export function buildMessages(question: string, hits: Hit[]): ChatMessage[] {
  const excerpts = hits
    .map((h, i) => `Excerpt ${i + 1}: ${h.chunk.heading} (${h.chunk.file.replace(/\.md$/, '')})\n${h.chunk.body}`)
    .join('\n\n')
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: `Question: ${question}\n\nManual excerpts:\n\n${excerpts}\n\nAnswer the question: ${question}` },
  ]
}

/**
 * Decides when buffered tokens are written to Ditto as one answer chunk (docs/plan.md §3, §6).
 * Flush after `everyMs` since the last write or after `everyTokens` tokens, whichever comes first.
 */
export function shouldFlush(pendingTokens: number, msSinceLastFlush: number, everyMs = 250, everyTokens = 16): boolean {
  return pendingTokens > 0 && (msSinceLastFlush >= everyMs || pendingTokens >= everyTokens)
}
