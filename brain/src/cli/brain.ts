// Galley Brain: the onboard node. Joins the Ditto mesh as role "brain", indexes manuals/*.md, and answers
// questions with streamed, cited answers from a local llama.cpp server.
// Usage: npm run brain -- [--id pi_galley_1] [--name "Galley Brain"] [--transports ble,lan] [--deny-peer NAME] [--offline] [--dashboard-port 8787]
import { mkdirSync, readFileSync, watchFile, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { Ditto } from '@dittolive/ditto'
import { Answerer, sanitizeBrainId } from '../answerer.ts'
import { loadConfig } from '../config.ts'
import { COLLECTIONS, SimulatedRange, openDitto } from '../ditto.ts'
import { Dashboard } from '../dashboard/server.ts'
import { ManualIndex } from '../rag/index.ts'
import { llamaEmbedder, waitForServer } from '../rag/embed.ts'
import { TRANSPORT_LABEL, buildMesh, type GraphLike, type MeshView } from '../mesh/topology.ts'

const { values: args } = parseArgs({
  options: {
    id: { type: 'string', default: process.env.BRAIN_ID ?? 'pi_galley_1' },
    name: { type: 'string', default: 'Galley Brain' },
    zone: { type: 'string', default: 'fwd-galley' },
    transports: { type: 'string', default: 'ble,lan,awdl' },
    'deny-peer': { type: 'string', multiple: true, default: [] },
    offline: { type: 'boolean', default: false },
    'llm-url': { type: 'string', default: process.env.LLM_URL ?? 'http://127.0.0.1:8080' },
    'embed-url': { type: 'string', default: process.env.EMBED_URL ?? 'http://127.0.0.1:8081' },
    model: { type: 'string', default: process.env.LLM_MODEL ?? 'qwen2.5-1.5b-instruct-q4_k_m' },
    'flush-ms': { type: 'string', default: process.env.FLUSH_MS ?? '250' },
    'flush-tokens': { type: 'string', default: process.env.FLUSH_TOKENS ?? '16' },
    data: { type: 'string' },
    'dashboard-port': { type: 'string', default: process.env.DASHBOARD_PORT ?? '8787' },
    verbose: { type: 'boolean', default: false },
  },
})

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '..', '..', '..')
const dataDir = args.data ?? process.env.GALLEY_DATA_DIR ?? join(repoRoot, 'brain', 'data')
mkdirSync(dataDir, { recursive: true })
const ts = () => new Date().toTimeString().slice(0, 8)
const log = (m: string) => console.log(`[${ts()}] ${m}`)
const brainId = sanitizeBrainId(args.id!)
const wanted = new Set(args.transports!.split(',').map((s) => s.trim().toLowerCase()))

// 1. Models must be up before we join the mesh, so the brain never advertises itself without being able to answer.
log(`waiting for llama.cpp servers (chat ${args['llm-url']}, embeddings ${args['embed-url']})…`)
await waitForServer(args['embed-url']!, 'embedding server')
await waitForServer(args['llm-url']!, 'chat server')

const t0 = performance.now()
const { index, embedded } = await ManualIndex.build({
  manualsDir: process.env.MANUALS_DIR ?? join(repoRoot, 'manuals'),
  embedder: llamaEmbedder(args['embed-url']!),
  cachePath: join(dataDir, 'index-cache.json'),
  modelId: 'bge-small-en-v1.5-q8_0',
})
log(`indexed ${index.chunks.length} manual sections (${embedded} newly embedded) in ${Math.round(performance.now() - t0)} ms`)

// 2. Join the mesh.
const transports = { ble: wanted.has('ble'), lan: wanted.has('lan'), awdl: wanted.has('awdl') }
const denySet = new Set<string>()
const ditto = await openDitto({
  cfg: loadConfig(),
  deviceName: args.name!,
  meta: { r: 'brain', n: args.name!, z: args.zone, p: 'node' },
  persistenceDirectory: join(dataDir, `ditto-${brainId}`),
  logLevel: args.verbose ? 'Debug' : 'Warning',
  transports,
  offline: args.offline,
  denyPeerNames: denySet,
})
log(`joined mesh as "${args.name}" (${brainId}) · Ditto ${Ditto.VERSION} · transports ${[...wanted].join('+')}${args.offline ? ' · offline' : ''}`)

