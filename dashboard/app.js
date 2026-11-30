// Galley Brain dashboard: renders the brain's mesh view and live Q&A from /events (Server-Sent Events).
// Plain JS, no dependencies, so it works with no internet. Data shapes come from brain/src/mesh/topology.ts
// (MeshView) and the questions/answers documents (docs/plan.md §3).
'use strict'

const $ = (id) => document.getElementById(id)
const svgNS = 'http://www.w3.org/2000/svg'
const state = { status: null, mesh: null, feed: { questions: [], answers: [] } }
const LABEL = { Bluetooth: 'Bluetooth LE', AccessPoint: 'LAN / Wi-Fi', P2PWiFi: 'P2P Wi-Fi', WebSocket: 'Cloud', Multicast: 'LAN multicast' }
const SHORT = { Bluetooth: 'BLE', AccessPoint: 'LAN', P2PWiFi: 'P2P Wi-Fi', WebSocket: 'Cloud', Multicast: 'LAN' }

// ---- Live updates ------------------------------------------------------------------------------------
function connect() {
  const es = new EventSource('events')
  es.addEventListener('state', (e) => { Object.assign(state, JSON.parse(e.data)); renderAll() })
  es.addEventListener('status', (e) => { state.status = JSON.parse(e.data); renderStatus(); renderRange() })
  es.addEventListener('mesh', (e) => { state.mesh = JSON.parse(e.data); renderGraph(); renderRange() })
  es.addEventListener('feed', (e) => { state.feed = JSON.parse(e.data); renderFeed(); renderGraph() })
  es.onerror = () => { $('status').innerHTML = chip('Dashboard', 'reconnecting…', 'warn') }
}

function renderAll() { renderStatus(); renderGraph(); renderFeed(); renderRange() }

// ---- Header ------------------------------------------------------------------------------------------
function chip(label, value, cls = '') { return `<span class="chip ${cls}">${label} <b>${esc(String(value))}</b></span>` }

function renderStatus() {
  const s = state.status
  if (!s) return
  const peers = state.mesh ? state.mesh.peers.filter((p) => p.hops !== null).length : 0
  const t = s.tempC
  $('status').innerHTML = [
    chip('Devices', peers),
    chip('Ditto', s.dittoVersion),
    chip('Model', (s.model || '').replace('-instruct', '')),
    chip('Radios', s.transports.join(' + ')),
    t == null ? '' : chip('Pi', `${t.toFixed(0)} °C`, t >= 75 ? 'hot' : t >= 65 ? 'warn' : ''),
    chip('Up', fmtDuration(s.uptimeSec)),
    s.denyPeers.length ? chip('Simulated range', 'ON', 'warn') : '',
  ].join('')
}

// ---- Graph -------------------------------------------------------------------------------------------
// Oval rings (x and y radii) to fill the wide graph area: inner = direct link, outer = through other devices.
const RX = { 1: 230, 2: 375 }
const RY = { 1: 165, 2: 250 }
const onRing = (hops, a) => {
  const ring = Math.min(hops, 2), extra = 25 * Math.max(0, hops - 2)
  return { x: (RX[ring] + extra) * Math.cos(a), y: (RY[ring] + extra) * Math.sin(a) }
}
function layout(mesh) {
  const pos = new Map([[mesh.local.peerKey, { x: 0, y: 0 }]])
  const byHop = (h) => mesh.peers.filter((p) => (h === 'none' ? p.hops === null : p.hops === h)).sort((a, b) => a.name.localeCompare(b.name))
  // The graph is wider than tall, so the first direct peer goes to the right (then evenly round the ring).
  const ring1 = byHop(1)
  ring1.forEach((p, i) => {
    pos.set(p.peerKey, onRing(1, (i * 2 * Math.PI) / Math.max(ring1.length, 1)))
  })
  // Multi-hop peers sit outside the relay they're reached through, turned off the brain–relay line so their
  // labels don't sit on it, and fanned out when one relay carries several.
  const outer = mesh.peers.filter((p) => p.hops !== null && p.hops >= 2)
  const perVia = new Map()
  for (const p of outer) {
    const via = pos.get(p.via) ?? { x: 1, y: 0 }
    const n = perVia.get(p.via) ?? 0
    perVia.set(p.via, n + 1)
    const viaAngle = Math.atan2(via.y / RY[1], via.x / RX[1])
    pos.set(p.peerKey, onRing(p.hops, viaAngle + (n % 2 ? -1 : 1) * (Math.floor(n / 2) + 1) * 0.42))
  }
  const lost = byHop('none')
  lost.forEach((p, i) => pos.set(p.peerKey, { x: -400 + i * 110, y: 290 }))
  return pos
}

