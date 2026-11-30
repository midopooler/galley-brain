// Mesh dashboard served by the brain: static page + Server-Sent Events with the brain's view of the mesh and
// the live question/answer feed. SSE instead of WebSocket: one-way push is all the page needs, and it keeps the
// brain at zero extra dependencies. Plus two small control endpoints for the demo (simulated range, reset).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'

export interface DashboardOptions {
  port: number
  host?: string
  staticDir: string
  /** Full state for a newly connected page. */
  snapshot: () => unknown
  /** Peer names the brain refuses to link to directly (simulated range). */
  setDenyPeers: (names: string[]) => Promise<void> | void
  /** Deletes demo documents across the mesh; returns counts. */
  resetDemoData: () => Promise<Record<string, number>>
  log?: (m: string) => void
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
}

export class Dashboard {
  private clients = new Set<ServerResponse>()
  private readonly o: DashboardOptions

  constructor(o: DashboardOptions) {
    this.o = o
  }

  start() {
    const server = createServer((req, res) => void this.route(req, res).catch((e) => this.fail(res, 500, (e as Error).message)))
    server.listen(this.o.port, this.o.host ?? '0.0.0.0', () => this.o.log?.(`dashboard on http://${this.o.host ?? '0.0.0.0'}:${this.o.port}`))
    // Keep proxies and browsers from timing out idle event streams.
    setInterval(() => this.broadcastRaw(': ping\n\n'), 15_000).unref()
    return server
  }

  /** Pushes one named event to every open page. */
  publish(event: string, data: unknown) {
    this.broadcastRaw(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }

  private broadcastRaw(chunk: string) {
    for (const c of this.clients) c.write(chunk)
  }

  private async route(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://x')
    if (req.method === 'GET' && url.pathname === '/events') return this.events(req, res)
    if (req.method === 'GET' && url.pathname === '/api/state') return this.json(res, 200, this.o.snapshot())
    if (req.method === 'POST' && url.pathname === '/api/range') {
      const body = (await readJson(req)) as { denyPeers?: unknown }
      const names = Array.isArray(body.denyPeers) ? body.denyPeers.filter((x): x is string => typeof x === 'string') : null
      if (!names) return this.fail(res, 400, 'denyPeers must be an array of peer names')
      await this.o.setDenyPeers(names)
      return this.json(res, 200, { denyPeers: names })
    }
    if (req.method === 'POST' && url.pathname === '/api/reset') {
      const body = (await readJson(req)) as { confirm?: string }
      if (body.confirm !== 'RESET') return this.fail(res, 400, 'send {"confirm":"RESET"} to delete demo data')
      return this.json(res, 200, await this.o.resetDemoData())
    }
    if (req.method === 'GET') return this.static(url.pathname, res)
    return this.fail(res, 405, 'method not allowed')
  }

  private events(req: IncomingMessage, res: ServerResponse) {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
    res.write(`event: state\ndata: ${JSON.stringify(this.o.snapshot())}\n\n`)
    this.clients.add(res)
    req.on('close', () => this.clients.delete(res))
  }

  private static(pathname: string, res: ServerResponse) {
    const rel = normalize(pathname === '/' ? '/index.html' : pathname).replace(/^(\.\.[/\\])+/, '')
    const file = join(this.o.staticDir, rel)
    if (!file.startsWith(this.o.staticDir) || !existsSync(file)) return this.fail(res, 404, 'not found')
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' })
    res.end(readFileSync(file))
  }

  private json(res: ServerResponse, status: number, body: unknown) {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  }

  private fail(res: ServerResponse, status: number, message: string) {
    if (!res.headersSent) this.json(res, status, { error: message })
  }
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > 10_000) throw new Error('body too large')
  }
  try {
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}
