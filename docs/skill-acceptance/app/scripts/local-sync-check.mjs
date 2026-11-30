#!/usr/bin/env node
// Two-peer check on ONE computer: starts two `notes run` processes with separate databases,
// adds a note on each, and waits until the other process prints it as received.
//
//   npm run build && npm run check:local               # first time: online, so each peer logs in once
//   npm run check:local -- --offline                   # then: no Ditto Server connection at all
//
// Exit code 0 = both notes crossed; 1 = something timed out.

import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const offline = process.argv.includes('--offline')
const TIMEOUT_MS = 90_000

const stripAnsi = (s) => s.replace(/\x1b\[[0-9;]*m/g, '')
const started = Date.now()
const stamp = () => `+${((Date.now() - started) / 1000).toFixed(1)}s`

function startPeer(label, name) {
  const args = [path.join(ROOT, 'dist', 'notes.js'), 'run', '--name', name, '--data', path.join(ROOT, 'ditto-data', name)]
  if (offline) args.push('--offline')
  const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] })
  const peer = { label, name, child, lines: [], waiters: [] }
  const onData = (buf) => {
    for (const raw of stripAnsi(buf.toString()).split('\n')) {
      const line = raw.trimEnd()
      if (!line) continue
      console.log(`${stamp().padStart(7)} [${label}] ${line}`)
      peer.lines.push(line)
      peer.waiters = peer.waiters.filter((w) => !(w.test(line) && (w.resolve(line), true)))
    }
  }
  child.stdout.on('data', onData)
  child.stderr.on('data', onData)
  child.on('exit', (code) => console.log(`${stamp().padStart(7)} [${label}] process exited (${code})`))
  return peer
}

function waitFor(peer, test, what) {
  const hit = peer.lines.find(test)
  if (hit) return Promise.resolve(hit)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`[${peer.label}] timed out waiting for ${what}`)), TIMEOUT_MS)
    peer.waiters.push({ test, resolve: (l) => (clearTimeout(timer), resolve(l)) })
  })
}

const send = (peer, text) => peer.child.stdin.write(text + '\n')

async function crossOver(from, to) {
  const body = `hello from ${from.name} ${randomBytes(3).toString('hex')}`
  const t0 = Date.now()
  send(from, body)
  await waitFor(to, (l) => l.startsWith('<< received') && l.includes(body), `note "${body}"`)
  return { body, ms: Date.now() - t0 }
}

const a = startPeer('A', 'check-a')
const b = startPeer('B', 'check-b')
let ok = false
try {
  console.log(`--- waiting for A and B to link (${offline ? 'OFFLINE: no Ditto Server' : 'online'}) ---`)
  await Promise.all([
    waitFor(a, (l) => l.startsWith('* peers:') && l.includes('check-b via'), 'a link to check-b'),
    waitFor(b, (l) => l.startsWith('* peers:') && l.includes('check-a via'), 'a link to check-a'),
  ])
  const ab = await crossOver(a, b)
  const ba = await crossOver(b, a)
  send(a, '/peers')
  send(b, '/peers')
  await Promise.all([waitFor(a, (l) => l.includes('; Ditto Server:'), '/peers'), waitFor(b, (l) => l.includes('; Ditto Server:'), '/peers')])
  console.log('--- result ---')
  console.log(`A -> B: "${ab.body}" arrived in ${ab.ms} ms`)
  console.log(`B -> A: "${ba.body}" arrived in ${ba.ms} ms`)
  console.log(`PASS${offline ? ' (offline: neither peer was connected to Ditto Server)' : ''}`)
  ok = true
} catch (err) {
  console.error(`FAIL: ${err.message}`)
} finally {
  for (const p of [a, b]) send(p, '/quit')
  await Promise.all(
    [a, b].map(
      (p) =>
        new Promise((resolve) => {
          if (p.child.exitCode !== null) return resolve()
          const kill = setTimeout(() => p.child.kill('SIGKILL'), 10_000)
          p.child.on('exit', () => (clearTimeout(kill), resolve()))
        }),
    ),
  )
  process.exit(ok ? 0 : 1)
}
