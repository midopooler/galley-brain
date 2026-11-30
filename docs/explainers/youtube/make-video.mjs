// Builds the narrated YouTube cut of the mesh explainer.
//
// For each scene in narration.json: speak every sentence (macOS `say`, or your own recordings), lay them out on a
// timeline, then render the scene with its clock warped so caption i of the animation lands exactly when narration
// segment i starts (e.g. Ben's phone dies on the words "Ben's phone dies"). Captions are hidden in the picture and
// written to an .srt for YouTube instead. Scenes are joined, the audio is levelled to −16 LUFS, and the script also
// writes YouTube chapters, a description, a thumbnail and a recording script for narrating it yourself.
//
//   node docs/explainers/youtube/make-video.mjs                     # Kokoro, am_fenrir, all scenes
//   node docs/explainers/youtube/make-video.mjs --voice bm_george   # another Kokoro voice
//   node docs/explainers/youtube/make-video.mjs --engine say --voice Daniel   # macOS voices instead
//   node docs/explainers/youtube/make-video.mjs --recordings ~/vo   # your own takes: <scene>-<n>.(wav|m4a|aiff|mp3)
//   node docs/explainers/youtube/make-video.mjs --scenes title,relay-fails   # quick partial render
//
// Needs Google Chrome and ffmpeg (libx264, aac). Kokoro (the default voice) needs the local setup described in
// README.md (.kokoro/venv + model files); `--engine say` uses macOS's built-in voices instead. No npm packages.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const here = dirname(fileURLToPath(import.meta.url))
const narration = JSON.parse(readFileSync(join(here, 'narration.json'), 'utf8'))
const { values: opt } = parseArgs({
  options: {
    engine: { type: 'string', default: narration.engine ?? 'say' },
    voice: { type: 'string' },
    speed: { type: 'string', default: String(narration.speed ?? 1) },
    rate: { type: 'string', default: String(narration.rate) },
    recordings: { type: 'string' },
    scenes: { type: 'string' },
    fps: { type: 'string', default: '30' },
    scale: { type: 'string', default: '1.5' },
    out: { type: 'string', default: join(here, 'out') },
    chrome: { type: 'string', default: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
  },
})
const fps = Number(opt.fps)
opt.voice ??= opt.engine === 'say' ? narration.sayVoice : narration.voice
const OUT = resolve(opt.out)
const work = mkdtempSync(join(tmpdir(), 'galley-yt-'))
mkdirSync(join(OUT, 'scenes'), { recursive: true })
const LEAD = 0.6, SENTENCE_GAP = 0.3, SEGMENT_GAP = 0.6
const TAIL = { title: 0.9, outro: 3 }
const MIN_SCENE = 10.5 // YouTube chapters must be at least 10 s long
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// --- audio --------------------------------------------------------------------------------------------------------
function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`${cmd} failed: ${args.join(' ')}\n${r.stderr}`)
  return r.stdout
}
const ffmpeg = (args) => run('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args])
const duration = (f) => Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).trim())
// Kokoro: every sentence is synthesised up front in one batch (the model loads once) and cached by voice, speed and
// text, so a re-render only speaks lines that changed.
const KOKORO = join(here, '.kokoro')
const kokoroFile = (text) => join(KOKORO, 'cache', `${opt.voice}-${opt.speed}`, `${createHash('sha1').update(text).digest('hex')}.wav`)
function kokoroBatch(texts) {
  const todo = [...new Set(texts)].filter((t) => !existsSync(kokoroFile(t)))
  if (!todo.length) return
  mkdirSync(dirname(kokoroFile('x')), { recursive: true })
  const jobs = join(work, 'kokoro-jobs.json')
  writeFileSync(jobs, JSON.stringify(todo.map((text) => ({ text, out: kokoroFile(text) }))))
  console.log(`speaking ${todo.length} sentences with Kokoro (${opt.voice})…`)
  run(join(KOKORO, 'venv', 'bin', 'python'), ['-I', join(here, 'kokoro_tts.py'), '--model', join(KOKORO, 'models', 'kokoro-v1.0.onnx'),
    '--voices', join(KOKORO, 'models', 'voices-v1.0.bin'), '--voice', opt.voice, '--speed', opt.speed, jobs])
}
let ttsCount = 0
function speak(text) {
  if (opt.engine === 'kokoro') return kokoroFile(text)
  const aiff = join(work, `tts-${++ttsCount}.aiff`), wav = join(work, `tts-${ttsCount}.wav`)
  run('say', ['-v', opt.voice, '-r', opt.rate, '-o', aiff, text])
  ffmpeg(['-i', aiff, '-ar', '48000', '-ac', '1', wav])
  return wav
}
function recording(scene, i) {
  if (!opt.recordings) return null
  for (const ext of ['wav', 'm4a', 'aiff', 'mp3']) {
    const f = join(resolve(opt.recordings), `${scene}-${i + 1}.${ext}`)
    if (existsSync(f)) return f
  }
  return null
}

