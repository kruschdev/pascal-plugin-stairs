/**
 * House-Agnostic Permit-Grade 3D Braced Timber Structural Framing Builder
 *
 * Derives 100% of wall, floor/crawlspace, and roof structural members directly from
 * the `.pascal.json` scene graph (`wall`, `door`, `window`, `slab`, `roof-segment`):
 *   1. Walls: Bottom plate, double top plate, 16" OC studs, double king + jack/trimmer
 *      studs at every door & window, double 2×10 headers, double rough window sills,
 *      and top/bottom cripples.
 *   2. Crawlspace / Subfloors: 2×10 floor joists @ 16" OC clipped inside every structural
 *      floor slab polygon, continuous perimeter 2×10 rim/band joists, mid-span bridging,
 *      plus dropped (4) 2×10 girders on 16" CMU piers & 36"×36" footings.
 *   3. Complete Braced Roof Framing across EVERY `roof-segment` (Main Gable + Rear Shed
 *      Break + Valley-Clipped Cross-Gable + Open Porch Shed + Attached Garage Gable):
 *      - 16" OC rafters, ridge boards, valley rafters & stepped jack rafters
 *      - Full-span 2×8 ceiling joists / bottom chords (IRC R802.5.1)
 *      - IRC R802.4.6 2×6 collar ties (upper 1/3)
 *      - Engineered W-web truss diagonals & vertical king posts
 *      - Continuous lateral strongback / purlin bracing & pitch-break purlin beam
 *      - IRC R802.10.3 45° diagonal wind / sway bracing
 *      - Gable-end vertical stud framing @ 16" OC & sub-fascia
 *      - Simpson HDU5 perimeter shear-wall hold-downs
 */

import * as THREE from 'three'
import type { RoofValleyClipConfig } from './three-roof'

export interface CrawlspaceGirderSpec {
  /** Constant X coordinate (for North-South girders) or Z coordinate (for East-West). */
  axis: 'x' | 'z'
  coord: number
  start: number
  end: number
  girderY?: number
  pierSpacingM?: number
  footingY?: number
}

export interface FramingBuildOptions {
  getLevelY: (node: any) => number
  crawlspaceGirders?: CrawlspaceGirderSpec[]
  holdDownCorners?: Array<[number, number]>
  /** Optional custom subfloor slab filter (defaults to slabs at y >= -0.05 excluding patio/walkway/driveway). */
  isFramedFloorSlab?: (slab: any) => boolean
}

export interface TimberFramingResult {
  group: THREE.Group
  counts: {
    studsAndRafters: number
    platesJoistsAndBracing: number
    headersAndBeams: number
    piersAndFootings: number
    holdDowns: number
  }
}

function pointInPoly2D(x: number, z: number, poly: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!
    const [xj, zj] = poly[j]!
    const hit = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi
    if (hit) inside = !inside
  }
  return inside
}

/** Clip an East-West line `z = const` against a 2D polygon and return sorted `[xMin, xMax]` intervals. */
function clipHorizLineToPoly(z: number, poly: [number, number][]): Array<[number, number]> {
  const xs: number[] = []
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x1, z1] = poly[j]!
    const [x2, z2] = poly[i]!
    if ((z1 <= z && z2 > z) || (z2 <= z && z1 > z)) {
      const t = (z - z1) / (z2 - z1)
      xs.push(x1 + t * (x2 - x1))
    }
  }
  xs.sort((a, b) => a - b)
  const out: Array<[number, number]> = []
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if (xs[i + 1]! - xs[i]! > 0.25) out.push([xs[i]!, xs[i + 1]!])
  }
  return out
}