/** Route from the brain to a peer (list of peer keys), via BFS over the links. */
function route(mesh, toKey) {
  const adj = new Map()
  for (const l of mesh.links) {
    if (!adj.has(l.a)) adj.set(l.a, [])
    if (!adj.has(l.b)) adj.set(l.b, [])
    adj.get(l.a).push(l.b)
    adj.get(l.b).push(l.a)
  }
  const from = mesh.local.peerKey
  const prev = new Map([[from, null]])
  const q = [from]
  while (q.length) {
    const cur = q.shift()
    if (cur === toKey) break
    for (const n of adj.get(cur) ?? []) if (!prev.has(n)) { prev.set(n, cur); q.push(n) }
  }
  if (!prev.has(toKey)) return []
  const path = []
  for (let k = toKey; k !== null; k = prev.get(k)) path.unshift(k)
  return path
}

function streamingAskers() {
  const live = new Set(state.feed.answers.filter((a) => a.status === 'streaming').map((a) => a.questionId))
  return state.feed.questions.filter((q) => live.has(q._id)).map((q) => q.askedBy?.name).filter(Boolean)
}

let graphHtml = ''
function renderGraph() {
  const mesh = state.mesh
  const svg = $('graph')
  if (!mesh) { svg.innerHTML = graphHtml = ''; $('graph-note').textContent = 'Waiting for the brain…'; return }
  const pos = layout(mesh)
  const nameOf = (k) => (k === mesh.local.peerKey ? mesh.local : mesh.peers.find((p) => p.peerKey === k))
  const askers = new Set(streamingAskers().map((n) => n.toLowerCase()))
  const livePairs = new Set()
  for (const p of mesh.peers) {
    if (!askers.has(p.name.toLowerCase())) continue
    const r = route(mesh, p.peerKey)
    for (let i = 0; i + 1 < r.length; i++) livePairs.add([r[i], r[i + 1]].sort().join('|'))
  }

  const parts = []
  parts.push(`<ellipse class="ring" rx="${RX[1]}" ry="${RY[1]}"/><ellipse class="ring" rx="${RX[2]}" ry="${RY[2]}"/>`)
  for (const l of mesh.links) {
    const a = pos.get(l.a), b = pos.get(l.b)
    if (!a || !b) continue
    const live = livePairs.has([l.a, l.b].sort().join('|'))
    const n = l.types.length
    l.types.forEach((t, i) => {
      // Parallel lines when two peers are linked over several transports at once.
      const off = (i - (n - 1) / 2) * 7
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1
      const ox = (-dy / len) * off, oy = (dx / len) * off
      parts.push(`<line class="link ${t}${live && i === 0 ? ' live' : ''}" x1="${a.x + ox}" y1="${a.y + oy}" x2="${b.x + ox}" y2="${b.y + oy}"><title>${esc(nameOf(l.a)?.name)} ↔ ${esc(nameOf(l.b)?.name)} · ${LABEL[t] ?? t}</title></line>`)
    })
  }
  const deny = new Set((state.status?.denyPeers ?? []).map((n) => n.toLowerCase()))
  const drawNode = (p, isBrain) => {
    const at = pos.get(p.peerKey) ?? { x: 0, y: 0 }
    const r = isBrain ? 46 : 34
    const cls = ['node', isBrain ? 'brain' : p.role, p.hops === null ? 'unreachable' : '', askers.has(p.name.toLowerCase()) ? 'asking' : ''].join(' ')
    const how = p.hops === null ? 'no path' : p.hops === 1 ? (p.direct.map((t) => SHORT[t] ?? t).join(' + ') || 'direct') : `${p.hops} hops`
    const sub = isBrain ? 'brain · Raspberry Pi' : [p.os, how].filter(Boolean).join(' · ')
    // Initials rather than OS logos: logo glyphs only render on some platforms' fonts.
    const icon = isBrain ? '◎' : esc((p.name.trim()[0] ?? '?').toUpperCase())
    parts.push(`<g class="${cls}" style="transform: translate(${at.x}px, ${at.y}px)">
      <circle r="${r}"/>
      <text class="icon" y="-2">${icon}</text>
      <text y="${r + 18}">${esc(p.name)}</text>
      <text class="sub" y="${r + 33}">${esc(sub)}</text>
      ${!isBrain && deny.has(p.name.toLowerCase()) ? `<text class="badge" y="${r + 48}">simulated: out of range</text>` : ''}
    </g>`)
  }
  for (const p of mesh.peers) drawNode(p, false)
  drawNode(mesh.local, true)
  // Feed updates arrive 4 times a second while an answer streams; rebuilding an unchanged graph would restart its
  // animation and, on the Pi's own screen, take CPU from the model (measured: 8.4 → 3.6 tokens/s).
  const html = parts.join('')
  if (html !== graphHtml) {
    graphHtml = html
    svg.innerHTML = html
  }
  const reachable = mesh.peers.filter((p) => p.hops !== null).length
  $('graph-note').textContent = reachable
    ? `${reachable} device${reachable === 1 ? '' : 's'} can reach the brain · inner ring: direct link · outer ring: through other devices`
    : 'No crew devices in range'
}