/** Lays out one scene's narration: returns segment start times, caption cues, audio parts and total length. */
function narrate(scene) {
  let t = LEAD
  const segStarts = [], cues = [], parts = []
  scene.segments.forEach((sentences, i) => {
    segStarts.push(t)
    const rec = recording(scene.id, i)
    if (rec) {
      // One take per segment: split its captions across the take in proportion to sentence length.
      const d = duration(rec), total = sentences.join(' ').length
      parts.push({ file: rec, start: t })
      let c = t
      for (const s of sentences) { const len = (d * s.length) / total; cues.push({ start: c, end: c + len, text: s }); c += len }
      t += d
    } else {
      sentences.forEach((s, k) => {
        const wav = speak(s), d = duration(wav)
        parts.push({ file: wav, start: t })
        cues.push({ start: t, end: t + d, text: s })
        t += d + (k < sentences.length - 1 ? SENTENCE_GAP : 0)
      })
    }
    if (i < scene.segments.length - 1) t += SEGMENT_GAP
  })
  let T = t + (TAIL[scene.id] ?? 1.4)
  if (scene.id === 'title') T = Math.max(T, MIN_SCENE)
  return { segStarts, cues, parts, T }
}

function mixAudio(parts, T, out) {
  const inputs = parts.flatMap((p) => ['-i', p.file])
  const delays = parts.map((p, k) => `[${k}]aresample=48000,aformat=channel_layouts=mono,adelay=delays=${Math.round(p.start * 1000)}:all=1[a${k}]`)
  const mix = `${parts.map((_, k) => `[a${k}]`).join('')}amix=inputs=${parts.length}:normalize=0:duration=longest,apad=whole_dur=${T.toFixed(3)},aformat=channel_layouts=stereo[out]`
  ffmpeg([...inputs, '-filter_complex', [...delays, mix].join(';'), '-map', '[out]', '-t', T.toFixed(3), '-ar', '48000', out])
}

// --- time warp: output time → scene time, piecewise linear through (segment start, caption start) pairs -----------
function makeWarp(segStarts, anchors, T, D) {
  const pts = [[0, 0]]
  if (anchors.length && anchors.length === segStarts.length) segStarts.forEach((s, i) => pts.push([s, anchors[i]]))
  else if (anchors.length) console.warn(`  ! ${anchors.length} captions but ${segStarts.length} narration segments: using a straight stretch`)
  pts.push([T, D])
  const clean = pts.filter((p, i) => i === 0 || (p[0] > pts[i - 1][0] && p[1] >= pts[i - 1][1]))
  return (x) => {
    for (let i = 1; i < clean.length; i++) {
      const [x0, y0] = clean[i - 1], [x1, y1] = clean[i]
      if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
    }
    return D
  }
}