// "Simulated range": peers named in --deny-peer or in <data>/topology.json {"denyPeers": [...]} can't link
// to the brain directly. The file is watched, so the table-top topology can change live without a restart.
const range = new SimulatedRange(ditto, transports)
const topologyFile = join(dataDir, 'topology.json')
let onRangeChanged = () => {}
const applyRange = async (why: string) => {
  let fromFile: string[] = []
  try {
    fromFile = (JSON.parse(readFileSync(topologyFile, 'utf8')).denyPeers ?? []) as string[]
  } catch {
    /* no file or invalid JSON: no extra rules */
  }
  if (!range.set([...args['deny-peer']!, ...fromFile])) return
  for (const n of [...denySet]) denySet.delete(n)
  for (const n of range.deny) denySet.add(n)
  log(`simulated range (${why}): ${range.deny.size ? `refusing direct links to ${[...range.deny].join(', ')}` : 'off'}; re-making links`)
  onRangeChanged()
  await range.dropLinks()
}
await applyRange('startup')
watchFile(topologyFile, { interval: 1000 }, () => void applyRange(`${topologyFile} changed`))

// Dashboard (dashboard/ in the repo, served on --dashboard-port). Everything it shows comes from this process.
const startedAt = Date.now()
let meshView: MeshView | undefined
let feed: { questions: unknown[]; answers: unknown[] } = { questions: [], answers: [] }
const piTemp = () => {
  try {
    return Number(readFileSync('/sys/class/thermal/thermal_zone0/temp', 'utf8')) / 1000
  } catch {
    return null // not a Pi
  }
}
const status = () => ({
  brainId,
  name: args.name,
  model: args.model,
  dittoVersion: Ditto.VERSION,
  transports: [...wanted],
  offline: args.offline,
  uptimeSec: Math.round((Date.now() - startedAt) / 1000),
  tempC: piTemp(),
  denyPeers: [...range.deny],
})
const dashboard = new Dashboard({
  port: Number(args['dashboard-port']),
  staticDir: join(repoRoot, 'dashboard'),
  snapshot: () => ({ status: status(), mesh: meshView, feed }),
  setDenyPeers: (names) => {
    // Persist (survives restarts) and apply now rather than waiting for the file watcher's next poll.
    writeFileSync(topologyFile, JSON.stringify({ denyPeers: names }, null, 2))
    void applyRange('dashboard')
  },
  resetDemoData: async () => {
    // DELETE leaves tombstones that sync, so every connected device drops these documents too.
    const counts: Record<string, number> = {}
    for (const c of COLLECTIONS) counts[c] = (await ditto.store.execute(`DELETE FROM ${c}`)).mutatedDocumentIDsV2().length
    log(`demo data reset from the dashboard: ${JSON.stringify(counts)}`)
    return counts
  },
  log,
})
dashboard.start()
onRangeChanged = () => dashboard.publish('status', status())
setInterval(() => dashboard.publish('status', status()), 5000).unref()

let lastSig = ''
const presence = ditto.presence.observe((graph) => {
  const v = buildMesh(graph as unknown as GraphLike)
  meshView = v
  dashboard.publish('mesh', v)
  const sig = v.peers.map((p) => `${p.name}:${p.hops}:${p.direct.join('+')}`).join(',')
  if (sig === lastSig) return
  lastSig = sig
  log(`mesh: ${v.peers.length ? v.peers.map((p) => `${p.name} ${p.hops === 1 ? p.direct.map((t) => TRANSPORT_LABEL[t] ?? t).join('+') : p.hops === null ? 'no path' : `${p.hops} hops`}`).join(' · ') : 'no peers yet'}`)
})

// Live Q&A feed for the dashboard, throttled to 4 pushes per second while answers stream.
let feedTimer: NodeJS.Timeout | undefined
const pushFeed = () => {
  if (feedTimer) return
  feedTimer = setTimeout(() => {
    feedTimer = undefined
    dashboard.publish('feed', feed)
  }, 250)
}
const questionsFeed = ditto.store.registerObserver('SELECT * FROM questions ORDER BY createdAt DESC LIMIT 12', (r) => {
  feed = { ...feed, questions: r.items.map((i) => i.value) }
  pushFeed()
})
const answersFeed = ditto.store.registerObserver('SELECT * FROM answers ORDER BY startedAt DESC LIMIT 12', (r) => {
  feed = { ...feed, answers: r.items.map((i) => i.value) }
  pushFeed()
})

// 3. Answer questions.
const answerer = new Answerer(ditto, index, {
  brainId,
  llmUrl: args['llm-url']!,
  modelName: args.model!,
  flushMs: Number(args['flush-ms']),
  flushTokens: Number(args['flush-tokens']),
  log,
})
answerer.start()
log('ready: answering questions from the mesh')

const shutdown = async () => {
  log('shutting down')
  answerer.stop()
  presence.stop()
  questionsFeed.cancel()
  answersFeed.cancel()
  ditto.sync.stop()
  await ditto.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