// ---- Feed --------------------------------------------------------------------------------------------
function bestAnswer(qid) {
  const tries = state.feed.answers.filter((a) => a.questionId === qid && a.status !== 'superseded')
  tries.sort((a, b) => (b.status === 'done') - (a.status === 'done') || b.startedAt - a.startedAt)
  return tries[0]
}
function answerText(a) {
  if (a.status === 'done' && a.text) return a.text
  return Object.keys(a.chunks ?? {}).sort().map((k) => a.chunks[k]).join('')
}

let feedHtml = ''
function renderFeed() {
  const qs = state.feed.questions
  $('feed-count').textContent = qs.length ? `latest ${qs.length}` : ''
  const html = !qs.length ? '<li class="muted small">No questions yet. Ask one on any crew phone.</li>' : qs.slice(0, 8).map((q) => {
    const a = bestAnswer(q._id)
    const st = a?.status === 'done' || q.status === 'answered' ? 'answered' : a || q.status === 'answering' ? 'answering' : q.status === 'failed' ? 'failed' : 'queued'
    const seat = q.seat ? ` · seat ${esc(q.seat)}` : ''
    const body = a ? `<div class="a">${esc(answerText(a).trim() || '…')}${a.status === 'done' ? '' : '<span class="cursor"> ▍</span>'}</div>` : ''
    const src = a?.sources?.length ? `<div class="src">${a.sources.map((s) => `[${s.n}] ${esc(s.file.replace(/\.md$/, ''))} › ${esc(s.heading)}`).join('<br>')}</div>` : ''
    const perf = a?.status === 'done' ? `<div class="perf">first token ${fmtMs(a.ttftMs)} on the Pi · ${a.genTokens ?? '?'} tokens · ${a.tokensPerSec ?? '?'} tok/s · ${fmtMs(a.totalMs)} total</div>` : ''
    return `<li class="qa"><div class="meta"><span class="st ${st}">${st.toUpperCase()}</span><span>${esc(q.askedBy?.name ?? '?')} · ${esc(q.zone ?? '')}${seat}</span></div>
      <div class="q">${esc(q.text)}</div>${body}${src}${perf}</li>`
  }).join('')
  if (html === feedHtml) return
  feedHtml = html
  $('feed').innerHTML = html
}

// ---- Simulated range ---------------------------------------------------------------------------------
// Rebuilt only when its content changes: status and mesh events arrive every few seconds, and replacing the
// checkboxes under the user's pointer would swallow clicks.
let rangeBusy = false
let rangeHtml = ''
function renderRange() {
  const mesh = state.mesh
  if (!mesh || rangeBusy) return
  const denied = (state.status?.denyPeers ?? []).map((n) => n.toLowerCase())
  const deny = new Set(denied)
  // The brain keeps denied names lowercased; show each device once, under its own display name.
  const display = new Map()
  for (const p of mesh.peers) if (p.role !== 'brain') display.set(p.name.toLowerCase(), p.name)
  for (const n of denied) if (!display.has(n)) display.set(n, n)
  const names = [...display.values()].sort((a, b) => a.localeCompare(b))
  const html = !names.length ? '<li class="muted small">No crew devices yet.</li>' : names.map((n) => {
    const p = mesh.peers.find((x) => x.name.toLowerCase() === n.toLowerCase())
    const relay = p?.via ? mesh.peers.find((x) => x.peerKey === p.via)?.name : null
    const how = p?.hops == null ? 'not seen' : p.hops === 1 ? 'direct' : `${p.hops} hops${relay ? ` via ${esc(relay)}` : ''}`
    return `<li><label><span>${esc(n)} <span class="how">· ${how}</span></span>
      <input type="checkbox" data-name="${esc(n)}" ${deny.has(n.toLowerCase()) ? '' : 'checked'} aria-label="${esc(n)} can link to the brain directly"></label></li>`
  }).join('')
  if (html === rangeHtml) return
  rangeHtml = html
  $('range').innerHTML = html
}

$('range').addEventListener('change', async () => {
  const deny = [...document.querySelectorAll('#range input')].filter((i) => !i.checked).map((i) => i.dataset.name)
  if (state.status) state.status.denyPeers = deny.map((n) => n.toLowerCase()) // optimistic, so a re-render keeps the tick
  rangeBusy = true
  try {
    const res = await fetch('api/range', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ denyPeers: deny }) })
    if (!res.ok) alert(`Could not change simulated range: ${(await res.json()).error}`)
  } finally {
    rangeBusy = false
    renderStatus()
    renderGraph()
    renderRange()
  }
})

$('reset').addEventListener('click', async () => {
  if (!confirm('Delete ALL notes, questions and answers on every connected crew device? This cannot be undone.')) return
  const res = await fetch('api/reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm: 'RESET' }) })
  const body = await res.json()
  alert(res.ok ? `Deleted: ${Object.entries(body).map(([k, v]) => `${v} ${k}`).join(', ')}` : `Reset failed: ${body.error}`)
})

// ---- Helpers -----------------------------------------------------------------------------------------
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]) }
function fmtMs(ms) { return ms == null ? '?' : `${(ms / 1000).toFixed(1)} s` }
function fmtDuration(sec) { const m = Math.floor(sec / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m ${sec % 60}s` }

connect()
