// Opens a Ditto 5.2 instance for Galley Brain. Every call here traces to docs/ditto-notes.md:
//   init/open/auth/license  §3, §4    sync scopes + subscriptions  §6
//   presence metadata       §7        transports                   §8
import { Authenticator, Ditto, DittoConfig, Logger, init } from '@dittolive/ditto'
import type { GalleyConfig } from './config.ts'

/** Collections every Galley Brain peer subscribes to. All peers must subscribe so they can relay (multi-hop rule, §6). */
export const COLLECTIONS = ['notes', 'questions', 'answers'] as const

export type Role = 'crew' | 'brain' | 'probe'

/** Peer metadata is sent in every handshake, so keys are 1 letter (§7). */
export interface PeerMeta {
  r: Role
  n: string
  z?: string
  p: 'android' | 'ios' | 'node'
}

export interface OpenOptions {
  cfg: GalleyConfig
  deviceName: string
  meta: PeerMeta
  persistenceDirectory: string
  logLevel?: 'Error' | 'Warning' | 'Info' | 'Debug'
  /** Which peer-to-peer transports to enable. Default: all that the platform supports (§8). */
  transports?: { ble: boolean; lan: boolean; awdl: boolean }
  /**
   * Don't connect to Ditto Server even if this machine is online, so the peer behaves like a
   * device in airplane mode (needs a cached certificate from an earlier online run in server mode).
   * Docs: emptying connect.websocketURLs disables Ditto Server sync (Customizing Transports, §8).
   */
  offline?: boolean
  /**
   * "Simulated range" for table-top demos: refuse direct links to peers whose metadata name (n) is in this
   * set, so traffic has to hop through other devices. The set is read on every connection request, so callers
   * can change it live (see SimulatedRange). Uses presence.connectionRequestHandler, which Ditto calls for
   * inbound and outbound connections (docs/ditto-notes.md §7).
   */
  denyPeerNames?: Set<string>
}

/**
 * Live "simulated range": names of peers this node refuses to link to directly. After changing the set, call
 * `dropLinks()` so existing connections are re-made and pass through the handler again.
 */
export class SimulatedRange {
  readonly deny = new Set<string>()
  private readonly ditto: Ditto
  private readonly transports: { ble: boolean; lan: boolean; awdl: boolean }

  constructor(ditto: Ditto, transports: { ble: boolean; lan: boolean; awdl: boolean }) {
    this.ditto = ditto
    this.transports = transports
  }

  set(names: string[]): boolean {
    const next = names.map((n) => n.trim().toLowerCase()).filter(Boolean).sort()
    const same = next.length === this.deny.size && next.every((n) => this.deny.has(n))
    if (same) return false
    this.deny.clear()
    for (const n of next) this.deny.add(n)
    return true
  }

  /** Turns P2P transports off for a moment so every link is renegotiated under the new rules. */
  async dropLinks(pauseMs = 1500) {
    this.ditto.updateTransportConfig((c) => {
      c.peerToPeer.bluetoothLE.isEnabled = false
      c.peerToPeer.lan.isEnabled = false
      c.peerToPeer.awdl.isEnabled = false
    })
    await new Promise((r) => setTimeout(r, pauseMs))
    const t = this.transports
    this.ditto.updateTransportConfig((c) => {
      c.peerToPeer.bluetoothLE.isEnabled = t.ble
      c.peerToPeer.lan.isEnabled = t.lan
      c.peerToPeer.awdl.isEnabled = t.awdl
    })
  }
}

export async function openDitto(o: OpenOptions): Promise<Ditto> {
  await init()
  Logger.minimumLogLevel = o.logLevel ?? 'Warning'

  const connect =
    o.cfg.mode === 'server'
      ? ({ mode: 'server', url: o.cfg.serverUrl } as const)
      : ({ mode: 'smallPeersOnly', privateKey: o.cfg.sharedKey } as const)
  const ditto = await Ditto.open(
    new DittoConfig({ databaseID: o.cfg.databaseId, connect, persistenceDirectory: o.persistenceDirectory }),
  )

  if (o.cfg.mode === 'server') {
    // Required before sync.start() in server mode; first call happens immediately on a fresh store (§3).
    await ditto.auth.setExpirationHandler(async (d) => {
      const r = await d.auth.login(o.cfg.developmentToken, Authenticator.DEVELOPMENT_PROVIDER)
      if (r.error) console.error(`[ditto] login failed: ${r.error.message}`)
    })
  } else {
    ditto.setOfflineOnlyLicenseToken(o.cfg.offlineLicenseToken)
  }

  ditto.deviceName = o.deviceName
  await ditto.presence.setPeerMetadata({ ...o.meta })

  if (o.transports) {
    const t = o.transports
    ditto.updateTransportConfig((c) => {
      c.peerToPeer.bluetoothLE.isEnabled = t.ble
      c.peerToPeer.lan.isEnabled = t.lan
      c.peerToPeer.awdl.isEnabled = t.awdl
    })
  }
  const deny = o.denyPeerNames
  if (deny) {
    // Must always answer, or connections stall (docs: Limiting Connections).
    ditto.presence.connectionRequestHandler = async (req) => {
      const name = String((req.peerMetadata as Record<string, unknown>)?.n ?? '').toLowerCase()
      return deny.has(name) ? 'deny' : 'allow'
    }
  }
  if (o.offline) {
    ditto.updateTransportConfig((c) => {
      c.connect.websocketURLs.splice(0)
    })
  }

  // Must run before sync.start() and on every launch: scopes reset when Ditto closes (§6).
  if (o.cfg.meshOnly) {
    const syncScopes = Object.fromEntries(COLLECTIONS.map((c) => [c, 'SmallPeersOnly']))
    await ditto.store.execute('ALTER SYSTEM SET USER_COLLECTION_SYNC_SCOPES = :syncScopes', { syncScopes })
  }
  for (const c of COLLECTIONS) ditto.sync.registerSubscription(`SELECT * FROM ${c}`)

  ditto.sync.start()
  return ditto
}

export type Author = {
  name: string
  deviceName: string
  platform: PeerMeta['p']
}

export type Note = {
  _id: string
  body: string
  kind: 'incident' | 'handover' | 'info'
  zone: string
  createdAt: number
  author: Author
}

export type Question = {
  _id: string
  text: string
  zone: string
  seat: string
  createdAt: number
  status: 'pending' | 'answering' | 'answered' | 'failed'
  askedBy: Author
  claims: Record<string, number>
}

export async function insertNote(ditto: Ditto, n: Omit<Note, '_id' | 'createdAt'>): Promise<Note> {
  const note: Note = { _id: crypto.randomUUID(), createdAt: Date.now(), ...n }
  await ditto.store.execute('INSERT INTO notes DOCUMENTS (:note) ON ID CONFLICT DO NOTHING', { note })
  return note
}

export async function insertQuestion(
  ditto: Ditto,
  q: Pick<Question, 'text' | 'zone' | 'seat' | 'askedBy'>,
): Promise<Question> {
  const question: Question = { _id: crypto.randomUUID(), createdAt: Date.now(), status: 'pending', claims: {}, ...q }
  await ditto.store.execute('INSERT INTO questions DOCUMENTS (:question) ON ID CONFLICT DO NOTHING', { question })
  return question
}
