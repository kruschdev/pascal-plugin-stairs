/**
 * Renders the 1280x640 OpenGraph / GitHub Social Preview hero banner (`assets/social-preview.png`)
 * from the rendered 4-panel stair cutaways and 24-model CAD contact sheet.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = fileURLToPath(new URL('..', import.meta.url))
const assetsDir = path.join(rootDir, 'assets')
const outImg = process.argv[2] ?? path.join(assetsDir, 'social-preview.png')

const toDataUri = (filePath: string): string => {
  if (!fs.existsSync(filePath)) return ''
  return `data:image/png;base64,${fs.readFileSync(filePath).toString('base64')}`
}

const cutawaysImg = toDataUri(path.join(assetsDir, 'demo-stair-cutaways.png'))
const catalogImg = toDataUri(path.join(assetsDir, 'cad-material-catalog.png'))

const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    width: 1280px;
    height: 640px;
    background: radial-gradient(circle at 18% 20%, #1e293b 0%, #0b1220 62%, #060b16 100%);
    color: #f8fafc;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    overflow: hidden;
    position: relative;
    padding: 36px 42px;
    display: grid;
    grid-template-columns: 1.02fr 1.18fr;
    gap: 28px;
    align-items: center;
  }
  .grid-bg {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgba(56,189,248,0.05) 1px, transparent 1px),
      linear-gradient(90deg, rgba(56,189,248,0.05) 1px, transparent 1px);
    background-size: 32px 32px;
    pointer-events: none;
  }
  .left {
    position: relative;
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: 15px;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    width: fit-content;
    padding: 6px 13px;
    border-radius: 999px;
    background: rgba(56,189,248,0.14);
    border: 1px solid rgba(56,189,248,0.45);
    color: #38bdf8;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.02em;
  }
  h1 {
    margin: 0;
    font-size: 40px;
    line-height: 1.08;
    letter-spacing: -0.025em;
    font-weight: 800;
  }
  h1 span { color: #38bdf8; }
  .lead {
    margin: 0;
    font-size: 15.5px;
    line-height: 1.48;
    color: #cbd5e1;
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
    margin-top: 2px;
  }
  .stat {
    background: rgba(15,23,42,0.78);
    border: 1px solid rgba(148,163,184,0.22);
    border-radius: 10px;
    padding: 11px 12px;
  }
  .stat .num {
    font-size: 22px;
    font-weight: 800;
    color: #f8fafc;
    line-height: 1.1;
  }
  .stat .num.amber { color: #fbbf24; }
  .stat .num.emerald { color: #34d399; }
  .stat .num.sky { color: #38bdf8; }
  .stat .lbl {
    font-size: 11px;
    color: #94a3b8;
    margin-top: 3px;
    font-weight: 600;
  }
  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
  }
  .tag {
    padding: 5px 10px;
    border-radius: 6px;
    background: rgba(30,41,59,0.85);
    border: 1px solid rgba(148,163,184,0.2);
    font-size: 12px;
    font-weight: 600;
    color: #e2e8f0;
  }
  .footer {
    font-size: 13px;
    color: #94a3b8;
    font-weight: 600;
  }
  .footer strong { color: #f8fafc; }
  .right {
    position: relative;
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: 14px;
    height: 100%;
    justify-content: center;
  }
  .frame {
    border-radius: 12px;
    overflow: hidden;
    border: 1px solid rgba(56,189,248,0.38);
    box-shadow: 0 20px 44px rgba(0,0,0,0.55);
    background: #0f172a;
    position: relative;
  }
  .frame.top img {
    width: 100%;
    height: 300px;
    object-fit: cover;
    object-position: center 48%;
    display: block;
  }
  .frame.bot {
    border-color: rgba(148,163,184,0.28);
  }
  .frame.bot img {
    width: 100%;
    height: 236px;
    object-fit: cover;
    object-position: center 14%;
    display: block;
  }
  .badge-cap {
    position: absolute;
    bottom: 8px;
    left: 10px;
    padding: 4px 9px;
    border-radius: 6px;
    background: rgba(10,15,28,0.88);
    border: 1px solid rgba(148,163,184,0.28);
    font-size: 11px;
    font-weight: 700;
    color: #f8fafc;
  }
</style>
</head>
<body>
  <div class="grid-bg"></div>
  <div class="left">
    <div class="pill">MIT OPEN SOURCE · PASCAL PLUGIN API v1</div>
    <h1>Pascal Plugin <span>Stairs</span></h1>
    <p class="lead">
      Bay-constrained multi-flight IRC R311.7 &amp; IBC 1011 stair solver, 6'-8" headroom slab cutouts,
      doubled LVL stairwell trimmers, cutaway-clean 3D millwork, and CSI Div 05/06 priced BOMs.
    </p>
    <div class="stats">
      <div class="stat"><div class="num sky">24</div><div class="lbl">MIT 3D CAD .glb Models</div></div>
      <div class="stat"><div class="num emerald">12-Rule</div><div class="lbl">IRC / IBC Code Gate</div></div>
      <div class="stat"><div class="num amber">6 × 6</div><div class="lbl">Stair &amp; Guard Systems</div></div>
    </div>
    <div class="tags">
      <span class="tag">Straight · L-Turn · U-Turn · Winder</span>
      <span class="tag">6'-8" Slab &amp; Ceiling Cutouts</span>
      <span class="tag">IRC R502.10 LVL Trimmers</span>
      <span class="tag">8 Pure Zod Agent Tools</span>
    </div>
    <div class="footer"><strong>github.com/kruschdev/pascal-plugin-stairs</strong> · @kruschdev</div>
  </div>
  <div class="right">
    <div class="frame top">
      <img src="${cutawaysImg}" />
      <div class="badge-cap">3D Stair &amp; Stairwell Engineering Cutaways · Switchbacks, Headroom &amp; LVL Framing</div>
    </div>
    <div class="frame bot">
      <img src="${catalogImg}" />
      <div class="badge-cap">24-Model Clean-Room MIT 3D CAD Catalog · Stairs, Balustrades &amp; Simpson Hardware</div>
    </div>
  </div>
</body>
</html>`

const tmpHtml = path.join(os.tmpdir(), 'pascal_stairs_social_preview.html')
fs.writeFileSync(tmpHtml, html)

const chromeBin = process.env.CHROME_BIN || '/usr/bin/google-chrome'
const proc = Bun.spawn(
  [
    chromeBin,
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--window-size=1280,640',
    `--screenshot=${outImg}`,
    `file://${tmpHtml}`,
  ],
  { stdout: 'ignore', stderr: 'pipe' },
)
const timeoutTimer = setTimeout(() => {
  try {
    proc.kill('SIGKILL')
  } catch {}
}, 45_000)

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
  fs.rmSync(tmpHtml, { force: true })
}
if (code !== 0 || !fs.existsSync(outImg)) {
  console.error('Social preview render failed:', stderr)
  process.exit(1)
}
console.log(`Rendered social preview (${Math.round(fs.statSync(outImg).size / 1024)} KB) at ${outImg}`)
