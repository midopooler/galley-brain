#!/usr/bin/env node
// Minimal peer-to-peer notes on Ditto SDK 5.x.
//
//   notes run  [--name N] [--data DIR] [--offline]   live peer: lists notes, prints new ones as they arrive,
//                                                    and reads commands from stdin
//   notes add  "text" [--name N] [--data DIR]        store a note locally and exit (it syncs the next time `run` is up)
//   notes list [--data DIR]                          print the notes in the local store and exit

import { randomUUID } from 'node:crypto'
import { hostname } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { config as loadEnv } from 'dotenv'
import { Authenticator, Ditto, DittoConfig, Logger, init } from '@dittolive/ditto'
import type { PresenceGraph, QueryResult } from '@dittolive/ditto'

// Our own collection name. A Ditto database can be shared by several apps (this one's database also
// carries another app's `notes` collection with a different document shape), so don't use a generic name.
const COLLECTION = 'cli_notes'

// `type`, not `interface`: interfaces aren't assignable to the SDK's DQLQueryArguments.
type Note = { _id: string; body: string; author: string; createdAt: number }

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
loadEnv({ path: path.join(PROJECT_ROOT, '.env'), quiet: true })

const USAGE = `Usage:
  notes run  [--name NAME] [--data DIR] [--offline]   start a live peer (type a line to add a note)
  notes add  "text" [--name NAME] [--data DIR]        add a note to the local store and exit
  notes list [--data DIR]                             print the notes in the local store and exit

Options:
  --name NAME   device name shown to other peers and stored as the note author (default: this computer's hostname)
  --data DIR    where this peer keeps its Ditto database (default: ./ditto-data/local in the project).
                Two peers on one computer need two different directories.
  --offline     don't connect to Ditto Server at all; sync only with nearby peers (LAN / AWDL).
                Needs one earlier online run with the same --data so the login certificate is cached.

Commands inside "notes run":
  <any text>    add a note
  /list         print all notes
  /peers        show connected peers and the transport each link uses
  /quit         stop (Ctrl-C works too)`

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    name: { type: 'string' },
    data: { type: 'string' },
    offline: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
})

const command = positionals[0]
if (opts.help || !command || !['run', 'add', 'list'].includes(command)) {
  console.log(USAGE)
  process.exit(opts.help ? 0 : 1)
}

function requireEnv(name: string): string {
  const v = process.env[name]?.trim()
  if (!v) {
    console.error(`Missing ${name}. Copy .env.example to .env and fill in your Ditto Portal values.`)
    process.exit(1)
  }
  return v
}

const DATABASE_ID = requireEnv('NOTES_DITTO_DATABASE_ID')
const SERVER_URL = requireEnv('NOTES_DITTO_SERVER_URL')
const DEV_TOKEN = requireEnv('NOTES_DITTO_DEV_TOKEN')

const deviceName = (opts.name ?? hostname().split('.')[0]).slice(0, 24) // Ditto truncates names to 24 bytes
// Ditto resolves a *relative* persistenceDirectory under its own root (~/Library/Application Support/ditto on macOS),
// not the current directory, so always hand it an absolute path.
const dataDir = opts.data ? path.resolve(opts.data) : path.join(PROJECT_ROOT, 'ditto-data', 'local')

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour12: false })
// Documents are schema-free: another peer could write any shape, so print defensively.
const text = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v))
const formatNote = (n: Note) => `[${time(n.createdAt)}] ${text(n.author)}: ${text(n.body)}`

async function openDitto(): Promise<Ditto> {
  await init() // loads the native addon on Node
  // One-shot add/list never sign in, so Ditto's "no valid JWT" auth warnings are just noise there.
  Logger.minimumLogLevel = command === 'run' ? 'Warning' : 'Error'
  try {
    return await Ditto.open(
      new DittoConfig({
        databaseID: DATABASE_ID,
        connect: { mode: 'server', url: SERVER_URL },
        persistenceDirectory: dataDir,
      }),
    )
  } catch (err: any) {
    if (err?.code === 'persistenceDirectoryLocked') {
      console.error(`Another notes process is already using ${dataDir}. Type into that one, or pass a different --data.`)
      process.exit(1)
    }
    throw err
  }
}

function makeNote(body: string): Note {
  return { _id: randomUUID(), body, author: deviceName, createdAt: Date.now() }
}

async function saveNote(ditto: Ditto, note: Note) {
  // Client-generated id + DO NOTHING: retrying the same write is harmless.
  await ditto.store.execute(`INSERT INTO ${COLLECTION} DOCUMENTS (:note) ON ID CONFLICT DO NOTHING`, { note })
}

async function listNotes(ditto: Ditto): Promise<Note[]> {
  const result = await ditto.store.execute<Note>(`SELECT * FROM ${COLLECTION} ORDER BY createdAt ASC`)
  return result.items.map((item) => item.value)
}

function printNotes(notes: Note[]) {
  if (notes.length === 0) console.log('(no notes yet)')
  for (const n of notes) console.log(formatNote(n))
}

/** The local peer's direct links, e.g. `B via AccessPoint`, plus whether it is talking to Ditto Server. */
function describeLinks(graph: PresenceGraph): { links: string[]; server: boolean } {
  const me = graph.localPeer
  const names = new Map(graph.remotePeers.map((p) => [p.peerKey, p.deviceName || p.peerKey.slice(0, 8)]))
  const links = me.connections
    .map((c) => {
      const other = c.peer1 === me.peerKey ? c.peer2 : c.peer1
      return `${names.get(other) ?? other.slice(0, 8)} via ${c.connectionType}`
    })
    .sort()
  return { links, server: me.isConnectedToDittoServer }
}

