// Loads Galley Brain config from the repo-root `.env` (or the process environment).
// Keys use the GALLEY_DITTO_ prefix because Ditto's core treats any DITTO_* env var
// as one of its own system parameters (docs/ditto-notes.md §15 #8).
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export type ConnectMode = 'server' | 'smallPeersOnly'

export interface GalleyConfig {
  databaseId: string
  mode: ConnectMode
  serverUrl: string
  developmentToken: string
  offlineLicenseToken: string
  sharedKey: string
  /** Keep app collections off Ditto Server (USER_COLLECTION_SYNC_SCOPES = SmallPeersOnly). */
  meshOnly: boolean
}

/** Parses simple KEY=VALUE lines; ignores blanks and # comments. */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '')
  }
  return out
}

export function findRepoEnv(start = dirname(fileURLToPath(import.meta.url))): string | undefined {
  let dir = resolve(start)
  for (;;) {
    const candidate = join(dir, '.env')
    if (existsSync(candidate)) return candidate
    const parent = dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

export function loadConfig(env: Record<string, string | undefined> = process.env): GalleyConfig {
  const path = findRepoEnv()
  const file = path ? parseEnv(readFileSync(path, 'utf8')) : {}
  const get = (k: string) => (env[k] ?? file[k] ?? '').trim()

  const mode = (get('GALLEY_DITTO_CONNECT_MODE') || 'server') as ConnectMode
  if (mode !== 'server' && mode !== 'smallPeersOnly') {
    throw new Error(`GALLEY_DITTO_CONNECT_MODE must be "server" or "smallPeersOnly", got "${mode}"`)
  }
  const cfg: GalleyConfig = {
    databaseId: get('GALLEY_DITTO_DATABASE_ID'),
    mode,
    serverUrl: get('GALLEY_DITTO_SERVER_URL'),
    developmentToken: get('GALLEY_DITTO_DEVELOPMENT_TOKEN'),
    offlineLicenseToken: get('GALLEY_DITTO_OFFLINE_LICENSE_TOKEN'),
    sharedKey: get('GALLEY_DITTO_SHARED_KEY'),
    meshOnly: (get('GALLEY_MESH_ONLY') || 'true').toLowerCase() !== 'false',
  }
  const missing: string[] = []
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cfg.databaseId)) missing.push('GALLEY_DITTO_DATABASE_ID (UUID)')
  if (mode === 'server') {
    if (!cfg.serverUrl.startsWith('https://')) missing.push('GALLEY_DITTO_SERVER_URL (https://…)')
    if (!cfg.developmentToken) missing.push('GALLEY_DITTO_DEVELOPMENT_TOKEN')
  } else {
    if (!cfg.offlineLicenseToken) missing.push('GALLEY_DITTO_OFFLINE_LICENSE_TOKEN')
    if (!cfg.sharedKey) missing.push('GALLEY_DITTO_SHARED_KEY')
  }
  if (missing.length) throw new Error(`Missing/invalid config in ${path ?? '.env (not found)'}: ${missing.join(', ')}`)
  return cfg
}
