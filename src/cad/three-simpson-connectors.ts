/**
 * High-Visibility Instanced 3D Simpson Strong-Tie Structural Connector Renderer
 *
 * Projects deterministic structural connectors from `StructuralFramingGraph` and
 * `structural:connector` scene nodes into zero-overhead `THREE.InstancedMesh`
 * batches (shared 1×1×1 BoxGeometry) for crisp 60fps inspection:
 *   1. H2.5A Hurricane Ties along common, cathedral & eave jack rafter-to-plate seats
 *   2. LSSU210 / LSSU28 Sloped Cathedral Collar-Tie Hangers
 *   3. LUS210 / LUS212 Joist Hangers (rim + crawlspace girder floor-joist crossings)
 *   4. HHUS410 Heavy Girder End Hangers
 *   5. LPC6Z Post-to-Girder Caps & ABU66Z Standoff Post Bases
 *   6. LSTA24 Header Uplift Straps & CS-PF Portal Frame Straps
 *   7. STHD14 / HDU5-SDS2.5 Hold-Downs & SSTB16 Anchor Bolts (Simpson Steel Blue)
 *   8. A35 Gable-Stud Framing Angles & LTP4 Rim-to-Plate Lateral Tie Plates
 */

import * as THREE from 'three'
import type { StructuralFramingGraph } from './framing-graph'

export interface SimpsonConnectorsBuildOptions {
  getLevelY: (n: any) => number
}

export interface SimpsonConnectors3DResult {
  group: THREE.Group
  counts: Record<string, number>
  totalInstances: number
}

type Vec3Tuple = [number, number, number]

function isVec3Tuple(v: unknown): v is Vec3Tuple {
  return (
    Array.isArray(v) &&
    v.length >= 3 &&
    typeof v[0] === 'number' &&
    typeof v[1] === 'number' &&
    typeof v[2] === 'number' &&
    Number.isFinite(v[0]) &&
    Number.isFinite(v[1]) &&
    Number.isFinite(v[2])
  )
}