async function runPeer() {
  const ditto = await openDitto()

  // Server mode: the expiration handler performs the login. On a fresh store it fires right away;
  // with a cached certificate it fires only when a refresh is due (about every 3 days).
  await ditto.auth.setExpirationHandler(async (d, secondsLeft) => {
    if (opts.offline) {
      console.log(`! Login certificate needs a refresh (${Math.round(secondsLeft)} s left), but --offline is set. Run once without --offline.`)
      return
    }
    const r = await d.auth.login(DEV_TOKEN, Authenticator.DEVELOPMENT_PROVIDER)
    if (r.error) console.error(`! Login failed (no internet? Ditto will retry): ${r.error.message}`)
    else console.log('* Logged in to Ditto (development mode); certificate cached for offline use')
  })

  if (opts.offline) {
    // No server connection at all: anything that arrives came from a nearby peer.
    ditto.updateTransportConfig((c) => {
      c.connect.websocketURLs.splice(0)
    })
  }
  if (process.platform === 'darwin') {
    // macOS kills a Node process that touches Bluetooth unless its parent app (Terminal, IDE) declares
    // a Bluetooth usage description. LAN and AWDL (Apple peer-to-peer Wi-Fi) don't need that.
    ditto.updateTransportConfig((c) => {
      c.peerToPeer.bluetoothLE.isEnabled = false
    })
  }

  ditto.deviceName = deviceName
  await ditto.presence.setPeerMetadata({ app: 'notes' })

  // Keep notes on the devices: this peer never uploads them to Ditto Server.
  // The setting resets every time Ditto opens, so apply it on every launch, before sync.start().
  await ditto.store.execute('ALTER SYSTEM SET USER_COLLECTION_SYNC_SCOPES = :scopes', {
    scopes: { [COLLECTION]: 'SmallPeersOnly' },
  })

  // Subscription: ask other peers to send me (and let me relay) every note. No ORDER BY / LIMIT here.
  const subscription = ditto.sync.registerSubscription(`SELECT * FROM ${COLLECTION}`)

  // Observer: tells me when my local store changes, whether from my own writes or from sync.
  const seen = new Set<string>()
  const mine = new Set<string>() // ids written by this process, so they aren't reported as "arrived"
  let firstResult = true
  const observer = ditto.store.registerObserver<Note>(
    `SELECT * FROM ${COLLECTION} ORDER BY createdAt ASC`,
    (result: QueryResult<Note>) => {
      const notes = result.items.map((item) => item.value) // copy plain values out of the result
      if (firstResult) {
        firstResult = false
        console.log(`--- ${notes.length} note(s) in the local store ---`)
        printNotes(notes)
        console.log('---')
        notes.forEach((n) => seen.add(n._id))
        return
      }
      for (const n of notes) {
        if (seen.has(n._id)) continue
        seen.add(n._id)
        if (!mine.has(n._id)) console.log(`<< received ${formatNote(n)}`)
      }
    },
  )

  let lastLinks = ''
  let lastServer: boolean | undefined
  const presenceObserver = ditto.presence.observe((graph) => {
    const { links, server } = describeLinks(graph)
    const summary = links.join(', ') || 'none'
    if (summary !== lastLinks) {
      lastLinks = summary
      console.log(`* peers: ${summary}`)
    }
    if (server !== lastServer) {
      lastServer = server
      console.log(`* Ditto Server: ${server ? 'connected (notes are still not uploaded: SmallPeersOnly)' : 'not connected'}`)
    }
  })

  ditto.sync.start()
  console.log(
    `* "${deviceName}" is syncing${opts.offline ? ' OFFLINE (no Ditto Server)' : ''}. Data: ${dataDir}\n` +
      (opts.offline ? "* (Ditto's \"webSocketURLs is empty\" warning is expected with --offline)\n" : '') +
      '* Type a note and press Enter. /list, /peers, /quit',
  )

  let stopping = false
  async function shutdown() {
    if (stopping) return
    stopping = true
    rl.close()
    observer.cancel()
    subscription.cancel()
    presenceObserver.stop()
    ditto.sync.stop()
    Logger.minimumLogLevel = 'Error' // hide Ditto's "system info dropped (sent after shutdown)" warnings
    await ditto.close()
    process.exit(0)
  }

  const rl = createInterface({ input: process.stdin, terminal: false })
  rl.on('line', async (raw) => {
    const line = raw.trim()
    if (!line) return
    try {
      if (line === '/quit') return await shutdown()
      if (line === '/list') return printNotes(await listNotes(ditto))
      if (line === '/peers') {
        const { links, server } = describeLinks(ditto.presence.graph)
        console.log(`* peers: ${links.join(', ') || 'none'}; Ditto Server: ${server ? 'connected' : 'not connected'}`)
        return
      }
      const note = makeNote(line)
      mine.add(note._id) // before the write: the observer may fire before execute() returns
      await saveNote(ditto, note)
      console.log(`>> added ${formatNote(note)}`)
    } catch (err: any) {
      console.error(`! ${err?.message ?? err}`)
    }
  })
  // If stdin closes (e.g. piped input ends) the peer keeps syncing until Ctrl-C / SIGTERM.
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

async function main() {
  if (command === 'run') return runPeer()

  const ditto = await openDitto()
  try {
    if (command === 'add') {
      const body = positionals.slice(1).join(' ').trim()
      if (!body) {
        console.error('Nothing to add. Usage: notes add "text"')
        process.exitCode = 1
        return
      }
      const note = makeNote(body)
      await saveNote(ditto, note)
      console.log(`>> added ${formatNote(note)}`)
      console.log('(stored locally; it syncs to other peers the next time "notes run" is running here)')
    } else {
      printNotes(await listNotes(ditto))
    }
  } finally {
    await ditto.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
