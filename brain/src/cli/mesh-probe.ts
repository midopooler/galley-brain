// Mesh probe: joins the Galley Brain mesh from a laptop or the Pi, prints peers/transports,
// tails notes and questions, and lets you post notes/questions from the terminal.
// Usage: npm run probe -- [--name "Mac probe"] [--zone galley] [--transports ble,lan,awdl] [--offline] [--verbose]
import { Ditto } from '@dittolive/ditto'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { loadConfig } from '../config.ts'
import { insertNote, insertQuestion, openDitto, type Note, type Question } from '../ditto.ts'
import { TRANSPORT_LABEL, buildMesh, type GraphLike, type MeshView } from '../mesh/topology.ts'

const { values: args } = parseArgs({
  options: {
    name: { type: 'string', default: 'Mesh probe' },
    zone: { type: 'string', default: 'galley' },
    // Comma list of peer-to-peer transports to enable: ble, lan, awdl (macOS only). Default: all.
    transports: { type: 'string', default: 'ble,lan,awdl' },
    // Act like a device in airplane mode: never talk to Ditto Server (needs an earlier online sign-in).
    offline: { type: 'boolean', default: false },
    verbose: { type: 'boolean', default: false },
  },
})
const wanted = new Set(args.transports!.split(',').map((s) => s.trim().toLowerCase()))

const cfg = loadConfig()
const here = dirname(fileURLToPath(import.meta.url))
const slug = args.name!.toLowerCase().replace(/[^a-z0-9]+/g, '-')
const persistenceDirectory = join(here, '..', '..', 'data', `probe-${slug}`)
mkdirSync(persistenceDirectory, { recursive: true })

const ts = () => new Date().toTimeString().slice(0, 8)
const log = (msg: string) => console.log(`[${ts()}] ${msg}`)
const short = (k: string) => (k.length > 10 ? `${k.slice(0, 6)}…${k.slice(-3)}` : k)

const ditto = await openDitto({
  cfg,
  deviceName: args.name!,
  meta: { r: 'probe', n: args.name!, z: args.zone, p: 'node' },
  persistenceDirectory,
  logLevel: args.verbose ? 'Debug' : 'Warning',
  transports: { ble: wanted.has('ble'), lan: wanted.has('lan'), awdl: wanted.has('awdl') },
  offline: args.offline,
})

const me = { name: args.name!, deviceName: ditto.deviceName, platform: 'node' as const }
console.log(`Galley Brain mesh probe · Ditto SDK ${Ditto.VERSION}`)
console.log(`Database ${short(cfg.databaseId)} · mode ${cfg.mode} · mesh-only ${cfg.meshOnly ? 'ON' : 'OFF (cloud relay allowed)'}`)
console.log(`Device "${ditto.deviceName}" · store ${persistenceDirectory}`)
console.log('Commands: note <text> | ask <text> | peers | notes | quit\n')

// --- Presence ---------------------------------------------------------------
let lastView: MeshView | undefined
function printPeers(v: MeshView) {
  const auth = cfg.mode === 'server' ? ` · authenticated ${ditto.auth.status.isAuthenticated}` : ''
  console.log(`  me: ${v.local.name} (${short(v.local.peerKey)})${auth} · Ditto Server ${v.local.connectedToServer ? 'connected' : 'not connected'}`)
  if (!v.peers.length) console.log('  (no other peers yet)')
  for (const p of v.peers) {
    const path =
      p.hops === null ? 'no path' : p.hops === 1 ? p.direct.map((t) => TRANSPORT_LABEL[t] ?? t).join(' + ') : `${p.hops} hops via ${v.peers.find((x) => x.peerKey === p.via)?.name ?? short(p.via ?? '')}`
    console.log(`  ${p.name.padEnd(18)} ${`${p.role}/${p.os}`.padEnd(16)} ${path.padEnd(28)} ${p.connectedToServer ? 'online (Ditto Server)' : 'offline'}`)
  }
}
let presenceTimer: NodeJS.Timeout | undefined
const presence = ditto.presence.observe((graph) => {
  clearTimeout(presenceTimer)
  presenceTimer = setTimeout(() => {
    const v = buildMesh(graph as unknown as GraphLike)
    const sig = JSON.stringify([v.peers.map((p) => [p.peerKey, p.hops, p.direct]), v.local.connectedToServer])
    if (sig === JSON.stringify(lastView && [lastView.peers.map((p) => [p.peerKey, p.hops, p.direct]), lastView.local.connectedToServer])) return
    lastView = v
    log(`mesh changed: ${v.peers.length} other peer(s)`)
    printPeers(v)
  }, 400)
})

// --- Data -------------------------------------------------------------------
const seenNotes = new Set<string>()
let notesPrimed = false
const notesObserver = ditto.store.registerObserver<Note>('SELECT * FROM notes ORDER BY createdAt DESC LIMIT 50', (result) => {
  const items = result.items.map((i) => i.value as Note)
  for (const n of [...items].reverse()) {
    if (seenNotes.has(n._id)) continue
    seenNotes.add(n._id)
    if (notesPrimed) log(`+ note from ${n.author?.name ?? '?'} (${n.author?.platform ?? '?'}) [${n.zone}]: ${n.body}`)
  }
  if (!notesPrimed) log(`${items.length} note(s) in local store`)
  notesPrimed = true
})

const seenQuestions = new Map<string, string>()
const questionsObserver = ditto.store.registerObserver<Question>('SELECT * FROM questions ORDER BY createdAt DESC LIMIT 50', (result) => {
  for (const q of result.items.map((i) => i.value as Question).reverse()) {
    const prev = seenQuestions.get(q._id)
    if (prev === q.status) continue
    seenQuestions.set(q._id, q.status)
    log(`${prev ? '~' : '?'} question from ${q.askedBy?.name ?? '?'}: "${q.text}" → ${q.status}`)
  }
})

// --- REPL -------------------------------------------------------------------
const rl = createInterface({ input: process.stdin })
rl.on('line', async (line) => {
  const [cmd, ...rest] = line.trim().split(' ')
  const text = rest.join(' ').trim()
  try {
    if (cmd === 'note' && text) await insertNote(ditto, { body: text, kind: 'info', zone: args.zone!, author: me })
    else if (cmd === 'ask' && text) await insertQuestion(ditto, { text, zone: args.zone!, seat: '', askedBy: me })
    else if (cmd === 'peers') lastView ? printPeers(lastView) : console.log('  (no presence yet)')
    else if (cmd === 'notes') {
      const r = await ditto.store.execute<Note>('SELECT * FROM notes ORDER BY createdAt DESC LIMIT 10')
      for (const n of r.items.map((i) => i.value)) console.log(`  ${new Date(n.createdAt).toTimeString().slice(0, 5)} ${n.author?.name}: ${n.body}`)
    } else if (cmd === 'quit') await shutdown()
    else if (cmd) console.log('Commands: note <text> | ask <text> | peers | notes | quit')
  } catch (e) {
    console.error('error:', (e as Error).message)
  }
})

async function shutdown() {
  presence.stop()
  notesObserver.cancel()
  questionsObserver.cancel()
  ditto.sync.stop()
  await ditto.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