// --- captions --------------------------------------------------------------------------------------------------------
function srtTime(s) {
  const ms = Math.max(0, Math.round(s * 1000))
  const p = (n, w = 2) => String(n).padStart(w, '0')
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`
}
function wrapLines(text, max = 42) {
  const out = []; let line = ''
  for (const w of text.split(' ')) { if ((line + ' ' + w).trim().length > max) { out.push(line); line = w } else line = (line + ' ' + w).trim() }
  if (line) out.push(line)
  return out
}
/** Long sentences become several cues of at most two 42-character lines, timed by length. */
function toCues(cue) {
  const lines = wrapLines(cue.text)
  const chunks = []
  for (let i = 0; i < lines.length; i += 2) chunks.push(lines.slice(i, i + 2))
  const total = chunks.reduce((n, c) => n + c.join(' ').length, 0)
  let t = cue.start
  return chunks.map((c) => { const d = ((cue.end - cue.start) * c.join(' ').length) / total; const r = { start: t, end: t + d, lines: c }; t += d; return r })
}
const ytTime = (s) => { const m = Math.floor(s / 60), sec = Math.floor(s % 60); return `${m}:${String(sec).padStart(2, '0')}` }

// --- Chrome over CDP -------------------------------------------------------------------------------------------------
const port = 9300 + Math.floor(Math.random() * 500)
const profile = mkdtempSync(join(tmpdir(), 'galley-yt-chrome-'))
const chrome = spawn(opt.chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' })
let ws
try {
  let targets
  for (let i = 0; i < 60 && !targets; i++) { await sleep(200); targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => undefined) }
  ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) } })
  const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })) })
  const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value
  const shot = async () => Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')

  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: Number(opt.scale), mobile: false })
  await send('Page.navigate', { url: pathToFileURL(join(here, '..', 'mesh-explainer.html')).href + '?capture=1&captions=0' })
  for (let i = 0; i < 50 && !(await evaluate('typeof window.renderAt === "function"')); i++) await sleep(100)
  await evaluate('document.fonts.ready.then(() => true)')
  const list = await evaluate('window.SCENE_LIST')
  const durations = Object.fromEntries(list.map((s) => [s.id, s.duration]))

  const only = opt.scenes ? new Set(opt.scenes.split(',')) : null
  const scenes = narration.scenes.filter((s) => !only || only.has(s.id))
  if (opt.engine === 'kokoro') {
    kokoroBatch(scenes.flatMap((sc) => sc.segments.flatMap((sentences, i) => (recording(sc.id, i) ? [] : sentences))))
  }
  const made = [], srt = [], chapters = [], script = []
  let offset = 0
  for (const [n, scene] of scenes.entries()) {
    const t0 = Date.now()
    const { segStarts, cues, parts, T } = narrate(scene)
    const wav = join(work, `${scene.id}.wav`)
    mixAudio(parts, T, wav)

    await evaluate(`window.selectScene(${JSON.stringify(scene.id)})`)
    const anchors = (await evaluate('window.__captionAnchors || []')) ?? []
    const warp = makeWarp(segStarts, anchors, T, durations[scene.id])
    const frames = join(work, `frames-${scene.id}`); mkdirSync(frames)
    const count = Math.round(T * fps)
    for (let k = 0; k < count; k++) {
      await evaluate(`window.renderAt(${warp(k / fps)})`)
      writeFileSync(join(frames, `${String(k).padStart(5, '0')}.png`), await shot())
    }
    const mp4 = join(OUT, 'scenes', `${String(n).padStart(2, '0')}-${scene.id}.mp4`)
    ffmpeg(['-framerate', String(fps), '-i', join(frames, '%05d.png'), '-i', wav, '-map', '0:v', '-map', '1:a',
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(fps),
      '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-t', (count / fps).toFixed(3), '-movflags', '+faststart', mp4])
    rmSync(frames, { recursive: true, force: true })
    made.push(mp4)

    chapters.push(`${ytTime(offset)} ${scene.chapter}`)
    for (const c of cues) for (const q of toCues(c)) srt.push({ start: offset + q.start, end: offset + q.end, lines: q.lines })
    script.push(`## ${scene.chapter}\n` + scene.segments.map((s, i) => `- \`${scene.id}-${i + 1}.m4a\`: ${s.join(' ')}`).join('\n'))
    console.log(`${scene.id}: ${(count / fps).toFixed(1)} s, ${count} frames, ${anchors.length ? `${anchors.length} captions pinned` : 'straight stretch'} (${Math.round((Date.now() - t0) / 1000)} s)`)
    offset += count / fps
  }

  // Join, then level loudness for YouTube (−16 LUFS integrated, −1.5 dBTP).
  const listFile = join(work, 'concat.txt')
  writeFileSync(listFile, made.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'))
  const joined = join(work, 'joined.mp4')
  ffmpeg(['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', joined])
  const final = join(OUT, only ? 'partial-preview.mp4' : 'galley-brain-mesh-explained.mp4')
  ffmpeg(['-i', joined, '-c:v', 'copy', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', final])

  if (!only) {
    writeFileSync(join(OUT, 'galley-brain-mesh-explained.srt'),
      srt.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.lines.join('\n')}\n`).join('\n'))
    writeFileSync(join(OUT, 'chapters.txt'), chapters.join('\n') + '\n')
    const tpl = readFileSync(join(here, 'description-template.txt'), 'utf8')
    const voiceNote = opt.recordings ? 'Narrated by the author.'
      : opt.engine === 'kokoro' ? 'Narration: synthetic voice generated with Kokoro-82M (open-source text-to-speech).'
      : `Narration: synthetic voice (macOS "${opt.voice}").`
    writeFileSync(join(OUT, 'description.txt'), tpl.replace('{{CHAPTERS}}', chapters.join('\n')).replace('{{VOICE}}', voiceNote))
    writeFileSync(join(OUT, 'recording-script.md'), `# Recording script\n\nRecord one clip per line, named as shown, then run \`node docs/explainers/youtube/make-video.mjs --recordings <folder>\`. Pauses between clips are added for you; the animation follows your pace.\n\n${script.join('\n\n')}\n`)
    // Thumbnail: 1280×720 JPEG (YouTube's recommended size, well under 2 MB)
    await evaluate(`window.selectScene('thumbnail')`); await evaluate('window.renderAt(0.5)')
    const png = join(work, 'thumb.png'); writeFileSync(png, await shot())
    ffmpeg(['-i', png, '-vf', 'scale=1280:720:flags=lanczos', '-q:v', '2', join(OUT, 'thumbnail.jpg')])
  }
  console.log(`\n→ ${final} (${ytTime(offset)})`)
} finally {
  ws?.close()
  chrome.kill()
  await sleep(300)
  rmSync(profile, { recursive: true, force: true })
  rmSync(work, { recursive: true, force: true })
}
