/**
 * Renders the 24-model clean-room MIT Stair, Balustrade, Stringer & Hardware 3D CAD contact sheet
 * (`assets/cad-material-catalog.png`, 1920x1320, 6x4 studio grid) via hardware-EGL Chrome.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = fileURLToPath(new URL('..', import.meta.url))
const cadDir = path.join(rootDir, 'assets', 'cad')
const threeDir = path.join(rootDir, 'node_modules', 'three')
const outImg = path.join(rootDir, 'assets', 'cad-material-catalog.png')
const catalogPath = path.join(cadDir, 'catalog.json')

if (!fs.existsSync(catalogPath)) {
  console.error('Missing assets/cad/catalog.json. Run `bun run export:cad` first.')
  process.exit(1)
}

const catalogData = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as {
  items: Array<{ id: string; name: string; category: string; codeRef: string; sku: string }>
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
    height: 1320px;
    overflow: hidden;
    background: #080f1d;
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
  h1 { margin: 0; font-size: 20px; }
  .sub { font-size: 12px; color: #94a3b8; font-weight: 600; }
  .grid {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 12px;
  }
  .card {
    background: #111c32;
    border: 1px solid rgba(148,163,184,0.22);
    border-radius: 10px;
    overflow: hidden;
  }
  img {
    width: 100%;
    height: 222px;
    object-fit: cover;
    display: block;
    background: radial-gradient(circle at 50% 42%, #1c2e4e 0%, #0b1220 100%);
  }
  .meta { padding: 8px 10px; }
  .sku { font-size: 10px; color: #38bdf8; font-weight: 700; letter-spacing: 0.02em; }
  .nm { font-size: 11.5px; font-weight: 700; color: #f8fafc; margin: 2px 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ref { font-size: 10px; color: #94a3b8; }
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
    <h1>24-Model Clean-Room MIT 3D Stair, Balustrade, Stringer &amp; Hardware CAD Catalog (.glb)</h1>
    <div class="sub">@kruschdev/pascal-plugin-stairs · 6 Complete Stairs · 6 Guardrails · 6 Stringers &amp; Simpson Connectors · 6 Code Cutaways</div>
  </header>
  <div id="grid" class="grid"></div>
  <script type="module">
    import * as THREE from 'three';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

    const items = ${JSON.stringify(catalogData.items)};
    const grid = document.getElementById('grid');
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(2);
    renderer.setSize(300, 222);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    const loader = new GLTFLoader();

    for (const item of items) {
      const scene = new THREE.Scene();
      scene.environment = envTex;
      scene.add(new THREE.HemisphereLight(0xf1f5f9, 0x334155, 1.7));
      const key = new THREE.DirectionalLight(0xfff7ed, 2.3);
      key.position.set(-3.2, 5.2, -3.8);
      scene.add(key);
      const fill = new THREE.DirectionalLight(0xbae6fd, 1.25);
      fill.position.set(3.2, 2.6, 3.4);
      scene.add(fill);
      const rim = new THREE.DirectionalLight(0x7dd3fc, 1.1);
      rim.position.set(0, 3.5, 4.5);
      scene.add(rim);

      let gltf;
      try {
        gltf = await loader.loadAsync('/cad/' + item.id + '.glb');
      } catch (err) {
        await fetch('/glb-error', { method: 'POST', body: item.id + ': ' + String(err) });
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
      const radius = Math.max(0.08, 0.5 * Math.hypot(size.x, size.y, size.z));

      const fov = 36;
      const camera = new THREE.PerspectiveCamera(fov, 300 / 222, 0.03, Math.max(60, radius * 40));
      const halfV = THREE.MathUtils.degToRad(fov * 0.5);
      const halfH = Math.atan(Math.tan(halfV) * camera.aspect);
      const isFrontNegZStair =
        item.id.startsWith('stair-') ||
        item.id === 'cutaway-headroom-opening-6ft8' ||
        item.id === 'cutaway-r302-gypsum-soffit' ||
        item.id === 'cutaway-dollhouse-rail-split';
      const dir = isFrontNegZStair
        ? new THREE.Vector3(-0.88, 0.54, -0.92).normalize()
        : new THREE.Vector3(0.84, 0.56, 0.94).normalize();
      const dist = (radius * 1.16) / Math.sin(Math.min(halfV, halfH));
      camera.position.copy(center).addScaledVector(dir, dist);
      camera.lookAt(center);
      renderer.render(scene, camera);
      const gl = renderer.getContext();
      gl.flush();
      gl.finish();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML =
        '<img src="' + renderer.domElement.toDataURL('image/png') + '" />' +
        '<div class="meta">' +
        '<div class="sku">' + item.sku + '</div>' +
        '<div class="nm">' + item.name + '</div>' +
        '<div class="ref">' + item.codeRef + '</div>' +
        '</div>';
      grid.appendChild(card);
    }
    document.title = 'DONE';
    await fetch('/done');
  </script>
</body>
</html>`

let done = false
let glbError = ''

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
      glbError = await req.text()
      return new Response('ok')
    }
    if (url.pathname === '/done') {
      done = true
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
    '--virtual-time-budget=30000',
    '--window-size=1920,1320',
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

if (code !== 0 || !fs.existsSync(outImg) || glbError || !done) {
  console.error('CAD contact sheet render failed:', glbError || stderr)
  process.exit(1)
}
console.log(`Rendered 24-model CAD contact sheet (${Math.round(fs.statSync(outImg).size / 1024)} KB) at ${outImg}`)
