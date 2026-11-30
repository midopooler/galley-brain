# Streaming answers over the mesh: what we measured

All numbers are from our own demo hardware on 2026-11-30: Raspberry Pi 5 8 GB (Raspberry Pi OS Lite 64-bit), iPhone 15 Pro, Pixel 9a. They describe this demo only and are **not benchmarks** of Ditto or llama.cpp.

## How an answer streams

1. The brain claims the question (`questions.claims.<brainId>`), retrieves manual sections, and inserts an `answers` document with `status: streaming`.
2. As the LLM generates, the brain **appends** one small string per flush as a new key in the `chunks` MAP:
   `UPDATE answers SET chunks.c0007 = :piece, chunkCount = 8 … WHERE _id = :id`.
   With v5's field-level MAP merge, each update only has to carry the new key, not the whole growing answer (docs/ditto-notes.md §5).
3. When generation ends, the brain writes the full `text`, `status: done` and its timings, then marks the question `answered`.
4. Apps render `chunks` in key order while streaming and switch to `text` when done.

**Flush cadence: every 250 ms or 16 tokens, whichever comes first.** On the Pi (about 8.5 tokens/s) the 250 ms timer always fires first, so a 125-token answer became **46 updates (~3 per second)**. That looks live on the phones and is far below the ~20 KB/s Bluetooth budget (each update is a few dozen bytes of text plus overhead). We have only tried 250 ms so far; 150 ms and 500 ms are still to compare (Phase 3).

## End-to-end latency (iPhone 2 hops from the Pi)

Topology: iPhone → Pixel → Pi. The Pi refuses direct links to the iPhone ("simulated range", `/var/lib/galley-brain/topology.json`), so everything is relayed by the Pixel. The phones' own clocks measure from tapping Ask to rendering; the brain measures its own steps. We never subtract timestamps taken on different devices.

| Question | Sections used | Pi: first token | Pi: done | iPhone: first words | iPhone: complete |
| - | - | - | - | - | - |
| A passenger's power bank is smoking | 1 | 3.6 s | 18.0 s (125 tokens) | **3.9 s** | **18.2 s** |
| Where is the AED? | 2 | 5.6 s | 9.7 s (36 tokens) | shown in app | shown in app |
| What do I do in severe turbulence? | 1 | 1.9 s | 6.2 s (36 tokens) | shown in app | shown in app |

The two mesh hops added roughly **0.2 to 0.3 s** on top of the brain's own time. Nearly all of the wait is the Pi reading the prompt and generating.

## What made the Pi faster

| Change | Effect |
| - | - |
| **Q4_0 instead of Q4_K_M** (same Qwen2.5-1.5B-Instruct) | llama.cpp repacks Q4_0 for the Pi 5's ARM dot-product kernels: prompt reading **95.9 vs 51.2 tokens/s** (`llama-bench pp512`), generation unchanged (~9.9 tokens/s). |
| **Send only close-scoring sections** (`selectHits`: the top hit plus any within 0.05) | Shorter prompts (often 1 section instead of 3), and fewer wrong answers (below). |
| `cache_prompt` | The fixed system prompt's processed prompt (KV cache) is reused between questions. |

First answer on the old setup (Q4_K_M, 3 sections): first word **10.1 s** on the iPhone. With both changes: **1.9 to 5.6 s**.

## Answer-quality lessons (small quantized model)

- Asking the model to cite inline as "[1], [2]…" made **Q4_0 loop on citation markers** ("[1] [2] [3] … [82]") until the token limit, and Q4_K_M truncated answers after "[1]". Fix: no inline citations (the apps list the sources under each answer), plus llama.cpp's anti-repetition samplers (`repeat_penalty 1.1`, `dry_multiplier 0.8`).
- "Only answer from the excerpts or refuse" was too strong: Q4_0 refused a question its top excerpt answered. Fix: refuse **only if no excerpt is about the question**, and say that excerpt 1 is the most relevant.
- With three sections always included, "What do I do in severe turbulence?" was answered with **anaphylaxis steps** copied from a weakly related allergy section. Fix: `selectHits`.
- The model restated "seat 14C" as "14D" once. Fix: "Start directly with the answer. Do not restate the question."

Test set used after each change (all correct with the final prompt on Q4_0): power bank smoking, AED location, NFML meaning, first aid kit locations, severe turbulence, nut allergy procedure, and a Wi-Fi password question that must be refused.

## Showing the dashboard on the Pi's own screen

The Pi runs Raspberry Pi OS with desktop, so `brain/kiosk.sh` can show the dashboard full-screen on a monitor plugged into the Pi, with no laptop or network needed. It costs answer speed, because the browser competes with llama.cpp for the 4 CPU cores. Measured 2026-11-30 with the same question each time (nut allergy procedure, 153 tokens, asked from the iPhone):

| Setup | Generation | Answer complete |
| - | - | - |
| No browser on the Pi, llama.cpp 4 threads | 8.4 tok/s | 18.3 s |
| Dashboard on the Pi's screen, first version (glowing path animated at 60 fps, graph rebuilt 4×/s) | 3.6 tok/s | 42.8 s |
| Glow removed | 4.0 tok/s | 38.3 s |
| Graph and feed redrawn only when they change; path animated at 10 fps | 5.9 tok/s | 26.1 s |
| Same dashboard, llama.cpp on **3 threads** | 6.9 tok/s | 28.0 s |
| No browser, llama.cpp on **3 threads** | **9.1 tok/s** | **16.8 s** |

llama.cpp waits for its slowest thread on every token, so on a 4-core Pi anything else that runs (the desktop, the brain, a browser) stalls all four threads. `llama-bench` on the idle Pi (desktop logged in, brain running):

| Threads | Prompt reading (pp256) | Generation (tg64) |
| - | - | - |
| 3 | 82.2 tok/s | **11.0 tok/s** |
| 4 | **100.1 tok/s** | 10.1 tok/s |

Three threads generate faster even with no browser open, at the cost of about 0.6 s more before the first word on a typical 280-token prompt. `setup.sh` now uses `-t 3`. In the brain (table above), 3 threads gave 9.1 tok/s without a browser and 6.9 tok/s with the dashboard on the Pi's screen. So the Pi's own monitor costs about a quarter of the speed; a laptop showing the dashboard costs nothing.

## Thermal note

`llama-bench` pushed the Pi to **76 °C**. A Pi 5 starts throttling at around 80–85 °C, so keep the case fan connected during demos; we'll log temperature during the Phase 3 rehearsal.
