/**
 * Renders a high-resolution 4-panel studio showcase (`assets/demo-stair-cutaways.png`, 1920x780)
 * of 4 flagship 3D Stair & Stairwell Engineering Cutaways via Three.js GLTFLoader in hardware-EGL Chrome.
 * Enforces anti-orphan SIGKILL teardown + bounded timeout (`INV-STR-06`).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = fileURLToPath(new URL('..', import.meta.url))
const cadDir = path.join(rootDir, 'assets', 'cad')
const threeDir = path.join(rootDir, 'node_modules', 'three')
const outImg = path.join(rootDir, 'assets', 'demo-stair-cutaways.png')

const REQUIRED_IDS = [
  'stair-u-turn-switchback',
  'cutaway-headroom-opening-6ft8',
  'cutaway-stairwell-trimmer-header',
  'stair-mono-steel-open',
] as const

for (const id of REQUIRED_IDS) {
  const glbPath = path.join(cadDir, `${id}.glb`)
  if (!fs.existsSync(glbPath) || fs.statSync(glbPath).size === 0) {
    console.error(`Missing or empty stair GLB: ${glbPath}. Run \`bun run export:cad\` first.`)
    process.exit(1)
  }
}

function resolveContainedPath(baseDir: string, rawRel: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(rawRel)
  } catch {
    return null
  }
  const base = path.resolve(baseDir)
  const full = path.resolve(base, decoded.replace(/^[/\\]+/, ''))
  if (full !== base && !full.startsWith(base + path.sep)) return null
  return full
}

const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 20px 24px;
    width: 1920px;
    height: 780px;
    overflow: hidden;
    background: #0b1220;
    color: #e2e8f0;
    font-family: system-ui, -apple-system, sans-serif;
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-bottom: 14px;
    padding-bottom: 10px;
    border-bottom: 1px solid rgba(148,163,184,0.22);
  }
  h1 { margin: 0; font-size: 20px; letter-spacing: -0.01em; }
  .sub { font-size: 12px; color: #94a3b8; font-weight: 600; }
  .grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 14px;
  }
  .panel {
    background: #111c32;
    border: 1px solid rgba(148,163,184,0.25);
    border-radius: 12px;
    overflow: hidden;
  }
  img {
    width: 100%;
    height: 598px;
    object-fit: cover;
    display: block;
    background: radial-gradient(circle at 50% 42%, #1e3154 0%, #0b1220 100%);
  }
  .cap { padding: 11px 14px; }
  .cap strong { display: block; font-size: 13px; color: #f8fafc; margin-bottom: 4px; }
  .cap span { font-size: 11px; color: #94a3b8; line-height: 1.35; display: block; }
</style>
<script type="importmap">
{
  "imports": {
    "three": "/three/build/three.module.js",
    "three/addons/": "/three/examples/jsm/"
  }
}
</script>
</head>
<body>
  <header>
    <h1>3D Stair &amp; Stairwell Engineering Cutaways: Multi-Flight Switchbacks, 6'-8" Headroom Cutouts, LVL Trimmers &amp; Mono-Steel</h1>
    <div class="sub">Clean-room MIT Three.js PBR geometry from @kruschdev/pascal-plugin-stairs/cad (24 binary .glb models · IRC R311.7 / R312.1 / R502.10)</div>
  </header>
  <div id="grid" class="grid"></div>
  <script type="module">
    import * as THREE from 'three';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

    const shots = [
      {
        id: 'stair-u-turn-switchback',
        title: '1. Bay-Constrained U-Turn Switchback (IRC R311.7)',
        sub: 'Zero-variance risers across lower/upper flights, half-space daylight landing, R302.7 gypsum soffit & cutaway-split guards',
        dir: [0.85, 0.56, 0.95],
        fitScale: 1.12,
      },
      {
        id: 'cutaway-headroom-opening-6ft8',
        title: '2. 6\\'-8" Headroom Slab Cutout & Walk-Off (IRC R311.7.2)',
        sub: 'Exact 2.032m headroom projection into SlabNode.holes + verified +0.35m solid arrival slab walk-off',
        dir: [0.92, 0.52, 0.88],
        fitScale: 1.14,
      },
      {
        id: 'cutaway-stairwell-trimmer-header',
        title: '3. Doubled LVL Trimmers, Headers & SIM-LSCZ (IRC R502.10)',
        sub: '(2) 1-3/4"x11-7/8" 2.0E LVL stairwell framing, HUS210-2 double-shear hangers, LSCZ stringer clips & R302.11(3) firestops',
        dir: [0.78, 0.68, 0.88],
        fitScale: 1.12,
      },
      {
        id: 'stair-mono-steel-open',
        title: '4. HSS 6x4 Mono-Steel Spine & Architectural Balustrades',
        sub: 'Powder-coated A500 steel spine, welded tread saddles, thick white-oak treads & <4" sphere guard compliance',
        dir: [0.88, 0.48, 0.96],
        fitScale: 1.12,
      },
    ];

    const grid = document.getElementById('grid');
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(2);
    renderer.setSize(460, 598);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.22;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    const loader = new GLTFLoader();

    for (const s of shots) {
      const scene = new THREE.Scene();
      scene.environment = envTex;
      scene.add(new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 1.35));
      const key = new THREE.DirectionalLight(0xfff7ed, 2.25);
      key.position.set(3.4, 5.2, 4.0);
      scene.add(key);
      const fill = new THREE.DirectionalLight(0x93c5fd, 0.85);
      fill.position.set(-3.0, 2.0, 2.5);
      scene.add(fill);
      const rim = new THREE.DirectionalLight(0xfde68a, 0.65);
      rim.position.set(-1.8, 2.6, -3.2);
      scene.add(rim);

      let gltf;
      try {
        gltf = await loader.loadAsync('/cad/' + s.id + '.glb');
      } catch (err) {
        await fetch('/glb-error', { method: 'POST', body: s.id + ': ' + String(err) });
        throw err;
      }
      gltf.scene.traverse((obj) => {
        if (obj.isMesh && obj.material) {
          for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
            if (mat && mat.transparent) mat.depthWrite = false;
          }
        }
      });
      scene.add(gltf.scene);
      gltf.scene.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(gltf.scene);
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      const radius = Math.max(0.25, 0.5 * Math.hypot(size.x, size.y, size.z));

      const fov = 35;
      const camera = new THREE.PerspectiveCamera(fov, 460 / 598, 0.04, Math.max(60, radius * 40));
      const halfV = THREE.MathUtils.degToRad(fov * 0.5);
      const halfH = Math.atan(Math.tan(halfV) * camera.aspect);
      const dir = new THREE.Vector3(s.dir[0], s.dir[1], s.dir[2]).normalize();
      const dist = (radius * s.fitScale) / Math.sin(Math.min(halfV, halfH));
      camera.position.copy(center).addScaledVector(dir, dist);
      camera.lookAt(center);
      renderer.render(scene, camera);
      const gl = renderer.getContext();
      gl.flush();
      gl.finish();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

      const card = document.createElement('div');
      card.className = 'panel';
      card.innerHTML =
        '<img src="' + renderer.domElement.toDataURL('image/png') + '" />' +
        '<div class="cap"><strong>' + s.title + '</strong><span>' + s.sub + '</span></div>';
      grid.appendChild(card);
    }
    document.title = 'DONE';
    await fetch('/done');
  </script>
</body>
</html>`

let cutawayDone = false
let cutawayGlbError = ''

const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(req) {
    const url = new URL(req.url)
    if (url.pathname === '/') {
      return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
    }
    if (url.pathname.startsWith('/three/')) {
      const full = resolveContainedPath(threeDir, url.pathname.slice('/three/'.length))
      if (full && fs.existsSync(full) && fs.statSync(full).isFile()) {
        return new Response(Bun.file(full), { headers: { 'content-type': 'application/javascript; charset=utf-8' } })
      }
    }
    if (url.pathname.startsWith('/cad/')) {
      const full = resolveContainedPath(cadDir, url.pathname.slice('/cad/'.length))
      if (full && fs.existsSync(full) && fs.statSync(full).isFile()) {
        return new Response(Bun.file(full))
      }
    }
    if (url.pathname === '/glb-error' && req.method === 'POST') {
      cutawayGlbError = await req.text()
      return new Response('ok')
    }
    if (url.pathname === '/done') {
      cutawayDone = true
      return new Response('ok')
    }
    return new Response('Not found', { status: 404 })
  },
})

const chromeBin = process.env.CHROME_BIN || '/usr/bin/google-chrome'
const angleBackend = process.env.CHROME_ANGLE || 'gl-egl'
const proc = Bun.spawn(
  [
    chromeBin,
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--use-gl=angle',
    `--use-angle=${angleBackend}`,
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--virtual-time-budget=25000',
    '--window-size=1920,780',
    `--screenshot=${outImg}`,
    `http://127.0.0.1:${server.port}/`,
  ],
  { stdout: 'ignore', stderr: 'pipe' },
)

const timeoutTimer = setTimeout(() => {
  try {
    proc.kill('SIGKILL')
  } catch {}
}, 60_000)

let code = -1
let stderr = ''
try {
  code = await proc.exited
  stderr = await new Response(proc.stderr).text()
} finally {
  clearTimeout(timeoutTimer)
  try {
    proc.kill('SIGKILL')
  } catch {}
  server.stop(true)
}

if (code !== 0 || !fs.existsSync(outImg) || cutawayGlbError || !cutawayDone) {
  console.error('Stair cutaway render failed:', cutawayGlbError || stderr)
  process.exit(1)
}
console.log(`Rendered 4-panel stair cutaways (${Math.round(fs.statSync(outImg).size / 1024)} KB) at ${outImg}`)
