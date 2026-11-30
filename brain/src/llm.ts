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

export const SYSTEM_PROMPT = `You are Galley Brain, the onboard assistant for Aerolume cabin crew.
Answer ONLY from the numbered manual excerpts provided. If they don't contain the answer, say "I can't find that in the crew manuals" and suggest asking the purser.
Be brief and practical: at most 5 short sentences or a short numbered list of steps. Give exact locations and codes when the excerpts have them.
Cite the excerpts you used inline as [1], [2] and so on.`

export function buildMessages(question: string, hits: Hit[]): ChatMessage[] {
  const excerpts = hits
    .map((h, i) => `[${i + 1}] ${h.chunk.file.replace(/\.md$/, '')} › ${h.chunk.heading}\n${h.chunk.body}`)
    .join('\n\n')
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: `Manual excerpts:\n\n${excerpts}\n\nQuestion: ${question}` },
  ]
}

/**
 * Decides when buffered tokens are written to Ditto as one answer chunk (docs/plan.md §3, §6).
 * Flush after `everyMs` since the last write or after `everyTokens` tokens, whichever comes first.
 */
export function shouldFlush(pendingTokens: number, msSinceLastFlush: number, everyMs = 250, everyTokens = 16): boolean {
  return pendingTokens > 0 && (msSinceLastFlush >= everyMs || pendingTokens >= everyTokens)
}
