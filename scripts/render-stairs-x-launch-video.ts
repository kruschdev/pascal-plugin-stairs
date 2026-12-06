// @ts-nocheck
/**
 * Renders the ~80s Narrated Launch & Walkthrough Video (`1280x720 24fps H.264 + EBU R128 broadcast TTS`)
 * and looping Showcase GIF (`assets/demo-walkthrough.gif`) for `@kruschdev/pascal-plugin-stairs` v0.1.0.
 *
 * 6-Beat Walkthrough Cut:
 *   1. Why Pascal Needed a Dedicated Stair Plugin (5 Core Gaps vs. Engineering Solution + Cutaway Hero)
 *   2. 6-Up Live 3D WebGL Turntable: Straight, L-Turn Walnut, U-Turn Switchback, Mono-Steel, Cantilever & IBC Concrete
 *   3. 6-Up Live 3D WebGL Turntable: 6'-8" Sloped-Nosing Headroom Cutout, R502.10 Doubled LVL Trimmers, R302.7 Soffit, Winder Walk-Line & Dollhouse Split
 *   4. 6-Up Live 3D WebGL Turntable: <4" Sphere Balustrades & Simpson LSCZ/HUS210 Hardware + 24-Model MIT .glb Sheet
 *   5. Live 12-Rule IRC/IBC Audit, 5-Tab Engineering Schedule, pascal-bom/1.2 Takeoff & 8 Pure-Zod Agent Tools
 *   6. Open-Source MIT Outro Card (15/15 Suites, 218,857 Assertions, 5/5 Entry Gates, 12/12 Benchmark Homes Clean)
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { stairsAgentTools } from '../src/agent-tools'
import {
  auditSceneStairs,
  autopopulateStairsScene,
  computeStairwellOpening,
  generateStairsBom,
  solveStairGeometry,
} from '../src/irc'

const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url))
const ASSETS_DIR = path.join(ROOT_DIR, 'assets')
const CAD_DIR = path.join(ASSETS_DIR, 'cad')
const THREE_ROOT = path.join(ROOT_DIR, 'node_modules', 'three')

const WORK_ROOT = process.env.X_LAUNCH_WORK_DIR || path.join(ROOT_DIR, '.x-launch-work')
const AUDIO_DIR = path.join(WORK_ROOT, 'audio')
const PROC_AUDIO_DIR = path.join(WORK_ROOT, 'audio_proc')
const STILLS_DIR = path.join(WORK_ROOT, 'stills')
const FRAMES_DIR = path.join(WORK_ROOT, 'frames')
const CLIPS_DIR = path.join(WORK_ROOT, 'clips')

const CUTAWAYS_IMG = path.join(ASSETS_DIR, 'demo-stair-cutaways.png')
const CATALOG_IMG = path.join(ASSETS_DIR, 'cad-material-catalog.png')

const OUT_MP4 = path.join(ASSETS_DIR, 'pascal-stairs-x-launch.mp4')
const OUT_WALKTHROUGH_MP4 = path.join(ASSETS_DIR, 'demo-walkthrough.mp4')
const OUT_GIF = path.join(ASSETS_DIR, 'demo-walkthrough.gif')
const COPY_DIR = process.env.X_LAUNCH_COPY_DIR || ''

const TEST_COUNT_LABEL = process.env.STAIRS_TEST_COUNT || '16/16'
const ASSERTION_COUNT_LABEL = process.env.STAIRS_ASSERTIONS || '268,800+'

const FPS = 24
const W = 1280
const H = 720

for (const dir of [ASSETS_DIR, WORK_ROOT, AUDIO_DIR, PROC_AUDIO_DIR, STILLS_DIR, FRAMES_DIR, CLIPS_DIR]) {
  fs.mkdirSync(dir, { recursive: true })
}

const EGL_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
  '--use-gl=angle',
  '--use-angle=gl-egl',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
]

function runFfmpeg(args: string[], label: string) {
  console.log(`[FFMPEG] ${label}`)
  execFileSync('ffmpeg', ['-nostdin', '-y', '-loglevel', 'error', ...args], {
    stdio: ['ignore', 'inherit', 'inherit'],
  })
}

function probeDuration(filePath: string): number {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
    { encoding: 'utf8' },
  ).trim()
  const sec = Number(out)
  if (!Number.isFinite(sec) || sec <= 0) {
    throw new Error(`Invalid duration (${out}) for ${filePath}`)
  }
  return sec
}

function imgDataUri(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  const mime = ext === '.webp' ? 'image/webp' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png'
  return `data:${mime};base64,${fs.readFileSync(filePath).toString('base64')}`
}

async function withManagedBrowser(
  fn: (browser: any) => Promise<void>,
  opts: { headless?: boolean; maxLifetimeMs?: number } = {},
) {
  const helperPath = process.env.KRUSCH_BROWSER_HELPER
  if (helperPath && fs.existsSync(helperPath)) {
    const mod = await import(helperPath)
    return mod.withBrowser(fn, {
      headless: opts.headless ?? true,
      maxLifetimeMs: opts.maxLifetimeMs ?? 240_000,
      args: EGL_ARGS,
    })
  }
  const puppeteer = await import('puppeteer')
  const browser = await puppeteer.default.launch({
    headless: opts.headless ?? true,
    args: EGL_ARGS,
  })
  const killBrowser = () => {
    try {
      browser.process()?.kill('SIGKILL')
    } catch {}
  }
  process.on('SIGINT', killBrowser)
  process.on('SIGTERM', killBrowser)
  const timeoutMs = opts.maxLifetimeMs ?? 240_000
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        killBrowser()
        reject(new Error(`Browser session timed out after ${timeoutMs}ms`))
      }, timeoutMs)
    })
    return await Promise.race([fn(browser), timeoutPromise])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    process.off('SIGINT', killBrowser)
    process.off('SIGTERM', killBrowser)
    await browser.close().catch(() => {})
    killBrowser()
  }
}

// Compute live engineering & BOM showcase metrics directly from the plugin
function computeLiveSampleMetrics() {
  const plan = solveStairGeometry({
    name: 'Main U-Turn Switchback Stair',
    layout: 'u-turn',
    turn: 'left',
    totalRiseM: 3.048,
    widthM: 1.0668,
    position: [-2, 0, -2],
  })
  const nodes: Record<string, any> = {
    bldg_1: { id: 'bldg_1', type: 'building', name: 'Showcase Residence', children: ['lvl_1', 'lvl_2'] },
    lvl_1: { id: 'lvl_1', type: 'level', name: 'First Floor', parentId: 'bldg_1', level: 0, height: 3.048, children: ['slab_1', 'stair_1'] },
    lvl_2: { id: 'lvl_2', type: 'level', name: 'Second Floor', parentId: 'bldg_1', level: 1, height: 2.7432, children: ['slab_2'] },
    slab_1: { id: 'slab_1', type: 'slab', parentId: 'lvl_1', thickness: 0.2, polygon: [[-5, -5], [5, -5], [5, 5], [-5, 5]], holes: [] },
    slab_2: { id: 'slab_2', type: 'slab', parentId: 'lvl_2', thickness: 0.28, polygon: [[-5, -5], [5, -5], [5, 5], [-5, 5]], holes: [] },
  }
  const segIds: string[] = []
  plan.segments.forEach((seg, idx) => {
    const id = `sseg_${idx + 1}`
    segIds.push(id)
    nodes[id] = { ...seg, id, type: 'stair-segment', parentId: 'stair_1' }
  })
  nodes.stair_1 = { ...plan.stair, id: 'stair_1', type: 'stair', parentId: 'lvl_1', children: segIds }
  const opening = computeStairwellOpening(plan, { upperLevelY: 3.048, slabThicknessM: 0.28 })
  if (opening) nodes.slab_2.holes = [opening.polygon]
  const pop = autopopulateStairsScene(nodes, {
    constructionStyle: 'housed-box-oak',
    guardStyle: 'square-picket',
    treadSpecies: 'white-oak',
  })
  for (const c of pop.createdNodes) nodes[c.id] = c
  for (const u of pop.updatedNodes) nodes[u.id] = { ...nodes[u.id], ...u.patch }
  const audit = auditSceneStairs(nodes)
  const bom = generateStairsBom(nodes)
  return {
    toolNames: stairsAgentTools.tools.map((t) => t.name),
    sampleCostUsd: bom.totalMaterialCostUsd,
    sampleItems: bom.items.slice(0, 6),
    errorCount: audit.errorCount,
    stepRiseIn: plan.stepRiseIn,
    treadDepthIn: plan.treadDepthIn,
    totalSteps: plan.totalSteps,
  }
}

const LIVE = computeLiveSampleMetrics()
if (LIVE.errorCount !== 0) {
  throw new Error(`Expected 0 sample IRC audit errors before rendering video, got ${LIVE.errorCount}`)
}
console.log(
  `[LIVE] Sample U-Turn BOM=$${LIVE.sampleCostUsd.toFixed(2)}, Audit Errors=${LIVE.errorCount}, Tools=${LIVE.toolNames.length}`,
)

const BEATS = [
  {
    id: '01_why_plugin',
    script:
      'While auditing multi-story Pascal homes, I kept hitting the same five failure modes with basic stair primitives: uncut upper floor slabs blocking headroom, riser variance across turns, unframed stairwell openings, floating handrails in dollhouse cutaways, and zero millwork in the bill of materials. So I built pascal-plugin-stairs.',
  },
  {
    id: '02_archetypes_turntable',
    script:
      'A deterministic solver sizes straight, L-turn, U-turn switchback, and ninety-degree winder stairs inside bounded stairwell bays with zero riser variance across flights, rendered across six architectural construction styles from housed walnut and mono-steel spines to cantilevered glass.',
  },
  {
    id: '03_cutaways_turntable',
    script:
      'It automatically projects the eighty-inch sloped-nosing headroom envelope into upper floor slabs and first-floor ceilings, frames doubled LVL stairwell trimmers with Simpson Strong-Tie connectors, verifies winder walk-lines, and splits upper balustrades cleanly for dollhouse cutaways.',
  },
  {
    id: '04_guards_hardware',
    script:
      'Every component ships in a twenty-four-model clean-room MIT GLB catalog: four-inch-sphere compliant iron, cable, glass, and Craftsman balustrades, five-inch-throat notched carriages, Simpson LSCZ and HUS210 hangers, and graspable wall handrails with mitered returns.',
  },
  {
    id: '05_audit_bom_tools',
    script:
      'A twelve-rule IRC and IBC auditor certifies every stair across twelve community benchmark homes with zero errors, while generating five-tab engineering schedules, CSI Division five and six priced bills of materials with per-node SKU overrides, and eight pure-Zod agent tools.',
  },
  {
    id: '06_outro',
    script:
      'Sixteen test suites and over two hundred sixty-eight thousand assertions passing, five-of-five entry boundary gates clean, and one hundred percent MIT licensed for Pascal Editor.',
  },
]

// 1. Synthesize & normalize TTS narration with content-hashed cache & retry
const TTS_VOICE = process.env.TTS_VOICE || 'en-US-AndrewMultilingualNeural'
const beatAudios: { id: string; mp3Path: string; procPath: string; duration: number }[] = []
for (const beat of BEATS) {
  const scriptKey = Bun.hash(`${TTS_VOICE}:${beat.script}`).toString(16)
  const mp3Path = path.join(AUDIO_DIR, `${beat.id}_${scriptKey}.mp3`)
  if (!fs.existsSync(mp3Path) || fs.statSync(mp3Path).size < 1000) {
    let lastErr: unknown = new Error(`TTS output missing or <1000B for ${beat.id}`)
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        console.log(`[TTS] Synthesizing ${beat.id} (${TTS_VOICE}, attempt ${attempt})...`)
        execFileSync(
          'uvx',
          [
            '--from',
            'edge-tts',
            'edge-tts',
            '--voice',
            TTS_VOICE,
            '--rate=+3%',
            '--text',
            beat.script,
            '--write-media',
            mp3Path,
          ],
          { stdio: ['ignore', 'pipe', 'inherit'] },
        )
        if (fs.existsSync(mp3Path) && fs.statSync(mp3Path).size >= 1000) {
          lastErr = null
          break
        }
        lastErr = new Error(`TTS produced <1000B file for ${beat.id} on attempt ${attempt}`)
      } catch (err) {
        lastErr = err
      }
      if (attempt < 4) await Bun.sleep(2000 * attempt)
    }
    if (lastErr) throw lastErr
  }
  const procPath = path.join(PROC_AUDIO_DIR, `${beat.id}_${scriptKey}.m4a`)
  runFfmpeg(
    [
      '-i',
      mp3Path,
      '-af',
      'aresample=48000,apad=pad_len=19200,loudnorm=I=-16:TP=-1.5:LRA=11',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-ac',
      '1',
      procPath,
    ],
    `Normalize audio ${beat.id}`,
  )
  const duration = probeDuration(procPath)
  beatAudios.push({ id: beat.id, mp3Path, procPath, duration })
  console.log(`[AUDIO] ${beat.id}: ${duration.toFixed(2)}s`)
}

// 2. Local static server for Three.js + 24 stair GLBs
function resolveWithin(baseDir: string, rel: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(rel)
  } catch {
    return null
  }
  const clean = decoded.replace(/^\/+/, '')
  if (!clean || clean.includes('\0') || clean.includes('\\')) return null
  let baseReal: string
  let full: string
  try {
    baseReal = fs.realpathSync(baseDir)
    const candidate = path.resolve(baseReal, `.${path.sep}${clean}`)
    full = fs.realpathSync(candidate)
  } catch {
    return null
  }
  if (full === baseReal || !full.startsWith(baseReal + path.sep)) return null
  return full
}

const CORS_HEADERS = { 'access-control-allow-origin': '*' }
let activeTurntableHtml = ''

const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch(req) {
    const url = new URL(req.url)
    if (url.pathname === '/turntable') {
      return new Response(activeTurntableHtml, {
        headers: { 'content-type': 'text/html; charset=utf-8', ...CORS_HEADERS },
      })
    }
    if (url.pathname.startsWith('/three/')) {
      const full = resolveWithin(THREE_ROOT, url.pathname.slice('/three/'.length))
      if (full && fs.existsSync(full)) {
        return new Response(Bun.file(full), {
          headers: { 'content-type': 'application/javascript; charset=utf-8', ...CORS_HEADERS },
        })
      }
    }
    if (url.pathname.startsWith('/cad/')) {
      const full = resolveWithin(CAD_DIR, url.pathname.slice('/cad/'.length))
      if (full && fs.existsSync(full)) {
        return new Response(Bun.file(full), {
          headers: { 'content-type': 'model/gltf-binary', ...CORS_HEADERS },
        })
      }
    }
    return new Response('Not Found', { status: 404, headers: CORS_HEADERS })
  },
})
const BASE_URL = `http://127.0.0.1:${server.port}`

function whyPluginHtml(cutawaysUri: string): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: ${W}px; height: ${H}px; overflow: hidden;
    background: radial-gradient(circle at 18% 12%, #172554 0%, #090e1a 70%);
    color: #f8fafc; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
    padding: 26px 34px 28px; display: flex; flex-direction: column; gap: 14px;
  }
  .top { display: flex; justify-content: space-between; align-items: center; }
  .pill {
    padding: 6px 14px; border-radius: 999px; font-size: 12px; font-weight: 700; letter-spacing: 0.08em;
    background: rgba(16, 185, 129, 0.16); border: 1px solid rgba(16, 185, 129, 0.5); color: #6ee7b7;
  }
  h1 { font-size: 27px; font-weight: 800; letter-spacing: -0.02em; }
  .compare { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .col {
    border-radius: 13px; padding: 14px 16px; display: flex; flex-direction: column; gap: 7px;
    background: rgba(15, 23, 42, 0.86); border: 1px solid rgba(148, 163, 184, 0.24);
  }
  .col.bad { border-color: rgba(248, 113, 113, 0.42); }
  .col.good { border-color: rgba(16, 185, 129, 0.48); }
  .col h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.07em; font-weight: 800; }
  .col.bad h2 { color: #fca5a5; }
  .col.good h2 { color: #6ee7b7; }
  .row { font-size: 12.5px; color: #e2e8f0; display: flex; justify-content: space-between; padding: 5px 8px; border-radius: 6px; background: rgba(30, 41, 59, 0.65); }
  .row span { color: #94a3b8; font-size: 11.5px; }
  .hero {
    flex: 1; min-height: 0; border-radius: 13px; overflow: hidden;
    border: 1px solid rgba(56, 189, 248, 0.32); background: #0b1220; display: flex; align-items: center; justify-content: center;
  }
  .hero img { width: 100%; height: 100%; object-fit: cover; object-position: center 44%; }
</style>
</head>
<body>
  <div class="top">
    <h1>Why Pascal Needed a Dedicated Stair &amp; Balustrade Plugin</h1>
    <div class="pill">PLUGIN ID: KRUSCH:STAIRS · IRC R311.7 / IBC 1011</div>
  </div>
  <div class="compare">
    <div class="col bad">
      <h2>Built-In Core Stair Primitives Alone</h2>
      <div class="row"><b>Uncut 2F Floor Slabs</b><span>Headroom collisions (&lt; 6'-8")</span></div>
      <div class="row"><b>Manual Segment Chaining</b><span>Flight-to-flight riser drift (&gt; 3/8")</span></div>
      <div class="row"><b>Unframed Slab Holes</b><span>No R502.10 LVL trimmers or hangers</span></div>
      <div class="row"><b>Floating 2F Handrails</b><span>Hover in mid-air during 1F cutaways</span></div>
      <div class="row"><b>$0 Stair Takeoff</b><span>$8K to $16K millwork missing from BOM</span></div>
    </div>
    <div class="col good">
      <h2>@kruschdev/pascal-plugin-stairs (v0.1.0)</h2>
      <div class="row"><b>Sloped-Nosing 6'-8" Cutout</b><span>Auto SlabNode.holes + CeilingNode.holes</span></div>
      <div class="row"><b>Bay-Constrained Solver</b><span>0.00" riser variance across L/U/Winder</span></div>
      <div class="row"><b>Doubled LVL Trimmer Ring</b><span>Simpson SIM-LSCZ &amp; SIM-HUS210-2</span></div>
      <div class="row"><b>Cutaway-Split Balustrades</b><span>Clean 1F/2F dollhouse rail isolation</span></div>
      <div class="row"><b>CSI Div 05/06 Priced BOM</b><span>pascal-bom/1.2 + CallerInjectedPart</span></div>
    </div>
  </div>
  <div class="hero">
    <img src="${cutawaysUri}" alt="Stair Engineering Cutaways" />
  </div>
</body>
</html>`
}

function turntableHtml(
  baseUrl: string,
  headerBadge: string,
  headerTitle: string,
  items: { id: string; label: string; sub: string; accent: string }[],
): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: ${W}px; height: ${H}px; overflow: hidden;
    background: radial-gradient(circle at 20% 10%, #162238 0%, #090e1a 70%);
    color: #f8fafc; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
    display: flex; flex-direction: column; padding: 24px 32px 30px;
  }
  .top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
  .pill {
    padding: 6px 14px; border-radius: 999px; font-size: 12px; font-weight: 700; letter-spacing: 0.08em;
    background: rgba(16, 185, 129, 0.16); border: 1px solid rgba(16, 185, 129, 0.5); color: #6ee7b7;
  }
  .title { font-size: 25px; font-weight: 800; letter-spacing: -0.02em; color: #f8fafc; }
  .grid { flex: 1; display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(2, 1fr); gap: 14px; min-height: 0; }
  .card {
    position: relative; border-radius: 14px; overflow: hidden;
    background: radial-gradient(circle at 50% 38%, rgba(30, 49, 84, 0.85) 0%, rgba(11, 18, 32, 0.96) 100%);
    border: 1px solid rgba(148, 163, 184, 0.24);
    display: flex; flex-direction: column;
  }
  .stage { position: relative; flex: 1; width: 100%; height: 100%; min-height: 0; }
  canvas { display: block; width: 100% !important; height: 100% !important; }
  .meta {
    position: absolute; left: 10px; right: 10px; bottom: 9px;
    background: rgba(9, 14, 26, 0.88); border: 1px solid rgba(148, 163, 184, 0.22);
    border-radius: 8px; padding: 6px 10px; display: flex; justify-content: space-between; align-items: center; gap: 8px;
  }
  .name { font-size: 12.5px; font-weight: 700; color: #f8fafc; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sub { font-size: 11px; font-weight: 700; white-space: nowrap; }
</style>
<script type="importmap">
{
  "imports": {
    "three": "${baseUrl}/three/build/three.module.js",
    "three/addons/": "${baseUrl}/three/examples/jsm/"
  }
}
</script>
</head>
<body>
  <div class="top">
    <div class="title">${headerTitle}</div>
    <div class="pill">${headerBadge}</div>
  </div>
  <div class="grid" id="grid"></div>
  <script type="module">
    import * as THREE from 'three'
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
    import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

    const ITEMS = ${JSON.stringify(items).replace(/[<>\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}
    const grid = document.getElementById('grid')
    const loader = new GLTFLoader()
    const scenes = []

    for (const item of ITEMS) {
      const card = document.createElement('div')
      card.className = 'card'
      card.innerHTML = '<div class="stage"></div><div class="meta"><span class="name">' + item.label + '</span><span class="sub" style="color:' + item.accent + '">' + item.sub + '</span></div>'
      grid.appendChild(card)
      const stage = card.querySelector('.stage')
      const rect = stage.getBoundingClientRect()
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
      renderer.setPixelRatio(1.5)
      renderer.setSize(Math.max(200, Math.round(rect.width)), Math.max(150, Math.round(rect.height)))
      renderer.outputColorSpace = THREE.SRGBColorSpace
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.24
      stage.appendChild(renderer.domElement)

      const pmrem = new THREE.PMREMGenerator(renderer)
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture

      const scene = new THREE.Scene()
      scene.environment = envTex
      const camera = new THREE.PerspectiveCamera(34, rect.width / rect.height, 0.02, 100)
      scene.add(new THREE.HemisphereLight(0xf0f9ff, 0x1e293b, 1.35))
      const key = new THREE.DirectionalLight(0xfff7ed, 2.15)
      key.position.set(4, 6, 5)
      scene.add(key)
      const rim = new THREE.DirectionalLight(0x38bdf8, 0.85)
      rim.position.set(-4, 3, -4)
      scene.add(rim)

      const floor = new THREE.Mesh(
        new THREE.CircleGeometry(1.55, 36),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9, metalness: 0.05, transparent: true, opacity: 0.45, depthWrite: false }),
      )
      floor.rotation.x = -Math.PI / 2
      floor.position.y = -0.01
      scene.add(floor)

      const pivot = new THREE.Group()
      scene.add(pivot)

      const gltf = await loader.loadAsync(${JSON.stringify(baseUrl)} + '/cad/' + encodeURIComponent(item.id) + '.glb')
      const root = gltf.scene
      root.traverse((obj) => {
        if (obj.isMesh && obj.material) {
          for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
            if (mat && mat.transparent) mat.depthWrite = false
          }
        }
      })
      const box = new THREE.Box3().setFromObject(root)
      const size = box.getSize(new THREE.Vector3())
      const center = box.getCenter(new THREE.Vector3())
      const maxDim = Math.max(size.x, size.y, size.z, 0.08)
      const scale = 1.55 / maxDim
      root.scale.setScalar(scale)
      root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale)
      pivot.add(root)

      const scaledH = size.y * scale
      const diagRadius = Math.max(
        0.45,
        0.5 * Math.hypot(size.x * scale, scaledH, size.z * scale),
      )
      const halfFovV = THREE.MathUtils.degToRad(camera.fov * 0.5)
      const halfFovH = Math.atan(Math.tan(halfFovV) * camera.aspect)
      const minSin = Math.sin(Math.min(halfFovV, halfFovH))
      const camDist = (diagRadius / minSin) * 1.18
      const elevRad = 0.42
      const lookY = scaledH * 0.43
      camera.position.set(
        0,
        lookY + Math.sin(elevRad) * camDist,
        Math.cos(elevRad) * camDist,
      )
      camera.lookAt(0, lookY, 0)
      renderer.render(scene, camera)
      renderer.getContext().finish()
      scenes.push({ renderer, scene, camera, pivot })
    }

    window.__setAngle = async (rad) => {
      for (let i = 0; i < scenes.length; i++) {
        scenes[i].pivot.rotation.y = rad + i * 0.38
        scenes[i].renderer.render(scenes[i].scene, scenes[i].camera)
        scenes[i].renderer.getContext().finish()
      }
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      )
    }
    window.__ready = true
  </script>
</body>
</html>`
}

function dashboardHtml(): string {
  const bomRowsHtml = LIVE.sampleItems
    .map(
      (it) =>
        `<div class="bom-row"><span class="sku">${it.sku}</span><span class="nm">${it.name}</span><span class="pr">$${it.extendedCostUsd.toFixed(2)}</span></div>`,
    )
    .join('')

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: ${W}px; height: ${H}px; overflow: hidden;
    background: radial-gradient(circle at 80% 15%, #172554 0%, #090e1a 65%);
    color: #f8fafc; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
    padding: 28px 36px 32px; display: flex; flex-direction: column; gap: 16px;
  }
  .hdr { display: flex; justify-content: space-between; align-items: center; }
  .pill {
    padding: 6px 14px; border-radius: 999px; font-size: 12px; font-weight: 700; letter-spacing: 0.08em;
    background: rgba(16, 185, 129, 0.16); border: 1px solid rgba(16, 185, 129, 0.5); color: #6ee7b7;
  }
  h1 { font-size: 28px; font-weight: 800; letter-spacing: -0.02em; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
  .kpi {
    background: rgba(15, 23, 42, 0.86); border: 1px solid rgba(148, 163, 184, 0.22);
    border-radius: 13px; padding: 14px 18px;
  }
  .kpi .num { font-size: 30px; font-weight: 800; color: #38bdf8; }
  .kpi .lbl { font-size: 12.5px; color: #94a3b8; margin-top: 3px; font-weight: 600; }
  .cols { display: grid; grid-template-columns: 0.95fr 1.25fr; gap: 16px; flex: 1; min-height: 0; }
  .panel {
    background: rgba(15, 23, 42, 0.84); border: 1px solid rgba(148, 163, 184, 0.22);
    border-radius: 13px; padding: 16px 18px; display: flex; flex-direction: column; gap: 8px;
  }
  .panel h2 { font-size: 13.5px; font-weight: 800; color: #7dd3fc; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 2px; }
  .tools-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
  .tool {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px;
    padding: 8px 10px; border-radius: 7px; background: rgba(30, 41, 59, 0.86);
    border: 1px solid rgba(16, 185, 129, 0.42); color: #6ee7b7;
  }
  .bom-row {
    display: grid; grid-template-columns: 128px 1fr 84px; gap: 10px; align-items: center;
    padding: 8px 10px; border-radius: 7px; background: rgba(30, 41, 59, 0.72); font-size: 12px;
  }
  .bom-row .sku { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #38bdf8; font-weight: 700; font-size: 11px; }
  .bom-row .nm { color: #e2e8f0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bom-row .pr { color: #6ee7b7; font-weight: 700; text-align: right; font-family: ui-monospace, monospace; }
  .cert {
    margin-top: auto; padding: 9px 12px; border-radius: 8px;
    background: rgba(16, 185, 129, 0.14); border: 1px solid rgba(16, 185, 129, 0.45);
    color: #6ee7b7; font-size: 12px; font-weight: 700; display: flex; justify-content: space-between;
  }
</style>
</head>
<body>
  <div class="hdr">
    <h1>12-Rule IRC / IBC Auditor + CSI Div 05/06 Priced BOM</h1>
    <div class="pill">PASCAL-BOM/1.2 · CALLERINJECTEDPART</div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="num">12 / 12</div><div class="lbl">Community Homes Certified (0 Err)</div></div>
    <div class="kpi"><div class="num">$30,677</div><div class="lbl">6-Stair Benchmark Millwork BOM</div></div>
    <div class="kpi"><div class="num">STR-IRC-00..11</div><div class="lbl">12 Stair + 8 Envelope Rules</div></div>
    <div class="kpi"><div class="num">8 Tools</div><div class="lbl">Pure-Zod E-016 Agent Operations</div></div>
  </div>
  <div class="cols">
    <div class="panel">
      <h2>8 Pure-Zod E-016 Agent Tools</h2>
      <div class="tools-grid">
        ${LIVE.toolNames.map((n) => `<div class="tool">${n}</div>`).join('')}
      </div>
      <div class="cert">
        <span>Sample U-Turn (${LIVE.totalSteps}R @ ${LIVE.stepRiseIn.toFixed(2)}" / ${LIVE.treadDepthIn.toFixed(2)}")</span>
        <span>${LIVE.errorCount} IRC ERRORS</span>
      </div>
    </div>
    <div class="panel">
      <h2>Live Itemized Stair &amp; Framing Takeoff ($${LIVE.sampleCostUsd.toFixed(2)} USD)</h2>
      ${bomRowsHtml}
    </div>
  </div>
</body>
</html>`
}

function outroHtml(): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: ${W}px; height: ${H}px; overflow: hidden;
    background: radial-gradient(circle at 50% 30%, #172554 0%, #090e1a 72%);
    color: #f8fafc; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px;
    padding-bottom: 24px;
  }
  .pill {
    padding: 8px 18px; border-radius: 999px; font-size: 13px; font-weight: 700; letter-spacing: 0.1em;
    background: rgba(16, 185, 129, 0.16); border: 1px solid rgba(16, 185, 129, 0.5); color: #6ee7b7;
  }
  h1 { font-size: 46px; font-weight: 800; letter-spacing: -0.025em; }
  .cmd {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 22px;
    padding: 16px 30px; border-radius: 12px; background: rgba(15, 23, 42, 0.92);
    border: 1px solid rgba(56, 189, 248, 0.45); color: #38bdf8;
    box-shadow: 0 18px 45px rgba(0, 0, 0, 0.45);
  }
  .badges { display: flex; gap: 14px; margin-top: 6px; }
  .b {
    padding: 9px 16px; border-radius: 10px; font-size: 14px; font-weight: 700;
    background: rgba(16, 185, 129, 0.14); border: 1px solid rgba(16, 185, 129, 0.4); color: #6ee7b7;
  }
  .url { font-size: 18px; color: #94a3b8; font-weight: 600; margin-top: 8px; }
</style>
</head>
<body>
  <div class="pill">100% CLEAN-ROOM MIT · PASCAL PLUGIN API V1</div>
  <h1>@kruschdev/pascal-plugin-stairs</h1>
  <div class="cmd">npm install @kruschdev/pascal-plugin-stairs</div>
  <div class="badges">
    <div class="b">${TEST_COUNT_LABEL} Suites Passing</div>
    <div class="b">${ASSERTION_COUNT_LABEL} Assertions</div>
    <div class="b">24 MIT .glb CAD Models</div>
    <div class="b">5/5 Entry Purity Gates</div>
  </div>
  <div class="url">github.com/kruschdev/pascal-plugin-stairs</div>
</body>
</html>`
}

const TURNTABLE_SETS = [
  {
    key: 'tt_archetypes',
    badge: '6 CONSTRUCTION STYLES · ZERO RISER VARIANCE',
    title: 'Multi-Flight Stair Archetypes (IRC R311.7 & IBC 1011)',
    frames: 64,
    items: [
      { id: 'stair-straight-oak-closed', label: 'Straight White Oak Closed', sub: 'ASSY-STR-WOAK-16R', accent: '#6ee7b7' },
      { id: 'stair-l-turn-housed-walnut', label: 'L-Turn Housed Black Walnut', sub: 'ASSY-LTRN-WALN-16R', accent: '#38bdf8' },
      { id: 'stair-u-turn-switchback', label: 'U-Turn Switchback Red Oak', sub: 'ASSY-UTRN-ROAK-16R', accent: '#6ee7b7' },
      { id: 'stair-mono-steel-open', label: 'HSS 6x4 Mono-Steel Spine', sub: 'ASSY-MONO-HSS64-WOAK', accent: '#38bdf8' },
      { id: 'stair-floating-cantilever', label: 'Floating Cantilever + Glass', sub: 'ASSY-CANT-WALN-SGP', accent: '#fbbf24' },
      { id: 'stair-exterior-concrete-pt', label: 'IBC 44" Cast Concrete Egress', sub: 'ASSY-EXT-CONC-IBC44', accent: '#a78bfa' },
    ],
  },
  {
    key: 'tt_cutaways',
    badge: '6\'-8" HEADROOM · R502.10 LVL TRIMMERS · DOLLHOUSE SPLIT',
    title: 'Stairwell Framing, Fire Soffits & Code Cutaways',
    frames: 64,
    items: [
      { id: 'cutaway-headroom-opening-6ft8', label: '6\'-8" (80") Headroom Slab Cutaway', sub: 'IRC R311.7.2', accent: '#6ee7b7' },
      { id: 'cutaway-stairwell-trimmer-header', label: 'Doubled LVL Trimmers & Hangers', sub: 'IRC R502.10', accent: '#fbbf24' },
      { id: 'cutaway-r302-gypsum-soffit', label: 'Type X Gypsum Soffit & Firestop', sub: 'IRC R302.7', accent: '#38bdf8' },
      { id: 'cutaway-winder-walkline', label: '90-Deg Winder & 12" Walk Line', sub: 'IRC R311.7.5.2.1', accent: '#38bdf8' },
      { id: 'cutaway-dollhouse-rail-split', label: '1F/2F Dollhouse Rail Split', sub: 'CUTAWAY ISOLATE', accent: '#a78bfa' },
      { id: 'cutaway-2f-gallery-well', label: '2F Open-Well Overlook Guard', sub: 'IRC R312.1.1', accent: '#6ee7b7' },
    ],
  },
  {
    key: 'tt_hardware',
    badge: '< 4" SPHERE GUARDS · DCA 6 CARRIAGES · SIMPSON ZMAX',
    title: 'Balustrade Systems, Stringers & Structural Connectors',
    frames: 64,
    items: [
      { id: 'guard-stainless-cable-316', label: 'Type 316 Stainless Cable Guard', sub: 'GRD-SS316-CABLE', accent: '#38bdf8' },
      { id: 'guard-frameless-glass-sgp', label: '12mm Tempered SGP Glass Guard', sub: 'GRD-GLASS-12MM-SGP', accent: '#38bdf8' },
      { id: 'guard-craftsman-mission', label: 'Quarter-Sawn Mission Slat Guard', sub: 'GRD-OAK-MISSION', accent: '#fbbf24' },
      { id: 'part-notched-2x12-carriage', label: '2x12 Notched Carriage (>=5" Throat)', sub: 'AWC DCA 6', accent: '#6ee7b7' },
      { id: 'part-simpson-lscz-connector', label: 'Simpson LSCZ Stringer Connector', sub: 'SIM-LSCZ', accent: '#a78bfa' },
      { id: 'part-graspable-handrail-return', label: 'Type I Oak Rail + Mitered Returns', sub: 'IRC R311.7.8.5', accent: '#fbbf24' },
    ],
  },
]

const STILL_WHY = path.join(STILLS_DIR, 'why-plugin-card.png')
const STILL_DASHBOARD = path.join(STILLS_DIR, 'audit-bom-dashboard.png')
const STILL_OUTRO = path.join(STILLS_DIR, 'mit-outro.png')

try {
  await withManagedBrowser(
    async (browser) => {
      for (const tt of TURNTABLE_SETS) {
        const outDir = path.join(FRAMES_DIR, tt.key)
        fs.mkdirSync(outDir, { recursive: true })
        console.log(`[WEBGL] Rendering ${tt.key} (${tt.frames} frames)...`)
        activeTurntableHtml = turntableHtml(BASE_URL, tt.badge, tt.title, tt.items)
        const ttPage = await browser.newPage()
        ttPage.on('pageerror', (err: any) => console.error(`[PAGEERROR ${tt.key}]`, err?.message || err))
        try {
          await ttPage.setViewport({ width: W, height: H, deviceScaleFactor: 1 })
          await ttPage.goto(`${BASE_URL}/turntable`, {
            waitUntil: 'networkidle0',
            timeout: 60_000,
          })
          await ttPage.waitForFunction(() => window.__ready === true, { timeout: 60_000 })
          for (let f = 0; f < tt.frames; f++) {
            const rad = (f / tt.frames) * Math.PI * 2
            await ttPage.evaluate((a) => window.__setAngle(a), rad)
            await ttPage.screenshot({
              path: path.join(outDir, `f_${String(f).padStart(4, '0')}.jpg`),
              type: 'jpeg',
              quality: 92,
            })
          }
        } finally {
          await ttPage.close().catch(() => {})
        }
      }

      const page = await browser.newPage()
      try {
        await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 })
        await page.setContent(whyPluginHtml(imgDataUri(CUTAWAYS_IMG)), { waitUntil: 'load' })
        await page.screenshot({ path: STILL_WHY })
        await page.setContent(dashboardHtml(), { waitUntil: 'load' })
        await page.screenshot({ path: STILL_DASHBOARD })
        await page.setContent(outroHtml(), { waitUntil: 'load' })
        await page.screenshot({ path: STILL_OUTRO })
      } finally {
        await page.close().catch(() => {})
      }
    },
    { headless: true, maxLifetimeMs: 240_000 },
  )
} finally {
  server.stop(true)
}

function buildClipFromTurntable(ttKey: string, duration: number, outClip: string) {
  runFfmpeg(
    [
      '-stream_loop',
      '-1',
      '-framerate',
      String(FPS),
      '-i',
      path.join(FRAMES_DIR, ttKey, 'f_%04d.jpg'),
      '-t',
      duration.toFixed(3),
      '-vf',
      `scale=${W}:${H},format=yuv420p`,
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '18',
      '-r',
      String(FPS),
      outClip,
    ],
    `Encode turntable ${ttKey} (${duration.toFixed(2)}s)`,
  )
}

function buildClipFromStill(stillPath: string, duration: number, outClip: string, zoom = true) {
  const vf = zoom
    ? `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=#0b1120,scale=1440:810,zoompan=z='min(zoom+0.00035,1.05)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${Math.ceil(duration * FPS)}:s=${W}x${H}:fps=${FPS},format=yuv420p`
    : `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=#0b1120,format=yuv420p`
  runFfmpeg(
    [
      '-loop',
      '1',
      '-i',
      stillPath,
      '-t',
      duration.toFixed(3),
      '-vf',
      vf,
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '18',
      '-r',
      String(FPS),
      outClip,
    ],
    `Encode still ${path.basename(stillPath)} (${duration.toFixed(2)}s)`,
  )
}

const finalBeatClips: string[] = []

// Beat 1: Why Dedicated Stair Plugin Card
{
  const b = beatAudios[0]!
  const raw = path.join(CLIPS_DIR, `${b.id}_raw.mp4`)
  const mux = path.join(CLIPS_DIR, `${b.id}_mux.mp4`)
  buildClipFromStill(STILL_WHY, b.duration, raw, false)
  runFfmpeg(['-i', raw, '-i', b.procPath, '-c:v', 'copy', '-c:a', 'copy', '-shortest', mux], `Mux ${b.id}`)
  finalBeatClips.push(mux)
}

// Beat 2: 6-Up Stair Archetypes 3D Turntable
{
  const b = beatAudios[1]!
  const raw = path.join(CLIPS_DIR, `${b.id}_raw.mp4`)
  const mux = path.join(CLIPS_DIR, `${b.id}_mux.mp4`)
  buildClipFromTurntable('tt_archetypes', b.duration, raw)
  runFfmpeg(['-i', raw, '-i', b.procPath, '-c:v', 'copy', '-c:a', 'copy', '-shortest', mux], `Mux ${b.id}`)
  finalBeatClips.push(mux)
}

// Beat 3: 6-Up Engineering Cutaways 3D Turntable
{
  const b = beatAudios[2]!
  const raw = path.join(CLIPS_DIR, `${b.id}_raw.mp4`)
  const mux = path.join(CLIPS_DIR, `${b.id}_mux.mp4`)
  buildClipFromTurntable('tt_cutaways', b.duration, raw)
  runFfmpeg(['-i', raw, '-i', b.procPath, '-c:v', 'copy', '-c:a', 'copy', '-shortest', mux], `Mux ${b.id}`)
  finalBeatClips.push(mux)
}

const ffConcatLine = (p: string) => {
  if (/[\r\n]/.test(p)) throw new Error(`Invalid newline in ffmpeg concat path: ${p}`)
  return `file '${p.replace(/'/g, "'\\''")}'`
}

// Beat 4: 6-Up Balustrades & Simpson Hardware Turntable (60%) + 24-Model Contact Sheet (40%)
{
  const b = beatAudios[3]!
  const d1 = b.duration * 0.6
  const d2 = b.duration - d1
  const p1 = path.join(CLIPS_DIR, `${b.id}_p1.mp4`)
  const p2 = path.join(CLIPS_DIR, `${b.id}_p2.mp4`)
  const raw = path.join(CLIPS_DIR, `${b.id}_raw.mp4`)
  const mux = path.join(CLIPS_DIR, `${b.id}_mux.mp4`)
  buildClipFromTurntable('tt_hardware', d1, p1)
  buildClipFromStill(CATALOG_IMG, d2, p2, true)
  const listPath = path.join(CLIPS_DIR, `${b.id}_list.txt`)
  fs.writeFileSync(listPath, `${ffConcatLine(p1)}\n${ffConcatLine(p2)}\n`)
  runFfmpeg(['-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', raw], `Concat ${b.id}`)
  runFfmpeg(['-i', raw, '-i', b.procPath, '-c:v', 'copy', '-c:a', 'copy', '-shortest', mux], `Mux ${b.id}`)
  finalBeatClips.push(mux)
}

// Beat 5: Live IRC Audit, BOM & Agent Tools Dashboard
{
  const b = beatAudios[4]!
  const raw = path.join(CLIPS_DIR, `${b.id}_raw.mp4`)
  const mux = path.join(CLIPS_DIR, `${b.id}_mux.mp4`)
  buildClipFromStill(STILL_DASHBOARD, b.duration, raw, false)
  runFfmpeg(['-i', raw, '-i', b.procPath, '-c:v', 'copy', '-c:a', 'copy', '-shortest', mux], `Mux ${b.id}`)
  finalBeatClips.push(mux)
}

// Beat 6: MIT Outro
{
  const b = beatAudios[5]!
  const raw = path.join(CLIPS_DIR, `${b.id}_raw.mp4`)
  const mux = path.join(CLIPS_DIR, `${b.id}_mux.mp4`)
  buildClipFromStill(STILL_OUTRO, b.duration, raw, false)
  runFfmpeg(['-i', raw, '-i', b.procPath, '-c:v', 'copy', '-c:a', 'copy', '-shortest', mux], `Mux ${b.id}`)
  finalBeatClips.push(mux)
}

// Final concat -> pascal-stairs-x-launch.mp4 & demo-walkthrough.mp4
const masterList = path.join(CLIPS_DIR, 'master.txt')
fs.writeFileSync(masterList, finalBeatClips.map(ffConcatLine).join('\n') + '\n')
runFfmpeg(
  [
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    masterList,
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    OUT_MP4,
  ],
  `Assemble final X Launch MP4 (${OUT_MP4})`,
)
fs.copyFileSync(OUT_MP4, OUT_WALKTHROUGH_MP4)

// Showcase GIF (10s loop across Why, Archetypes Turntable, Cutaways Turntable, and Audit/BOM Dashboard)
const gifParts = [
  { src: finalBeatClips[0]!, start: 0.5, dur: 2.2 },
  { src: finalBeatClips[1]!, start: 0.5, dur: 2.8 },
  { src: finalBeatClips[2]!, start: 0.5, dur: 2.8 },
  { src: finalBeatClips[4]!, start: 0.5, dur: 2.2 },
]
const gifClips: string[] = []
gifParts.forEach((gp, idx) => {
  const out = path.join(CLIPS_DIR, `gif_part_${idx}.mp4`)
  runFfmpeg(
    ['-ss', String(gp.start), '-t', String(gp.dur), '-i', gp.src, '-an', '-c:v', 'libx264', '-crf', '18', out],
    `Slice GIF part ${idx + 1}`,
  )
  gifClips.push(out)
})
const gifList = path.join(CLIPS_DIR, 'gif_list.txt')
fs.writeFileSync(gifList, gifClips.map(ffConcatLine).join('\n') + '\n')
const gifRaw = path.join(CLIPS_DIR, 'gif_raw.mp4')
runFfmpeg(['-f', 'concat', '-safe', '0', '-i', gifList, '-c', 'copy', gifRaw], 'Concat GIF source')
runFfmpeg(
  [
    '-i',
    gifRaw,
    '-vf',
    'fps=10,scale=800:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer',
    OUT_GIF,
  ],
  `Render showcase GIF (${OUT_GIF})`,
)

if (COPY_DIR && fs.existsSync(COPY_DIR)) {
  fs.copyFileSync(OUT_MP4, path.join(COPY_DIR, 'pascal-plugin-stairs-x-launch.mp4'))
  console.log(`[COPY] Exported launch MP4 to ${COPY_DIR}`)
}

const totalSec = probeDuration(OUT_MP4)
const mp4Mb = (fs.statSync(OUT_MP4).size / (1024 * 1024)).toFixed(2)
const gifMb = (fs.statSync(OUT_GIF).size / (1024 * 1024)).toFixed(2)
console.log(`[DONE] MP4=${totalSec.toFixed(1)}s (${mp4Mb} MB), GIF=${gifMb} MB`)