export function buildSceneTimberFraming3D(
  nodes: Record<string, any>,
  opts: FramingBuildOptions,
): TimberFramingResult {
  const frameGrp = new THREE.Group()
  frameGrp.name = 'StructuralTimberFraming'

  const lumberMat = new THREE.MeshStandardMaterial({ color: '#D6A468', roughness: 0.76, metalness: 0.02 })
  const braceMat = new THREE.MeshStandardMaterial({ color: '#C18647', roughness: 0.78, metalness: 0.02 })
  const headerMat = new THREE.MeshStandardMaterial({ color: '#B47232', roughness: 0.72, metalness: 0.04 })
  const pierMat = new THREE.MeshStandardMaterial({ color: '#99958C', roughness: 0.90, metalness: 0.02 })
  const hduMat = new THREE.MeshStandardMaterial({ color: '#0284C7', roughness: 0.35, metalness: 0.72 })

  const unitBox = new THREE.BoxGeometry(1, 1, 1)
  const studMatrices: THREE.Matrix4[] = []
  const braceMatrices: THREE.Matrix4[] = []
  const headerMatrices: THREE.Matrix4[] = []
  const pierMatrices: THREE.Matrix4[] = []
  const dummy = new THREE.Object3D()
  const upVec = new THREE.Vector3(0, 1, 0)

  const pushBox = (
    arr: THREE.Matrix4[],
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    rotY = 0,
    rotX = 0,
    rotZ = 0,
  ) => {
    dummy.position.set(x, y, z)
    dummy.rotation.set(rotX, rotY, rotZ)
    dummy.scale.set(sx, sy, sz)
    dummy.updateMatrix()
    arr.push(dummy.matrix.clone())
  }

  /** Push a lumber member connecting any two 3D points with exact cross-section (w × h). */
  const pushMemberBetween = (
    arr: THREE.Matrix4[],
    a: THREE.Vector3,
    b: THREE.Vector3,
    widthM: number,
    depthM: number,
  ) => {
    const dir = new THREE.Vector3().subVectors(b, a)
    const len = dir.length()
    if (!Number.isFinite(len) || len < 0.04) return
    const zAxis = dir.clone().normalize()
    const refUp = Math.abs(zAxis.y) > 0.96 ? new THREE.Vector3(1, 0, 0) : upVec
    const xAxis = new THREE.Vector3().crossVectors(refUp, zAxis).normalize()
    const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize()
    const rotM = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis)
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5)
    const mat = new THREE.Matrix4()
      .makeTranslation(mid.x, mid.y, mid.z)
      .multiply(rotM)
      .multiply(new THREE.Matrix4().makeScale(widthM, depthM, len))
    arr.push(mat)
  }

  // =========================================================================
  // 1. COMPLETE WALL FRAMING (All Walls: Plates, 16" OC Studs, Double Headers,
  //    King + Jack/Trimmer Studs, Double Window Sills & Cripples)
  // =========================================================================
  const wallNodes = Object.values(nodes).filter(
    (n) => n.type === 'wall' && Array.isArray(n.start) && Array.isArray(n.end),
  )
  for (const w of wallNodes) {
    const [x1, z1] = w.start as [number, number]
    const [x2, z2] = w.end as [number, number]
    const len = Math.hypot(x2 - x1, z2 - z1)
    if (len < 0.1) continue
    const h = Number(w.height ?? 2.743)
    const thick = Math.max(0.089, Number(w.thickness ?? 0.14) - 0.025)
    const angle = -Math.atan2(z2 - z1, x2 - x1)
    const cos = (x2 - x1) / len
    const sin = (z2 - z1) / len
    const y0 = opts.getLevelY(w)

    const openings: Array<{ minX: number; maxX: number; botY: number; topY: number; isWindow: boolean }> = []
    for (const cid of (w.children ?? []) as string[]) {
      const ch = nodes[cid]
      if (!ch || (ch.type !== 'door' && ch.type !== 'window')) continue
      const ox = Number(ch.position?.[0] ?? 0)
      const oy = Number(ch.position?.[1] ?? 1)
      const ow = Number(ch.width ?? 0.9)
      const oh = Number(ch.height ?? 2.0)
      const isWindow = ch.type === 'window'
      const minX = Math.max(0.04, ox - ow / 2 - 0.025)
      const maxX = Math.min(len - 0.04, ox + ow / 2 + 0.025)
      if (maxX - minX < 0.08) continue
      openings.push({
        minX,
        maxX,
        botY: isWindow ? Math.max(0.08, oy - oh / 2) : 0,
        topY: Math.min(h - 0.12, oy + oh / 2),
        isWindow,
      })
    }

    // Bottom plate (1.5") & double top plate (3.0")
    const mx = (x1 + x2) / 2
    const mz = (z1 + z2) / 2
    pushBox(braceMatrices, mx, y0 + 0.019, mz, len, 0.038, thick, angle)
    pushBox(braceMatrices, mx, y0 + h - 0.038, mz, len, 0.076, thick, angle)

    // Explicit Double 2×10 Headers, Jack/Trimmer Studs, King Studs & Double Window Sills
    const studXs = new Set<number>([0.02, len - 0.02])
    for (let d = 0.4064; d < len - 0.04; d += 0.4064) studXs.add(Number(d.toFixed(3)))

    for (const op of openings) {
      const span = op.maxX - op.minX
      const headerDepth = span > 1.8 ? 0.286 : 0.235 // 2×12 over garage/wide openings, 2×10 standard
      const headerBotY = op.topY
      const headerTopY = Math.min(h - 0.076, headerBotY + headerDepth)
      const actualHeaderH = Math.max(0.14, headerTopY - headerBotY)
      const hMid = (op.minX + op.maxX) / 2
      // Double structural header spanning onto jack studs
      pushBox(
        headerMatrices,
        x1 + cos * hMid,
        y0 + headerBotY + actualHeaderH / 2,
        z1 + sin * hMid,
        span + 0.076,
        actualHeaderH,
        thick,
        angle,
      )
      // Jack / trimmer studs supporting header ends + outer full-height king studs
      for (const edgeX of [op.minX, op.maxX]) {
        const jackSign = edgeX === op.minX ? -1 : 1
        const jx = Math.max(0.02, Math.min(len - 0.02, edgeX + jackSign * 0.019))
        const kx = Math.max(0.02, Math.min(len - 0.02, edgeX + jackSign * 0.057))
        const jackH = Math.max(0.2, headerBotY - 0.038)
        pushBox(studMatrices, x1 + cos * jx, y0 + 0.038 + jackH / 2, z1 + sin * jx, 0.038, jackH, thick, angle)
        pushBox(studMatrices, x1 + cos * kx, y0 + 0.038 + (h - 0.114) / 2, z1 + sin * kx, 0.038, h - 0.114, thick, angle)
      }
      // Double rough sill plate under windows
      if (op.isWindow && op.botY > 0.12) {
        pushBox(
          headerMatrices,
          x1 + cos * hMid,
          y0 + op.botY - 0.038,
          z1 + sin * hMid,
          span,
          0.076,
          thick,
          angle,
        )
      }
    }

    // 16" OC common studs + window sill/header cripples
    for (const sx of studXs) {
      const px = x1 + cos * sx
      const pz = z1 + sin * sx
      const hitOp = openings.find((op) => sx >= op.minX - 0.06 && sx <= op.maxX + 0.06)
      if (!hitOp) {
        pushBox(studMatrices, px, y0 + 0.038 + (h - 0.114) / 2, pz, 0.038, h - 0.114, thick, angle)
      } else if (sx > hitOp.minX + 0.04 && sx < hitOp.maxX - 0.04) {
        if (hitOp.isWindow && hitOp.botY > 0.16) {
          const cH = hitOp.botY - 0.076 - 0.038
          if (cH > 0.06) pushBox(studMatrices, px, y0 + 0.038 + cH / 2, pz, 0.038, cH, thick, angle)
        }
        const headerSpan = hitOp.maxX - hitOp.minX
        const headerDepth = headerSpan > 1.8 ? 0.286 : 0.235
        const topStart = hitOp.topY + headerDepth
        const topCrippleH = h - 0.076 - topStart
        if (topCrippleH > 0.06) {
          pushBox(studMatrices, px, y0 + topStart + topCrippleH / 2, pz, 0.038, topCrippleH, thick, angle)
        }
      }
    }
  }

  // =========================================================================
  // 2. COMPLETE CRAWLSPACE FLOOR FRAMING (2×10 Joists @ 16" OC, Perimeter
  //    Rim Joists, Mid-Span Bridging, Dropped (4) 2×10 Girders & 16" Piers)
  // =========================================================================
  const defaultFloorFilter = (s: any) => {
    const nm = String(s.name ?? '')
    if (/patio|driveway|walkway|sidewalk|garage|step|stoop/i.test(nm)) return false
    const elev = Number(s.elevation ?? 0)
    return elev >= -0.06
  }
  const floorSlabs = Object.values(nodes).filter(
    (n) => n.type === 'slab' && Array.isArray(n.polygon) && (opts.isFramedFloorSlab ?? defaultFloorFilter)(n),
  )

  for (const slab of floorSlabs) {
    const poly = slab.polygon as [number, number][]
    if (poly.length < 3) continue
    const y0 = opts.getLevelY(slab) + Number(slab.elevation ?? 0)
    const joistY = y0 - 0.13
    let minZ = Infinity
    let maxZ = -Infinity
    for (const [, z] of poly) {
      if (z < minZ) minZ = z
      if (z > maxZ) maxZ = z
    }
    // Continuous perimeter 2×10 rim / band joists along every polygon edge
    for (let i = 0; i < poly.length; i++) {
      const [ax, az] = poly[i]!
      const [bx, bz] = poly[(i + 1) % poly.length]!
      const edgeLen = Math.hypot(bx - ax, bz - az)
      if (edgeLen < 0.15) continue
      const ang = -Math.atan2(bz - az, bx - ax)
      pushBox(headerMatrices, (ax + bx) / 2, joistY, (az + bz) / 2, edgeLen, 0.235, 0.044, ang)
    }
    // 2×10 floor joists @ 16" OC clipped inside slab polygon
    for (let jz = minZ + 0.15; jz <= maxZ - 0.12; jz += 0.4064) {
      const spans = clipHorizLineToPoly(jz, poly)
      for (const [xa, xb] of spans) {
        pushBox(braceMatrices, (xa + xb) / 2, joistY, jz, xb - xa - 0.05, 0.235, 0.038, 0)
      }
    }
  }

  // Dropped (4) 2×10 Girders, Mid-Span Solid Bridging & 16" CMU Piers on 36"×36" Footings
  for (const g of opts.crawlspaceGirders ?? []) {
    const gy = g.girderY ?? -0.36
    const fy = g.footingY ?? -0.60
    const lo = Math.min(g.start, g.end)
    const hi = Math.max(g.start, g.end)
    const len = hi - lo
    if (!Number.isFinite(len) || len < 0.1) continue
    const mid = (lo + hi) / 2
    const pierStep = Math.max(0.4, Number(g.pierSpacingM) || 2.45)
    if (g.axis === 'x') {
      pushBox(headerMatrices, g.coord, gy, mid, 0.152, 0.235, len, 0)
      // Continuous solid rim blocking above girder line
      pushBox(braceMatrices, g.coord, gy + 0.235, mid, 0.038, 0.22, len, 0)
      for (let p = lo + 0.85; p <= hi - 0.65; p += pierStep) {
        const pierH = Math.max(0.16, gy - 0.118 - (fy + 0.08))
        pushBox(pierMatrices, g.coord, fy + 0.08 + pierH / 2, p, 0.406, pierH, 0.406, 0)
        pushBox(pierMatrices, g.coord, fy + 0.04, p, 0.914, 0.10, 0.914, 0) // 36"×36"×10" footing
      }
    } else {
      pushBox(headerMatrices, mid, gy, g.coord, len, 0.235, 0.152, 0)
      pushBox(braceMatrices, mid, gy + 0.235, g.coord, len, 0.22, 0.038, 0)
      for (let p = lo + 0.85; p <= hi - 0.65; p += pierStep) {
        const pierH = Math.max(0.16, gy - 0.118 - (fy + 0.08))
        pushBox(pierMatrices, p, fy + 0.08 + pierH / 2, g.coord, 0.406, pierH, 0.406, 0)
        pushBox(pierMatrices, p, fy + 0.04, g.coord, 0.914, 0.10, 0.914, 0)
      }
    }
  }

  // =========================================================================
  // 3. COMPLETE BRACED ROOF FRAMING ACROSS EVERY `roof-segment` NODE
  //    (Rafters, Ceiling Joists, Collar Ties, W-Web Trusses, King Posts,
  //     Continuous Lateral Purlin & Diagonal Wind Bracing, Valley & Jack
  //     Rafters, Porch Framing, and Gable-End Stud Framing!)
  // =========================================================================
  const roofSegs = Object.values(nodes).filter((n) => n.type === 'roof-segment')
  const OC = 0.4064 // 16" OC

  for (const seg of roofSegs) {
    const parentRoof = nodes[seg.parentId]
    const yBase = (parentRoof ? opts.getLevelY(parentRoof) : 0) + Number(seg.position?.[1] ?? 2.743)
    const [px, , pz] = (seg.position ?? [0, 2.743, 0]) as [number, number, number]
    const w = Number(seg.width ?? 4)
    const d = Number(seg.depth ?? 8)
    const pitchRad = (Number(seg.pitch ?? 28.4) * Math.PI) / 180
    const slope = Math.tan(pitchRad)
    const wallH = Number(seg.wallHeight ?? 0.14)
    const rawOv = Number(seg.overhang ?? 0.30)
    const ov = Number.isFinite(rawOv) ? Math.max(0, rawOv) : 0.30
    const meta = (seg.metadata ?? {}) as Record<string, any>
    const segRot = Number(seg.rotation ?? 0)
    const cosR = Math.cos(segRot)
    const sinR = Math.sin(segRot)
    const rotPt = (v: THREE.Vector3): THREE.Vector3 => {
      if (Math.abs(segRot) < 1e-6) return v
      const dx = v.x - px
      const dz = v.z - pz
      return new THREE.Vector3(px + dx * cosR + dz * sinR, v.y, pz - dx * sinR + dz * cosR)
    }
    const pushRoofMember = (
      arr: THREE.Matrix4[],
      a: THREE.Vector3,
      b: THREE.Vector3,
      widthM: number,
      depthM: number,
    ) => pushMemberBetween(arr, rotPt(a), rotPt(b), widthM, depthM)

    if (seg.roofType === 'gable' && meta.valleyClip) {
      // --- VALLEY-CLIPPED CROSS-GABLE (e.g., 12:12 Front Cross-Gable) ---
      const vc = meta.valleyClip as RoofValleyClipConfig
      const halfSpan = d / 2
      const rise = halfSpan * slope
      const peakY = yBase + wallH + rise
      const frontWallZ = Number(meta.frontFaceWorldZ ?? pz + vc.projectSign * (w / 2))
      const frontTipZ = frontWallZ + vc.projectSign * ov
      const safeSlope = Math.max(1e-4, Math.abs(slope))
      const safeHostSlope = Math.max(1e-4, Math.abs(Number(vc.hostSlope) || 0.25))
      const valleyZ = (absDx: number) => {
        const yC = peakY - absDx * slope
        return vc.hostRidgeZ + vc.projectSign * Math.max(0.02, (vc.hostRidgeY - yC) / safeHostSlope)
      }
      const zPeakHit = valleyZ(0)

      // 2×10 Cross-Gable Ridge Board
      pushMemberBetween(
        headerMatrices,
        new THREE.Vector3(px, peakY - 0.08, zPeakHit),
        new THREE.Vector3(px, peakY - 0.08, frontTipZ),
        0.045,
        0.24,
      )
      // Twin 2×10 Valley Rafters (from peak intersection down to front eave corners!)
      for (const side of [-1, 1] as const) {
        const vEaveZ = valleyZ(halfSpan)
        pushMemberBetween(
          headerMatrices,
          new THREE.Vector3(px, peakY - 0.06, zPeakHit),
          new THREE.Vector3(px + side * halfSpan, yBase + wallH - 0.04, vEaveZ),
          0.076,
          0.24,
        )
      }
      // Common & Valley Jack Rafters @ 16" OC + Collar Ties + King Posts along Z (symmetric for projectSign +1 / -1)
      const rawSideOv = Number(meta.sideOverhang ?? ov)
      const sideOv = Number.isFinite(rawSideOv) ? Math.max(0, rawSideOv) : ov
      const stepSign = vc.projectSign >= 0 ? 1 : -1
      const spanZ = Math.abs(frontWallZ - zPeakHit)
      let idx = 0
      for (let dist = 0.35; dist <= spanZ + 0.05; dist += OC) {
        const rz = zPeakHit + stepSign * dist
        // Horizontal span where cross-gable is proud of host roof at this Z
        const maxDxAtZ = Math.min(halfSpan + sideOv, dist * (safeHostSlope / safeSlope))
        if (maxDxAtZ < 0.30) continue
        const endY = peakY - maxDxAtZ * slope
        for (const side of [-1, 1] as const) {
          pushMemberBetween(
            studMatrices,
            new THREE.Vector3(px, peakY - 0.05, rz),
            new THREE.Vector3(px + side * maxDxAtZ, endY - 0.05, rz),
            0.038,
            0.184,
          )
        }
        // Collar tie & king post on every 2nd cross-gable rafter pair
        if (idx % 2 === 0 && maxDxAtZ > 1.2) {
          const ctDx = Math.min(maxDxAtZ * 0.52, halfSpan * 0.45)
          const ctY = peakY - ctDx * slope - 0.06
          pushMemberBetween(
            braceMatrices,
            new THREE.Vector3(px - ctDx, ctY, rz),
            new THREE.Vector3(px + ctDx, ctY, rz),
            0.038,
            0.14,
          )
          // King post down to collar tie
          pushMemberBetween(
            braceMatrices,
            new THREE.Vector3(px, peakY - 0.10, rz),
            new THREE.Vector3(px, ctY, rz),
            0.038,
            0.089,
          )
        }
        idx++
      }
      // Front Cross-Gable End Vertical Studs @ 16" OC (filling the front 12:12 triangle!)
      for (let dx = -halfSpan + 0.25; dx <= halfSpan - 0.25; dx += OC) {
        const topY = peakY - Math.abs(dx) * slope - 0.08
        if (topY > yBase + 0.18) {
          pushMemberBetween(
            studMatrices,
            new THREE.Vector3(px + dx, yBase + 0.04, frontWallZ),
            new THREE.Vector3(px + dx, topY, frontWallZ),
            0.038,
            0.089,
          )
        }
      }
      // Front Cross-Gable Barge / Fly Rafters + Sub-Fascia
      for (const side of [-1, 1] as const) {
        pushMemberBetween(
          braceMatrices,
          new THREE.Vector3(px, peakY - 0.04, frontTipZ),
          new THREE.Vector3(px + side * (halfSpan + sideOv), peakY - (halfSpan + sideOv) * slope - 0.04, frontTipZ),
          0.038,
          0.184,
        )
      }
      continue
    }

    if (seg.roofType === 'gable') {
      // --- STANDARD OR COMPOUND-CLIPPED GABLE (Supports arbitrary seg.rotation around (px, 0, pz) matching three-roof.ts!) ---
      const southHalf = Number(meta.southRun ?? d / 2)
      const northHalf = Number(meta.northRun ?? d / 2)
      const northClipped = typeof meta.northClipRun === 'number'
      const southClipped = typeof meta.southClipRun === 'number'
      const actualNorth = northClipped ? Number(meta.northClipRun) : northHalf
      const actualSouth = southClipped ? Number(meta.southClipRun) : southHalf
      const southOv = southClipped ? 0 : ov
      const northOv = northClipped ? 0 : ov
      const westOv = meta.westFlushToWall ? 0 : ov
      const eastOv = meta.eastFlushToWall ? 0 : ov

      const rise = Math.max(southHalf, northHalf) * slope
      const peakY = yBase + wallH + rise
      const xStart = px - w / 2 + 0.08
      const xEnd = px + w / 2 - 0.08
      const xMinOut = px - w / 2 - westOv
      const xMaxOut = px + w / 2 + eastOv

      // 2×10 Ridge Board
      pushRoofMember(
        headerMatrices,
        new THREE.Vector3(xMinOut, peakY - 0.08, pz),
        new THREE.Vector3(xMaxOut, peakY - 0.08, pz),
        0.045,
        0.26,
      )

      // Continuous Pitch-Break Purlin Beam if North side transitions into a 3:12 Rear Shed
      if (northClipped) {
        const breakZ = pz - actualNorth
        const breakY = peakY - actualNorth * slope
        pushRoofMember(
          headerMatrices,
          new THREE.Vector3(xStart, breakY - 0.14, breakZ),
          new THREE.Vector3(xEnd, breakY - 0.14, breakZ),
          0.095,
          0.235,
        )
      }

      // Full-Span Trusses / Rafters @ 16" OC + Ceiling Joists + Collar Ties + W-Web Diagonals
      let idx = 0
      const collarY = yBase + wallH + rise * 0.66
      const collarHalfRun =
        slope > 1e-4 ? ((peakY - collarY) / slope) * 0.96 : Math.max(actualNorth, actualSouth) * 0.34
      const webFootSouthZ = pz + actualSouth * 0.45
      const webFootNorthZ = pz - actualNorth * 0.45
      const webMidSouthY = peakY - actualSouth * 0.50 * slope - 0.06
      const webMidNorthY = peakY - actualNorth * 0.50 * slope - 0.06

      for (let rx = xStart; rx <= xEnd + 0.05; rx += OC) {
        const cx = Math.min(rx, xEnd)
        // Ceiling Joist / Truss Bottom Chord (IRC R802.5.1)
        pushRoofMember(
          braceMatrices,
          new THREE.Vector3(cx, yBase + 0.08, pz - actualNorth),
          new THREE.Vector3(cx, yBase + 0.08, pz + actualSouth),
          0.038,
          0.184,
        )
        // South Rafter
        pushRoofMember(
          studMatrices,
          new THREE.Vector3(cx, peakY - 0.06, pz),
          new THREE.Vector3(cx, peakY - (actualSouth + southOv) * slope - 0.06, pz + actualSouth + southOv),
          0.038,
          0.184,
        )
        // North Rafter
        pushRoofMember(
          studMatrices,
          new THREE.Vector3(cx, peakY - 0.06, pz),
          new THREE.Vector3(cx, peakY - (actualNorth + northOv) * slope - 0.06, pz - actualNorth - northOv),
          0.038,
          0.184,
        )

        // Engineered Truss Bracing on every 2nd truss (Collar Tie + King Post + W-Web Diagonals + Pitch-Break Strut)
        if (idx % 2 === 0 && cx > xStart + 0.25 && cx < xEnd - 0.25) {
          // IRC R802.4.6 Collar Tie (upper 1/3)
          pushRoofMember(
            braceMatrices,
            new THREE.Vector3(cx, collarY, pz - Math.min(actualNorth, collarHalfRun)),
            new THREE.Vector3(cx, collarY, pz + Math.min(actualSouth, collarHalfRun)),
            0.038,
            0.14,
          )
          // Vertical King Post (ridge to bottom chord)
          pushRoofMember(
            braceMatrices,
            new THREE.Vector3(cx, peakY - 0.14, pz),
            new THREE.Vector3(cx, yBase + 0.14, pz),
            0.038,
            0.089,
          )
          // W-Web Diagonals (center bottom chord up to mid-rafters, and mid-rafters down to bearing struts)
          pushRoofMember(
            braceMatrices,
            new THREE.Vector3(cx, yBase + 0.14, pz),
            new THREE.Vector3(cx, webMidSouthY, pz + actualSouth * 0.50),
            0.038,
            0.089,
          )
          pushRoofMember(
            braceMatrices,
            new THREE.Vector3(cx, yBase + 0.14, pz),
            new THREE.Vector3(cx, webMidNorthY, pz - actualNorth * 0.50),
            0.038,
            0.089,
          )
          pushRoofMember(
            braceMatrices,
            new THREE.Vector3(cx, yBase + 0.14, webFootSouthZ),
            new THREE.Vector3(cx, webMidSouthY, pz + actualSouth * 0.50),
            0.038,
            0.089,
          )
          pushRoofMember(
            braceMatrices,
            new THREE.Vector3(cx, yBase + 0.14, webFootNorthZ),
            new THREE.Vector3(cx, webMidNorthY, pz - actualNorth * 0.50),
            0.038,
            0.089,
          )
          // Vertical purlin strut at North pitch break if compound gable
          if (northClipped) {
            const breakY = peakY - actualNorth * slope
            pushRoofMember(
              braceMatrices,
              new THREE.Vector3(cx, yBase + 0.14, pz - actualNorth),
              new THREE.Vector3(cx, breakY - 0.16, pz - actualNorth),
              0.038,
              0.089,
            )
          }
        }
        idx++
      }

      // Continuous Lateral Strongback / Purlin Bracing (tying all trusses East-West)
      const lateralY = yBase + 0.14 + rise * 0.44
      pushRoofMember(
        headerMatrices,
        new THREE.Vector3(xStart, lateralY, pz),
        new THREE.Vector3(xEnd, lateralY, pz),
        0.045,
        0.14,
      )
      pushRoofMember(
        braceMatrices,
        new THREE.Vector3(xStart, webMidSouthY - 0.08, pz + actualSouth * 0.50),
        new THREE.Vector3(xEnd, webMidSouthY - 0.08, pz + actualSouth * 0.50),
        0.038,
        0.089,
      )
      pushRoofMember(
        braceMatrices,
        new THREE.Vector3(xStart, webMidNorthY - 0.08, pz - actualNorth * 0.50),
        new THREE.Vector3(xEnd, webMidNorthY - 0.08, pz - actualNorth * 0.50),
        0.038,
        0.089,
      )

      // IRC R802.10.3 45° Diagonal Wind / Sway Bracing across Trusses
      const braceSpan = Math.min(3.2, (xEnd - xStart) * 0.42)
      pushRoofMember(
        headerMatrices,
        new THREE.Vector3(xStart + 0.3, yBase + 0.18, pz),
        new THREE.Vector3(xStart + 0.3 + braceSpan, peakY - 0.25, pz),
        0.038,
        0.089,
      )
      pushRoofMember(
        headerMatrices,
        new THREE.Vector3(xEnd - 0.3, yBase + 0.18, pz),
        new THREE.Vector3(xEnd - 0.3 - braceSpan, peakY - 0.25, pz),
        0.038,
        0.089,
      )

      // Gable-End Vertical Stud Framing @ 16" OC on Exposed Gable Ends
      const gableEndXs: number[] = []
      if (!meta.westFlushToWall) gableEndXs.push(px - w / 2 + 0.06)
      if (!meta.eastFlushToWall) gableEndXs.push(px + w / 2 - 0.06)
      for (const gx of gableEndXs) {
        for (let gz = pz - actualNorth + 0.25; gz <= pz + actualSouth - 0.25; gz += OC) {
          const topY = peakY - Math.abs(gz - pz) * slope - 0.08
          if (topY > yBase + 0.18) {
            pushRoofMember(
              studMatrices,
              new THREE.Vector3(gx, yBase + 0.08, gz),
              new THREE.Vector3(gx, topY, gz),
              0.038,
              0.089,
            )
          }
        }
      }

      // Eave Sub-Fascia Boards on unclipped eaves
      if (!southClipped) {
        const sEaveY = peakY - (actualSouth + southOv) * slope - 0.06
        pushRoofMember(
          braceMatrices,
          new THREE.Vector3(xMinOut, sEaveY, pz + actualSouth + southOv),
          new THREE.Vector3(xMaxOut, sEaveY, pz + actualSouth + southOv),
          0.038,
          0.16,
        )
      }
      if (!northClipped) {
        const nEaveY = peakY - (actualNorth + northOv) * slope - 0.06
        pushRoofMember(
          braceMatrices,
          new THREE.Vector3(xMinOut, nEaveY, pz - actualNorth - northOv),
          new THREE.Vector3(xMaxOut, nEaveY, pz - actualNorth - northOv),
          0.038,
          0.16,
        )
      }
      continue
    }

    if (seg.roofType === 'shed') {
      // --- SHED ROOF FRAMING (Supports arbitrary seg.rotation around (px, 0, pz) matching three-roof.ts!) ---
      // Build in unrotated local coordinates (high edge at pz - d/2, low eave at pz + d/2 + ov) then rotate via pushRoofMember!
      const zHigh = pz - d / 2
      const zLowWall = pz + d / 2
      const zLowEave = zLowWall + ov
      const rise = d * slope
      const yLowWall = yBase + wallH
      const yHigh = yLowWall + rise
      const yLowEave = yLowWall - ov * slope
      const xStart = px - w / 2 + 0.08
      const xEnd = px + w / 2 - 0.08

      // High ledger / purlin beam & Low eave header beam (Double 2×10 on porch/screened-porch!)
      pushRoofMember(
        headerMatrices,
        new THREE.Vector3(xStart, yHigh - 0.12, zHigh),
        new THREE.Vector3(xEnd, yHigh - 0.12, zHigh),
        0.076,
        0.235,
      )
      pushRoofMember(
        headerMatrices,
        new THREE.Vector3(xStart, yBase + 0.04, zLowWall),
        new THREE.Vector3(xEnd, yBase + 0.04, zLowWall),
        0.095,
        0.235,
      )
      // Sub-fascia at low eave
      pushRoofMember(
        braceMatrices,
        new THREE.Vector3(xStart - ov * 0.5, yLowEave - 0.04, zLowEave),
        new THREE.Vector3(xEnd + ov * 0.5, yLowEave - 0.04, zLowEave),
        0.038,
        0.14,
      )
      // Mid-span lateral purlin runner
      const zMid = (zHigh + zLowWall) / 2
      const yMid = (yHigh + yLowWall) / 2
      pushRoofMember(
        braceMatrices,
        new THREE.Vector3(xStart, yMid - 0.14, zMid),
        new THREE.Vector3(xEnd, yMid - 0.14, zMid),
        0.038,
        0.089,
      )

      // 16" OC Shed Rafters + Horizontal Ceiling Joists + Knee-Wall Struts
      let idx = 0
      for (let rx = xStart; rx <= xEnd + 0.05; rx += OC) {
        const cx = Math.min(rx, xEnd)
        // Ceiling joist / tie spanning from high wall to low header
        pushRoofMember(
          braceMatrices,
          new THREE.Vector3(cx, yBase + 0.06, zHigh),
          new THREE.Vector3(cx, yBase + 0.06, zLowWall),
          0.038,
          0.16,
        )
        // Sloped shed rafter
        pushRoofMember(
          studMatrices,
          new THREE.Vector3(cx, yHigh - 0.05, zHigh),
          new THREE.Vector3(cx, yLowEave - 0.05, zLowEave),
          0.038,
          0.16,
        )
        // Diagonal brace strut every 3rd rafter on enclosed rear shed
        if (!meta.openSides && idx % 3 === 0 && cx > xStart + 0.25 && cx < xEnd - 0.25) {
          pushRoofMember(
            braceMatrices,
            new THREE.Vector3(cx, yBase + 0.12, zMid),
            new THREE.Vector3(cx, yHigh - 0.14, zHigh),
            0.038,
            0.089,
          )
        }
        idx++
      }

      // End-wall studs for enclosed rear shed wedges
      if (!meta.openSides) {
        for (const gx of [xStart, xEnd]) {
          for (let frac = 0.15; frac <= 0.85; frac += 0.18) {
            const gz = zLowWall + (zHigh - zLowWall) * frac
            const topY = yLowWall + rise * frac - 0.08
            if (topY > yBase + 0.18) {
              pushRoofMember(
                studMatrices,
                new THREE.Vector3(gx, yBase + 0.08, gz),
                new THREE.Vector3(gx, topY, gz),
                0.038,
                0.089,
              )
            }
          }
        }
      }
    }
  }

  // =========================================================================
  // 4. SIMPSON HDU5 SHEAR-WALL HOLD-DOWNS AT PERIMETER CORNERS
  // =========================================================================
  let holdDownCount = 0
  for (const [hx, hz] of opts.holdDownCorners ?? []) {
    const hdu = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.36, 0.085), hduMat)
    hdu.position.set(hx, 0.21, hz)
    frameGrp.add(hdu)
    holdDownCount++
  }

  const addInst = (arr: THREE.Matrix4[], mat: THREE.Material) => {
    if (arr.length === 0) return
    const inst = new THREE.InstancedMesh(unitBox, mat, arr.length)
    arr.forEach((m, i) => inst.setMatrixAt(i, m))
    inst.instanceMatrix.needsUpdate = true
    frameGrp.add(inst)
  }

  addInst(studMatrices, lumberMat)
  addInst(braceMatrices, braceMat)
  addInst(headerMatrices, headerMat)
  addInst(pierMatrices, pierMat)

  return {
    group: frameGrp,
    counts: {
      studsAndRafters: studMatrices.length,
      platesJoistsAndBracing: braceMatrices.length,
      headersAndBeams: headerMatrices.length,
      piersAndFootings: pierMatrices.length,
      holdDowns: holdDownCount,
    },
  }
}

void pointInPoly2D