function safeFinite(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function memberKindOf(m: Record<string, unknown>): string {
  const raw = m.kind ?? m.memberKind ?? m.role ?? m.type ?? ''
  return typeof raw === 'string' ? raw.toLowerCase() : ''
}

interface HorizontalSeg3D {
  x1: number
  y1: number
  z1: number
  x2: number
  y2: number
  z2: number
  topY: number
  rotY: number
  kind: string
}

function extractHorizontalSeg3D(m: Record<string, unknown>, kind: string): HorizontalSeg3D | null {
  if (m.geomKind === 'box' && isVec3Tuple(m.center) && isVec3Tuple(m.size)) {
    const [cx, cy, cz] = m.center
    const [sx, sy, sz] = m.size
    const rotY = safeFinite(m.rotY, 0)
    const alongX = sx >= sz
    const majorHalf = 0.5 * (alongX ? sx : sz)
    if (majorHalf <= 1e-4) return null
    const dirX = alongX ? Math.cos(rotY) : Math.sin(rotY)
    const dirZ = alongX ? -Math.sin(rotY) : Math.cos(rotY)
    const x1 = cx - dirX * majorHalf
    const z1 = cz - dirZ * majorHalf
    const x2 = cx + dirX * majorHalf
    const z2 = cz + dirZ * majorHalf
    return {
      x1,
      y1: cy,
      z1,
      x2,
      y2: cy,
      z2,
      topY: cy + 0.5 * Math.max(0, sy),
      rotY: Math.atan2(x2 - x1, z2 - z1),
      kind,
    }
  }
  if (m.geomKind === 'segment' && isVec3Tuple(m.start) && isVec3Tuple(m.end)) {
    const [x1, y1, z1] = m.start
    const [x2, y2, z2] = m.end
    const horizLen = Math.hypot(x2 - x1, z2 - z1)
    if (horizLen <= 1e-4) return null
    const depthM = Math.max(0, safeFinite(m.depthM, 0.038))
    return {
      x1,
      y1,
      z1,
      x2,
      y2,
      z2,
      topY: 0.5 * (y1 + y2) + 0.5 * depthM,
      rotY: Math.atan2(x2 - x1, z2 - z1),
      kind,
    }
  }
  return null
}

function memberAxisRotY(m: Record<string, unknown>, fallback = 0): number {
  if (m.geomKind === 'segment' && isVec3Tuple(m.start) && isVec3Tuple(m.end)) {
    const dx = m.end[0] - m.start[0]
    const dz = m.end[2] - m.start[2]
    if (Math.hypot(dx, dz) > 1e-4) return Math.atan2(dx, dz)
  } else if (m.geomKind === 'box' && isVec3Tuple(m.size)) {
    const [sx, , sz] = m.size
    const rotY = safeFinite(m.rotY, 0)
    const alongX = sx >= sz
    const dirX = alongX ? Math.cos(rotY) : Math.sin(rotY)
    const dirZ = alongX ? -Math.sin(rotY) : Math.cos(rotY)
    if (Math.hypot(dirX, dirZ) > 1e-4) return Math.atan2(dirX, dirZ)
  }
  return fallback
}

function pointToSegDist2D(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
): { dist2D: number; u: number } {
  const vx = x2 - x1
  const vz = z2 - z1
  const lenSq = vx * vx + vz * vz
  if (lenSq <= 1e-10) {
    return { dist2D: Math.hypot(px - x1, pz - z1), u: 0 }
  }
  const u = clamp(((px - x1) * vx + (pz - z1) * vz) / lenSq, 0, 1)
  const qx = x1 + vx * u
  const qz = z1 + vz * u
  return { dist2D: Math.hypot(px - qx, pz - qz), u }
}

/**
 * Closest approach in 2D XZ between segment A (parameter t in [tMin, tMax])
 * and segment B (parameter u in [0, 1]).
 */
function closestSegToSeg2D(
  ax1: number,
  az1: number,
  ax2: number,
  az2: number,
  bx1: number,
  bz1: number,
  bx2: number,
  bz2: number,
  tMin = 0,
  tMax = 1,
): { dist2D: number; t: number; u: number } {
  const ux = ax2 - ax1
  const uz = az2 - az1
  const vx = bx2 - bx1
  const vz = bz2 - bz1
  const denom = ux * vz - uz * vx

  if (Math.abs(denom) > 1e-9) {
    const wx = bx1 - ax1
    const wz = bz1 - az1
    const tCross = (wx * vz - wz * vx) / denom
    const uCross = (wx * uz - wz * ux) / denom
    if (tCross >= tMin && tCross <= tMax && uCross >= 0 && uCross <= 1) {
      return { dist2D: 0, t: tCross, u: uCross }
    }
  }

  let bestDist = Infinity
  let bestT = tMin
  let bestU = 0

  for (const tCand of [tMin, tMax]) {
    const px = ax1 + ux * tCand
    const pz = az1 + uz * tCand
    const { dist2D, u } = pointToSegDist2D(px, pz, bx1, bz1, bx2, bz2)
    if (dist2D < bestDist) {
      bestDist = dist2D
      bestT = tCand
      bestU = u
    }
  }

  const lenASq = ux * ux + uz * uz
  for (const uCand of [0, 1]) {
    const qx = bx1 + vx * uCand
    const qz = bz1 + vz * uCand
    const tProj =
      lenASq > 1e-10 ? clamp(((qx - ax1) * ux + (qz - az1) * uz) / lenASq, tMin, tMax) : tMin
    const px = ax1 + ux * tProj
    const pz = az1 + uz * tProj
    const d = Math.hypot(px - qx, pz - qz)
    if (d < bestDist) {
      bestDist = d
      bestT = tProj
      bestU = uCand
    }
  }

  return { dist2D: bestDist, t: bestT, u: bestU }
}

export function buildSimpsonConnectors3D(
  nodes: Record<string, any>,
  graph: StructuralFramingGraph,
  opts: SimpsonConnectorsBuildOptions,
): SimpsonConnectors3DResult {
  const group = new THREE.Group()
  group.name = 'SimpsonStrongTieConnectors'

  const galvSteelMat = new THREE.MeshStandardMaterial({
    color: '#DCE4EE',
    emissive: '#334155',
    emissiveIntensity: 0.14,
    roughness: 0.24,
    metalness: 0.82,
  })

  const simpsonBlueMat = new THREE.MeshStandardMaterial({
    color: '#0284C7',
    emissive: '#0369A1',
    emissiveIntensity: 0.18,
    roughness: 0.28,
    metalness: 0.68,
  })

  const unitBox = new THREE.BoxGeometry(1, 1, 1)
  const dummy = new THREE.Object3D()

  const h25aMatrices: THREE.Matrix4[] = []
  const lssuStandardMatrices: THREE.Matrix4[] = []
  const lssuVaultedMatrices: THREE.Matrix4[] = []
  const lusMatrices: THREE.Matrix4[] = []
  const hhusMatrices: THREE.Matrix4[] = []
  const postCapBaseMatrices: THREE.Matrix4[] = []
  const strapMatrices: THREE.Matrix4[] = []
  const holdDownMatrices: THREE.Matrix4[] = []
  const anchorBoltMatrices: THREE.Matrix4[] = []
  const clipMatrices: THREE.Matrix4[] = []

  const counts: Record<string, number> = {
    'H2.5A': 0,
    LSSU210: 0,
    'LUS210/LUS212': 0,
    HHUS410: 0,
    'LPC6Z/ABU66Z': 0,
    'LSTA24/CS-PF': 0,
    'HDU5/STHD14': 0,
    SSTB16: 0,
    'A35/LTP4': 0,
  }

  const pushBox = (
    target: THREE.Matrix4[],
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    rotY = 0,
  ): boolean => {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z) ||
      !Number.isFinite(sx) ||
      !Number.isFinite(sy) ||
      !Number.isFinite(sz) ||
      sx <= 0 ||
      sy <= 0 ||
      sz <= 0
    ) {
      return false
    }
    dummy.position.set(x, y, z)
    dummy.rotation.set(0, Number.isFinite(rotY) ? rotY : 0, 0)
    dummy.scale.set(sx, sy, sz)
    dummy.updateMatrix()
    target.push(dummy.matrix.clone())
    return true
  }

  const members: Array<Record<string, unknown>> = Array.isArray(graph?.members)
    ? (graph.members as unknown as Array<Record<string, unknown>>)
    : []
  const hardware: Array<Record<string, unknown>> = Array.isArray(graph?.hardware)
    ? (graph.hardware as unknown as Array<Record<string, unknown>>)
    : []

  // Index members by ID and pre-collect bearing plates, girders, floor joists, and stud supports
  const memberById = new Map<string, Record<string, unknown>>()
  const rafterBearingPlates: HorizontalSeg3D[] = []
  const spandrelCandidates: Array<{ m: Record<string, unknown>; seg: HorizontalSeg3D }> = []
  const studSupportSegments: HorizontalSeg3D[] = []
  const girderSegments: HorizontalSeg3D[] = []

  interface SpanBox {
    cx: number
    cy: number
    cz: number
    minX: number
    maxX: number
    minZ: number
    maxZ: number
    rotY: number
    alongZ: boolean
  }

  const floorJoists: SpanBox[] = []
  const rawGableStuds: Array<{ lowX: number; lowY: number; lowZ: number; hasOwnRotY: boolean; rotY: number }> = []
  const perimeterPlates: Array<{ x1: number; y1: number; z1: number; x2: number; y2: number; z2: number }> = []

  for (const m of members) {
    if (typeof m.id === 'string' && m.id.length > 0) {
      memberById.set(m.id, m)
    }
    const kind = memberKindOf(m)

    if (kind === 'wall-top-plate' || kind === 'purlin-beam') {
      const seg = extractHorizontalSeg3D(m, kind)
      if (seg) {
        rafterBearingPlates.push(seg)
        if (kind === 'wall-top-plate') {
          studSupportSegments.push(seg)
        }
      }
    } else if (kind === 'vault-spandrel-plate') {
      const seg = extractHorizontalSeg3D(m, kind)
      if (seg) {
        spandrelCandidates.push({ m, seg })
        studSupportSegments.push(seg)
      }
    } else if (
      kind === 'wall-bottom-plate' ||
      kind === 'gable-bottom-plate' ||
      kind === 'ceiling-joist'
    ) {
      const seg = extractHorizontalSeg3D(m, kind)
      if (seg) {
        studSupportSegments.push(seg)
      }
    }

    if (kind.includes('girder') || kind === 'floor-beam') {
      const seg = extractHorizontalSeg3D(m, kind)
      if (seg) {
        girderSegments.push(seg)
      }
    }

    if (kind.includes('floor-joist') || kind === 'joist') {
      if (m.geomKind === 'box' && isVec3Tuple(m.center) && isVec3Tuple(m.size)) {
        const [cx, cy, cz] = m.center
        const [sx, , sz] = m.size
        const rotY = safeFinite(m.rotY, 0)
        const cosR = Math.abs(Math.cos(rotY))
        const sinR = Math.abs(Math.sin(rotY))
        const halfX = 0.5 * (sx * cosR + sz * sinR)
        const halfZ = 0.5 * (sx * sinR + sz * cosR)
        floorJoists.push({
          cx,
          cy,
          cz,
          minX: cx - halfX,
          maxX: cx + halfX,
          minZ: cz - halfZ,
          maxZ: cz + halfZ,
          rotY,
          alongZ: halfZ >= halfX,
        })
      } else if (m.geomKind === 'segment' && isVec3Tuple(m.start) && isVec3Tuple(m.end)) {
        const [x1, y1, z1] = m.start
        const [x2, y2, z2] = m.end
        const minX = Math.min(x1, x2)
        const maxX = Math.max(x1, x2)
        const minZ = Math.min(z1, z2)
        const maxZ = Math.max(z1, z2)
        floorJoists.push({
          cx: 0.5 * (x1 + x2),
          cy: 0.5 * (y1 + y2),
          cz: 0.5 * (z1 + z2),
          minX,
          maxX,
          minZ,
          maxZ,
          rotY: Math.atan2(x2 - x1, z2 - z1),
          alongZ: maxZ - minZ >= maxX - minX,
        })
      }
    }

    if (
      (kind === 'gable-stud' || kind === 'vault-gable-stud' || kind.includes('gable-stud')) &&
      !kind.includes('cripple')
    ) {
      if (m.geomKind === 'box' && isVec3Tuple(m.center) && isVec3Tuple(m.size)) {
        rawGableStuds.push({
          lowX: m.center[0],
          lowY: m.center[1] - 0.5 * m.size[1],
          lowZ: m.center[2],
          hasOwnRotY: typeof m.rotY === 'number' && Number.isFinite(m.rotY) && Math.abs(m.rotY) > 1e-6,
          rotY: safeFinite(m.rotY, 0),
        })
      } else if (m.geomKind === 'segment' && isVec3Tuple(m.start) && isVec3Tuple(m.end)) {
        const low = m.start[1] <= m.end[1] ? m.start : m.end
        rawGableStuds.push({
          lowX: low[0],
          lowY: low[1],
          lowZ: low[2],
          hasOwnRotY: false,
          rotY: 0,
        })
      }
    }

    if (
      kind === 'wall-bottom-plate' ||
      kind === 'rim-joist' ||
      kind.includes('bottom-plate') ||
      kind.includes('rim-joist')
    ) {
      if (m.geomKind === 'box' && isVec3Tuple(m.center) && isVec3Tuple(m.size)) {
        const [cx, cy, cz] = m.center
        const [sx, , sz] = m.size
        const rotY = safeFinite(m.rotY, 0)
        const majorHalf = 0.5 * Math.max(sx, sz)
        const alongX = sx >= sz
        const dirX = alongX ? Math.cos(rotY) : Math.sin(rotY)
        const dirZ = alongX ? -Math.sin(rotY) : Math.cos(rotY)
        perimeterPlates.push({
          x1: cx - dirX * majorHalf,
          y1: cy,
          z1: cz - dirZ * majorHalf,
          x2: cx + dirX * majorHalf,
          y2: cy,
          z2: cz + dirZ * majorHalf,
        })
      } else if (m.geomKind === 'segment' && isVec3Tuple(m.start) && isVec3Tuple(m.end)) {
        perimeterPlates.push({
          x1: m.start[0],
          y1: m.start[1],
          z1: m.start[2],
          x2: m.end[0],
          y2: m.end[1],
          z2: m.end[2],
        })
      }
    }
  }

  // Filter vault-spandrel-plate entries so only upper double top plates (never lower bottom spandrel plates) act as rafter seats
  for (const cand of spandrelCandidates) {
    const { m, seg } = cand
    const depthM =
      m.geomKind === 'box' && isVec3Tuple(m.size)
        ? m.size[1]
        : safeFinite(m.depthM, 0.038)
    const midX = 0.5 * (seg.x1 + seg.x2)
    const midZ = 0.5 * (seg.z1 + seg.z2)
    const midY = 0.5 * (seg.y1 + seg.y2)
    const hasHigherSibling = spandrelCandidates.some((other) => {
      if (other === cand) return false
      const oMidY = 0.5 * (other.seg.y1 + other.seg.y2)
      if (oMidY <= midY + 0.08) return false
      const { dist2D } = pointToSegDist2D(
        midX,
        midZ,
        other.seg.x1,
        other.seg.z1,
        other.seg.x2,
        other.seg.z2,
      )
      return dist2D <= 0.15
    })
    if (!hasHigherSibling || depthM >= 0.06) {
      rafterBearingPlates.push(seg)
    }
  }

  // Filter gable studs strictly to base-bearing studs (<= 0.06m from an actual plate/joist) and align rotY to wall plane
  const gableStudBases: Array<{ x: number; y: number; z: number; rotY: number }> = []
  for (const gs of rawGableStuds) {
    let bestDist3D = Infinity
    let bestSupportRotY = gs.rotY
    for (const sup of studSupportSegments) {
      const { dist2D, u } = pointToSegDist2D(gs.lowX, gs.lowZ, sup.x1, sup.z1, sup.x2, sup.z2)
      if (dist2D > 0.06) continue
      const supCenterY = sup.y1 + (sup.y2 - sup.y1) * u
      const dyCenter = Math.abs(gs.lowY - supCenterY)
      const dyTop = Math.abs(gs.lowY - sup.topY)
      const dy = Math.min(dyCenter, dyTop)
      if (dy > 0.06) continue
      const d3 = Math.hypot(dist2D, dy)
      if (d3 <= 0.06 && d3 < bestDist3D) {
        bestDist3D = d3
        bestSupportRotY = sup.kind === 'ceiling-joist' ? sup.rotY + Math.PI / 2 : sup.rotY
      }
    }
    if (bestDist3D <= 0.06) {
      gableStudBases.push({
        x: gs.lowX,
        y: gs.lowY + 0.05,
        z: gs.lowZ,
        rotY: gs.hasOwnRotY ? gs.rotY : bestSupportRotY,
      })
    }
  }

  // =========================================================================
  // 1. H2.5A HURRICANE TIES ALONG COMMON, CATHEDRAL & EAVE JACK RAFTER SEATS
  // =========================================================================
  const h25aPlaced: Vec3Tuple[] = []
  const isNearExistingH25a = (x: number, y: number, z: number): boolean => {
    for (const p of h25aPlaced) {
      if (Math.hypot(p[0] - x, p[1] - y, p[2] - z) <= 0.08) return true
    }
    return false
  }

  for (const m of members) {
    const kind = memberKindOf(m)
    const isCommonRafter = kind === 'common-rafter' || kind.includes('common-rafter')
    const isCathedralRafter = kind === 'cathedral-rafter' || kind.includes('cathedral-rafter')
    const isJackRafter = kind === 'jack-rafter'
    if (!isCommonRafter && !isCathedralRafter && !isJackRafter) continue
    if (!isVec3Tuple(m.start) || !isVec3Tuple(m.end)) continue

    const s = m.start
    const e = m.end
    const high = s[1] >= e[1] ? s : e
    const low = s[1] >= e[1] ? e : s

    const dx = low[0] - high[0]
    const dy = low[1] - high[1]
    const dz = low[2] - high[2]
    const horizLen = Math.hypot(dx, dz)
    const segLen = Math.hypot(dx, dy, dz)
    if (segLen < 0.25) continue

    const rotY = horizLen > 1e-4 ? Math.atan2(dx, dz) : 0

    // Place H2.5A ties ONLY at verified 3D rafter-to-plate bearing seats (horizontal <= 0.12m AND vertical <= 0.22m)
    for (const plate of rafterBearingPlates) {
      const { dist2D, t, u } = closestSegToSeg2D(
        high[0],
        high[2],
        low[0],
        low[2],
        plate.x1,
        plate.z1,
        plate.x2,
        plate.z2,
        0.05,
        1.0,
      )
      if (dist2D > 0.12) continue

      const ry = high[1] + dy * t
      const plateCenterY = plate.y1 + (plate.y2 - plate.y1) * u
      const vertDiff = Math.min(Math.abs(ry - plateCenterY), Math.abs(ry - plate.topY))
      if (vertDiff > 0.22) continue

      const bx = high[0] + dx * t
      const by = ry
      const bz = high[2] + dz * t
      if (isNearExistingH25a(bx, by - 0.02, bz)) continue

      if (pushBox(h25aMatrices, bx, by - 0.02, bz, 0.06, 0.16, 0.07, rotY)) {
        h25aPlaced.push([bx, by - 0.02, bz])
        counts['H2.5A'] += 1
      }
    }
  }

  // =========================================================================
  // 2 & 3a & 7a. GRAPH HARDWARE (SLOPED HANGERS, JOIST HANGERS, HOLD-DOWNS)
  // =========================================================================
  const holdDownPlaced: Vec3Tuple[] = []
  const isNearExistingHoldDown = (x: number, y: number, z: number): boolean => {
    for (const p of holdDownPlaced) {
      if (Math.hypot(p[0] - x, p[1] - y, p[2] - z) <= 0.15) return true
    }
    return false
  }
  const lusPlaced: Vec3Tuple[] = []
  const isNearExistingLus = (x: number, y: number, z: number): boolean => {
    for (const p of lusPlaced) {
      if (Math.hypot(p[0] - x, p[1] - y, p[2] - z) <= 0.02) return true
    }
    return false
  }
  const pushLusHanger = (x: number, y: number, z: number, sx: number, sy: number, sz: number, rotY = 0): boolean => {
    if (isNearExistingLus(x, y, z)) return false
    if (!pushBox(lusMatrices, x, y, z, sx, sy, sz, rotY)) return false
    lusPlaced.push([x, y, z])
    counts['LUS210/LUS212'] += 1
    return true
  }

  const resolveAttachedMembers = (hw: Record<string, unknown>): Array<Record<string, unknown>> => {
    if (!Array.isArray(hw.attachedMemberIds)) return []
    const out: Array<Record<string, unknown>> = []
    const seen = new Set<string>()
    for (const rawId of hw.attachedMemberIds) {
      if (typeof rawId !== 'string' || rawId.length === 0 || seen.has(rawId)) continue
      const found = memberById.get(rawId)
      if (found) {
        seen.add(rawId)
        out.push(found)
      }
    }
    return out
  }

  const resolveHangerRotY = (
    attached: Array<Record<string, unknown>>,
    preferRoles: string[],
    hx: number,
    hz: number,
  ): number => {
    // Endpoint-proximity disambiguation: the carried/terminating member ends at (hx, hz),
    // while the continuous carrying beam/header/trimmer spans past it.
    const withDist = attached
      .map((m) => {
        const seg = extractHorizontalSeg3D(m, memberKindOf(m))
        const endDist = seg
          ? Math.min(Math.hypot(hx - seg.x1, hz - seg.z1), Math.hypot(hx - seg.x2, hz - seg.z2))
          : Infinity
        return { m, endDist }
      })
      .sort((a, b) => a.endDist - b.endDist)

    if (withDist.length >= 2 && withDist[0]!.endDist + 0.08 < withDist[1]!.endDist) {
      return memberAxisRotY(withDist[0]!.m, 0)
    }

    for (const roleHint of preferRoles) {
      for (const m of attached) {
        if (roleHint === 'ceiling-joist' && m.visualBucket === 'header-beam') continue
        const k = memberKindOf(m)
        if (k === roleHint || k.includes(roleHint)) {
          return memberAxisRotY(m, 0)
        }
      }
    }
    return attached.length > 0 ? memberAxisRotY(attached[0]!, 0) : 0
  }

  for (const hw of hardware) {
    const qty = safeFinite(hw.quantity, 1)
    if (qty <= 0 || !isVec3Tuple(hw.position)) continue
    const [hx, hy, hz] = hw.position
    const kind = typeof hw.kind === 'string' ? hw.kind.toLowerCase() : ''

    if (kind === 'sloped-hanger') {
      const attached = resolveAttachedMembers(hw)
      if (attached.length < 2) continue
      const hangerRotY = resolveHangerRotY(attached, ['collar-tie', 'rafter'], hx, hz)
      const isVaulted = typeof hw.vaultId === 'string' && hw.vaultId.length > 0
      if (
        pushBox(
          isVaulted ? lssuVaultedMatrices : lssuStandardMatrices,
          hx,
          hy,
          hz,
          0.085,
          0.19,
          0.105,
          hangerRotY,
        )
      ) {
        counts.LSSU210 += 1
      }
    } else if (kind === 'joist-hanger') {
      const attached = resolveAttachedMembers(hw)
      if (attached.length < 2) continue
      const hangerRotY = resolveHangerRotY(attached, ['ceiling-joist', 'floor-joist', 'joist'], hx, hz)
      pushLusHanger(hx, hy, hz, 0.068, 0.22, 0.085, hangerRotY)
    } else if (kind === 'hold-down') {
      if (!isNearExistingHoldDown(hx, hy, hz)) {
        if (pushBox(holdDownMatrices, hx, hy, hz, 0.095, 0.38, 0.095)) {
          holdDownPlaced.push([hx, hy, hz])
          counts['HDU5/STHD14'] += 1
        }
      }
    }
  }

  // =========================================================================
  // 3b..8. SCENE `structural:connector` NODES BY SIMPSON STRONG-TIE SKU
  // =========================================================================
  const hasGraphSlopedHangers = lssuVaultedMatrices.length + lssuStandardMatrices.length > 0
  let gableStudCursor = 0
  let plateSegmentCursor = 0

  for (const node of Object.values(nodes ?? {})) {
    if (!node || typeof node !== 'object') continue
    const nodeType = typeof node.type === 'string' ? node.type : ''
    if (nodeType !== 'structural:connector') continue

    const rawSku = typeof node.sku === 'string' ? node.sku.trim().toUpperCase() : ''
    if (!rawSku) continue

    const y0 = safeFinite(opts?.getLevelY?.(node), 0)
    const hasPos = isVec3Tuple(node.position)
    const px = hasPos ? node.position[0] : 0
    const py = hasPos ? y0 + node.position[1] : y0
    const pz = hasPos ? node.position[2] : 0
    const qty = Math.round(safeFinite(node.quantity, 1))
    if (qty <= 0) continue
    const nodeRotY = isVec3Tuple(node.rotation)
      ? node.rotation[1]
      : safeFinite(node.rotY ?? node.rotationY, 0)

    if (rawSku === 'LUS212' || rawSku === 'LUS210') {
      let placedForNode = 0
      if (hasPos && floorJoists.length > 0) {
        const gz = pz
        const gx = px

        // Match nearest crawlspace/floor girder passing through (px, py, pz) to bound orthogonal span
        let matchedGirder: HorizontalSeg3D | null = null
        let bestGirderDist = 0.45
        for (const g of girderSegments) {
          const gMidY = 0.5 * (g.y1 + g.y2)
          if (Math.abs(gMidY - py) > 0.45) continue
          const { dist2D } = pointToSegDist2D(gx, gz, g.x1, g.z1, g.x2, g.z2)
          if (dist2D < bestGirderDist) {
            bestGirderDist = dist2D
            matchedGirder = g
          }
        }

        const girderMinX = matchedGirder ? Math.min(matchedGirder.x1, matchedGirder.x2) - 0.15 : gx - 4.0
        const girderMaxX = matchedGirder ? Math.max(matchedGirder.x1, matchedGirder.x2) + 0.15 : gx + 4.0
        const girderMinZ = matchedGirder ? Math.min(matchedGirder.z1, matchedGirder.z2) - 0.15 : gz - 4.0
        const girderMaxZ = matchedGirder ? Math.max(matchedGirder.z1, matchedGirder.z2) + 0.15 : gz + 4.0

        const candidateJoists = floorJoists
          .filter((fj) => {
            if (Math.abs(fj.cy - py) > 0.45) return false
            if (fj.alongZ) {
              return fj.cx >= girderMinX && fj.cx <= girderMaxX
            }
            return fj.cz >= girderMinZ && fj.cz <= girderMaxZ
          })
          .sort((a, b) => {
            const da = a.alongZ ? Math.abs(a.cx - gx) : Math.abs(a.cz - gz)
            const db = b.alongZ ? Math.abs(b.cx - gx) : Math.abs(b.cz - gz)
            return da - db
          })

        for (const fj of candidateJoists) {
          if (placedForNode >= qty) break
          if (fj.alongZ && fj.minZ < gz - 0.12 && fj.maxZ > gz + 0.12) {
            for (const side of [-1, 1] as const) {
              if (placedForNode >= qty) break
              if (pushLusHanger(fj.cx, py, gz + side * 0.065, 0.068, 0.22, 0.085, 0)) {
                placedForNode += 1
              }
            }
          } else if (!fj.alongZ && fj.minX < gx - 0.12 && fj.maxX > gx + 0.12) {
            for (const side of [-1, 1] as const) {
              if (placedForNode >= qty) break
              if (pushLusHanger(gx + side * 0.065, py, fj.cz, 0.068, 0.22, 0.085, Math.PI / 2)) {
                placedForNode += 1
              }
            }
          } else if (fj.alongZ && (Math.abs(fj.minZ - gz) <= 0.22 || Math.abs(fj.maxZ - gz) <= 0.22)) {
            const faceSign = Math.abs(fj.minZ - gz) <= Math.abs(fj.maxZ - gz) ? 1 : -1
            if (pushLusHanger(fj.cx, py, gz + faceSign * 0.065, 0.068, 0.22, 0.085, 0)) {
              placedForNode += 1
            }
          } else if (!fj.alongZ && (Math.abs(fj.minX - gx) <= 0.22 || Math.abs(fj.maxX - gx) <= 0.22)) {
            const faceSign = Math.abs(fj.minX - gx) <= Math.abs(fj.maxX - gx) ? 1 : -1
            if (pushLusHanger(gx + faceSign * 0.065, py, fj.cz, 0.068, 0.22, 0.085, Math.PI / 2)) {
              placedForNode += 1
            }
          }
        }
      }
      if (placedForNode === 0 && hasPos) {
        pushLusHanger(px, py, pz, 0.068, 0.22, 0.085, nodeRotY)
      }
    } else if (rawSku === 'HHUS410') {
      if (hasPos && pushBox(hhusMatrices, px, py, pz, 0.14, 0.26, 0.12, nodeRotY)) {
        counts.HHUS410 += 1
      }
    } else if (rawSku === 'LPC6Z') {
      if (hasPos && pushBox(postCapBaseMatrices, px, py, pz, 0.17, 0.12, 0.17, nodeRotY)) {
        counts['LPC6Z/ABU66Z'] += 1
      }
    } else if (rawSku === 'ABU66Z') {
      if (hasPos && pushBox(postCapBaseMatrices, px, py, pz, 0.17, 0.14, 0.17, nodeRotY)) {
        counts['LPC6Z/ABU66Z'] += 1
      }
    } else if (rawSku === 'LSTA24') {
      if (hasPos) {
        const cosR = Math.cos(nodeRotY)
        const sinR = Math.sin(nodeRotY)
        const strapCount = Math.min(qty, 32)
        for (let i = 0; i < strapCount; i++) {
          const offset = (i - (strapCount - 1) * 0.5) * 0.56
          const ox = cosR * offset
          const oz = -sinR * offset
          if (pushBox(strapMatrices, px + ox, py, pz + oz, 0.045, 0.56, 0.025, nodeRotY)) {
            counts['LSTA24/CS-PF'] += 1
          }
        }
      }
    } else if (rawSku === 'CS-PF') {
      if (hasPos && pushBox(strapMatrices, px, py, pz, 0.06, 0.65, 0.03, nodeRotY)) {
        counts['LSTA24/CS-PF'] += 1
      }
    } else if (rawSku === 'STHD14' || rawSku === 'HDU5-SDS2.5' || rawSku.startsWith('HDU')) {
      if (hasPos && !isNearExistingHoldDown(px, py, pz)) {
        if (pushBox(holdDownMatrices, px, py, pz, 0.095, 0.38, 0.095, nodeRotY)) {
          holdDownPlaced.push([px, py, pz])
          counts['HDU5/STHD14'] += 1
        }
      }
    } else if (rawSku === 'SSTB16' || rawSku.startsWith('SSTB')) {
      if (hasPos && pushBox(anchorBoltMatrices, px, py, pz, 0.04, 0.32, 0.04, nodeRotY)) {
        counts.SSTB16 += 1
      }
    } else if (rawSku === 'A35') {
      let placed = 0
      while (placed < qty && gableStudCursor < gableStudBases.length) {
        const gs = gableStudBases[gableStudCursor]!
        gableStudCursor += 2 // every 2nd gable stud
        if (pushBox(clipMatrices, gs.x, gs.y, gs.z, 0.055, 0.095, 0.055, gs.rotY)) {
          counts['A35/LTP4'] += 1
          placed += 1
        }
      }
      if (placed === 0 && hasPos) {
        if (pushBox(clipMatrices, px, py, pz, 0.055, 0.095, 0.055, nodeRotY)) {
          counts['A35/LTP4'] += 1
        }
      }
    } else if (rawSku === 'LTP4') {
      let placed = 0
      while (placed < qty && plateSegmentCursor < perimeterPlates.length) {
        const seg = perimeterPlates[plateSegmentCursor]!
        plateSegmentCursor += 1
        const dx = seg.x2 - seg.x1
        const dz = seg.z2 - seg.z1
        const segLen = Math.hypot(dx, dz)
        if (segLen < 0.5) continue
        const steps = Math.max(1, Math.floor(segLen / 1.2))
        const rotY = Math.atan2(dx, dz) + Math.PI / 2
        for (let i = 0; i < steps && placed < qty; i++) {
          const t = (i + 0.5) / steps
          const lx = seg.x1 + dx * t
          const ly = seg.y1 + (seg.y2 - seg.y1) * t - 0.04
          const lz = seg.z1 + dz * t
          if (pushBox(clipMatrices, lx, ly, lz, 0.08, 0.12, 0.025, rotY)) {
            counts['A35/LTP4'] += 1
            placed += 1
          }
        }
      }
      if (placed === 0 && hasPos) {
        if (pushBox(clipMatrices, px, py, pz, 0.08, 0.12, 0.025, nodeRotY)) {
          counts['A35/LTP4'] += 1
        }
      }
    } else if (rawSku === 'LSSU210' || rawSku === 'LSSU28') {
      if (hasPos && !hasGraphSlopedHangers) {
        if (pushBox(lssuVaultedMatrices, px, py, pz, 0.085, 0.19, 0.105, nodeRotY)) {
          counts.LSSU210 += 1
        }
      }
    }
  }

  let totalInstances = 0
  const addInstancedBatch = (
    matrices: THREE.Matrix4[],
    material: THREE.Material,
    name: string,
    extraUserData?: Record<string, unknown>,
  ) => {
    if (matrices.length === 0) return
    const inst = new THREE.InstancedMesh(unitBox, material, matrices.length)
    inst.name = name
    inst.castShadow = true
    inst.receiveShadow = true
    for (let i = 0; i < matrices.length; i++) {
      inst.setMatrixAt(i, matrices[i]!)
    }
    inst.instanceMatrix.needsUpdate = true
    if (extraUserData) {
      Object.assign(inst.userData, extraUserData)
    }
    group.add(inst)
    totalInstances += matrices.length
  }

  addInstancedBatch(h25aMatrices, galvSteelMat, 'SimpsonH25AHurricaneTies')
  addInstancedBatch(lssuStandardMatrices, galvSteelMat, 'SimpsonLSSUSlopedHangers')
  addInstancedBatch(lssuVaultedMatrices, galvSteelMat, 'SimpsonLSSUVaultedSlopedHangers', {
    ceilingMode: 'vaulted',
  })
  addInstancedBatch(lusMatrices, galvSteelMat, 'SimpsonLUSJoistHangers')
  addInstancedBatch(hhusMatrices, galvSteelMat, 'SimpsonHHUSGirderHangers')
  addInstancedBatch(postCapBaseMatrices, galvSteelMat, 'SimpsonPostCapsAndBases')
  addInstancedBatch(strapMatrices, galvSteelMat, 'SimpsonLSTAHeaderStraps')
  addInstancedBatch(holdDownMatrices, simpsonBlueMat, 'SimpsonHoldDowns')
  addInstancedBatch(anchorBoltMatrices, simpsonBlueMat, 'SimpsonSSTBAnchorBolts')
  addInstancedBatch(clipMatrices, galvSteelMat, 'SimpsonA35AndLTP4Clips')

  return { group, counts, totalInstances }
}
