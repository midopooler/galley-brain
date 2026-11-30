// Renders mesh-explainer.html to MP4 (1920×1080, for videos) and GIF (960×540, for READMEs), frame by frame, with
// headless Chrome over the DevTools protocol and ffmpeg. Every frame is renderAt(i / fps), so output is exact and
// repeatable no matter how fast the machine is.
//
//   node docs/explainers/render.mjs                      all scenes → docs/explainers/{mp4,gif}/
//   node docs/explainers/render.mjs ask-the-brain        one scene
//   node docs/explainers/render.mjs --full               all scenes + one combined video with a title card
//   node docs/explainers/render.mjs --stills 2,8,14      PNG stills at those seconds (for review), no video
//
// Needs: Google Chrome, ffmpeg with libx264. No npm dependencies.
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const here = dirname(fileURLToPath(import.meta.url))
const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    fps: { type: 'string', default: '30' },
    scale: { type: 'string', default: '1.5' },          // 1280×720 page × 1.5 = 1920×1080 frames
    'gif-width': { type: 'string', default: '960' },
    'gif-fps': { type: 'string', default: '15' },
    out: { type: 'string', default: here },
    full: { type: 'boolean', default: false },
    stills: { type: 'string' },
    chrome: { type: 'string', default: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
  },
})
const fps = Number(opt.fps)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// --- Chrome over CDP --------------------------------------------------------------------------------------------------
const port = 9300 + Math.floor(Math.random() * 500)
const profile = mkdtempSync(join(tmpdir(), 'explainer-chrome-'))
const chrome = spawn(opt.chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' })
let ws
try {
  let targets
  for (let i = 0; i < 60 && !targets; i++) {
    await sleep(200)
    targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => undefined)
  }
  ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) } })
  const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })) })
  const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value

  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: Number(opt.scale), mobile: false })
  const url = pathToFileURL(join(here, 'mesh-explainer.html')).href + '?capture=1'
  await send('Page.navigate', { url })
  for (let i = 0; i < 50 && !(await evaluate('typeof window.renderAt === "function"')); i++) await sleep(100)
  await evaluate('document.fonts.ready.then(() => true)')

  const list = await evaluate('window.SCENE_LIST')
  const order = list.filter((s) => !s.hidden).map((s) => s.id)
  const wanted = positionals.length ? positionals : order
  const shot = async () => Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')
  const indexOf = (sid) => String(order.indexOf(sid) + 1).padStart(2, '0')

  if (opt.stills) {
    const dir = join(opt.out, 'stills'); mkdirSync(dir, { recursive: true })
    for (const sid of wanted) {
      await evaluate(`window.selectScene(${JSON.stringify(sid)})`)
      for (const sec of opt.stills.split(',').map(Number)) {
        await evaluate(`window.renderAt(${sec})`)
        const f = join(dir, `${indexOf(sid)}-${sid}-${String(sec).replace('.', '_')}s.png`)
        writeFileSync(f, await shot()); console.log(f)
      }
    }
  } else {
    const mp4Dir = join(opt.out, 'mp4'), gifDir = join(opt.out, 'gif')
    mkdirSync(mp4Dir, { recursive: true }); mkdirSync(gifDir, { recursive: true })
    const renderScene = async (sid, gif = true) => {
      const duration = await evaluate(`window.selectScene(${JSON.stringify(sid)})`)
      const frames = mkdtempSync(join(tmpdir(), `explainer-${sid}-`))
      const n = Math.ceil(duration * fps)
      const t0 = Date.now()
      for (let i = 0; i < n; i++) {
        await evaluate(`window.renderAt(${i / fps})`)
        writeFileSync(join(frames, `${String(i).padStart(5, '0')}.png`), await shot())
      }
      const base = sid === 'title' ? '00-title' : sid === 'outro' ? '99-outro' : `${indexOf(sid)}-${sid}`
      const mp4 = join(mp4Dir, `${base}.mp4`)
      ffmpeg(['-framerate', String(fps), '-i', join(frames, '%05d.png'), '-c:v', 'libx264', '-preset', 'slow', '-crf', '20',
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4])
      if (gif) {
        ffmpeg(['-framerate', String(fps), '-i', join(frames, '%05d.png'), '-vf',
          `fps=${opt['gif-fps']},scale=${opt['gif-width']}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
          join(gifDir, `${base}.gif`)])
      }
      rmSync(frames, { recursive: true, force: true })
      console.log(`${base}: ${n} frames in ${Math.round((Date.now() - t0) / 1000)} s → ${mp4}${gif ? ` + gif/${base}.gif` : ''}`)
      return mp4
    }
    const made = []
    if (opt.full) made.push(await renderScene('title', false))
    for (const sid of wanted) made.push(await renderScene(sid))
    if (opt.full) made.push(await renderScene('outro', false))
    if (opt.full) {
      const listFile = join(tmpdir(), `explainer-concat-${process.pid}.txt`)
      writeFileSync(listFile, made.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'))
      const full = join(mp4Dir, 'galley-brain-mesh-explainer.mp4')
      ffmpeg(['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', full])
      rmSync(listFile, { force: true })
      console.log(`full video → ${full}`)
    }
  }
} finally {
  ws?.close()
  chrome.kill()
  await sleep(300)
  rmSync(profile, { recursive: true, force: true })
}

function ffmpeg(args) {
  const r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], { stdio: 'inherit' })
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${args.join(' ')}`)
}
if (!existsSync(opt.out)) mkdirSync(opt.out, { recursive: true })
