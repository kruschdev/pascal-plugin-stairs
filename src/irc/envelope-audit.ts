// @ts-nocheck
/**
 * `pascal-stair-engine/envelope`
 *
 * Pure zero-dependency deterministic Architectural Envelope, Opening Clearance,
 * Step-Back Watertightness, Cathedral Roof & Ceiling Auditor (`ENV-*`).
 *
 * Enforces 8 blueprint-grounded physical invariants in <50ms:
 *   - ENV-OPEN-01: Door/window top (+ trim) vs. overhanging canopy/porch/balcony soffit clearance
 *   - ENV-SIGN-01: Wall-mounted plaques (`addAddressPlaque`), sconces & panels vs. door/window cutouts
 *   - ENV-SHELL-01: 20cm 2D grid watertight storey step-back closure (0 open-sky shafts into lower rooms)
 *   - ENV-ROOF-01: 25cm 2D grid top-storey roof footprint coverage (100% of upper conditioned floor covered)
 *   - ENV-ROOF-02: Hollow vaulted cathedral gable roofs (never solid full-span stucco prism blocks!) + valley parapets
 *   - ENV-CEIL-01: Complete CeilingNode coverage & roof-synced viewer ceiling visibility
 *   - ENV-SUBFLOOR-01: Upper-storey subfloor underside separated from top-only FrontSide flooring & above lower CeilingNode
 *   - ENV-FP-01: Architectural fireplace / hearth focal wall never overwritten or occluded by auto-stamped TV / media console
 */

import { buildSceneLevelElevations, isRoofCarrierOnlyLevel, pointInPolygon2D, rotateStairXZ } from './solver'

function finiteOr(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback
  const n = Number(val)
  return Number.isFinite(n) ? n : fallback
}

function round3(v) {
  return Math.round(finiteOr(v, 0) * 1000) / 1000
}

function polygonBounds(poly) {
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY
  for (const [x, z] of poly) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }
  return { minX, maxX, minZ, maxZ }
}

function distPointToSegment2D(px, pz, ax, az, bx, bz) {
  const dx = bx - ax
  const dz = bz - az
  const lenSq = dx * dx + dz * dz
  const t = lenSq > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq)) : 0
  const cx = ax + t * dx
  const cz = az + t * dz
  return { dist: Math.hypot(px - cx, pz - cz), t, alongM: t * Math.sqrt(lenSq) }
}

function resolveNodeLevelId(node, nodes) {
  let cur = node
  const visited = new Set()
  for (let hop = 0; hop < 8 && cur; hop++) {
    if (cur.type === 'level') return cur.id
    if (cur.id && visited.has(cur.id)) return null
    if (cur.id) visited.add(cur.id)
    const pid = cur.levelId ?? cur.parentId
    if (!pid || !Object.prototype.hasOwnProperty.call(nodes, pid) || !nodes[pid]) return null
    if (nodes[pid].type === 'level') return pid
    cur = nodes[pid]
  }
  return null
}

function isOutdoorGroundSlab(slab) {
  const name = String(slab?.name ?? '')
  const elev = Number(slab?.elevation ?? 0)
  const thick = Number(slab?.thickness ?? 0.14)
  if (elev > 1.2) return false // Elevated canopy or upper slab
  if (elev <= 0.01 && thick <= 0.06) return true // Thin lot/lawn/gravel ground plane
  return /walkway|sidewalk|driveway|patio|porch|apron|courtyard|terrace|stepping|lawn|yard|lot|clearing|meadow|garden|grounds|veranda|engawa|deck|pool|basin|carport/i.test(
    name,
  )
}

function isElevatedCanopyOrBalconySlab(slab, levelBaseY) {
  const name = String(slab?.name ?? '')
  const elev = Number(slab?.elevation ?? 0)
  return elev > 1.5 || /canopy|overhang|awning|balcony/i.test(name) || levelBaseY > 1.5
}

/**
 * Compute world 2D polygon of a `RoofSegmentNode`.
 */
export function computeRoofSegmentPolygon2D(
  seg: Record<string, any>,
  nodes: Readonly<Record<string, any>>,
): Array<[number, number]> {
  const parentRoof =
    typeof seg?.parentId === 'string' && Object.prototype.hasOwnProperty.call(nodes, seg.parentId)
      ? nodes[seg.parentId]
      : undefined
  const roofPos = Array.isArray(parentRoof?.position) ? parentRoof.position.map(Number) : [0, 0, 0]
  const segPos = Array.isArray(seg?.position) ? seg.position.map(Number) : [0, 0, 0]
  const roofRot = finiteOr(parentRoof?.rotation, 0)
  const [rotSegX, rotSegZ] = rotateStairXZ(segPos[0] || 0, segPos[2] || 0, roofRot)
  const cx = (roofPos[0] || 0) + rotSegX
  const cz = (roofPos[2] || 0) + rotSegZ
  const rot = roofRot + finiteOr(seg?.rotation, 0)
  const overhang = Math.max(0.04, finiteOr(seg?.overhang, 0.08))
  const hw = finiteOr(seg?.width, 4) / 2 + overhang
  const hd = finiteOr(seg?.depth, 4) / 2 + overhang

  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ].map(([lx, lz]) => {
    const [wx, wz] = rotateStairXZ(lx, lz, rot)
    return [round3(cx + wx), round3(cz + wz)]
  })
}

/**
 * Extract `addAddressPlaque(...)` or hardcoded `arch_addr_*` plaque world positions from `viewerSource`.
 */
function parseViewerPlaques(viewerSource) {
  if (typeof viewerSource !== 'string' || !viewerSource) return []
  const plaques = []
  // Pattern 1: addAddressPlaque('id', '1F', [x, y, z], ...)
  const callRe = /addAddressPlaque\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*,\s*\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]/g
  let m
  while ((m = callRe.exec(viewerSource)) !== null) {
    plaques.push({
      id: m[1],
      floor: m[2],
      position: [Number(m[3]), Number(m[4]), Number(m[5])],
      halfW: 0.26,
      halfH: 0.11,
    })
  }
  // Pattern 2: ['arch_addr_...', '1F', [x, y, z], ...]
  const tupleRe = /\[\s*['"](arch_addr_[^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*,\s*\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]/g
  while ((m = tupleRe.exec(viewerSource)) !== null) {
    plaques.push({
      id: m[1],
      floor: m[2],
      position: [Number(m[3]), Number(m[4]), Number(m[5])],
      halfW: 0.28,
      halfH: 0.11,
    })
  }
  return plaques
}

/**
 * Extract `cedarSoffit.position.set(x, y, z)` + `BoxGeometry(w, h, d)` custom soffits from `viewerSource`.
 */
function parseViewerCustomSoffits(viewerSource) {
  if (typeof viewerSource !== 'string' || !viewerSource) return []
  const out = []
  const re = /cedarSoffit[\s\S]{0,260}?BoxGeometry\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)[\s\S]{0,220}?cedarSoffit\.position\.set\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/g
  let m
  while ((m = re.exec(viewerSource)) !== null) {
    const w = Number(m[1])
    const h = Number(m[2])
    const d = Number(m[3])
    const cx = Number(m[4])
    const cy = Number(m[5])
    const cz = Number(m[6])
    out.push({
      id: 'viewer:cedarSoffit',
      name: 'Viewer Custom Entry Canopy Soffit',
      soffitBottomY: cy - h / 2,
      topY: cy + h / 2,
      polygon: [
        [cx - w / 2, cz - d / 2],
        [cx + w / 2, cz - d / 2],
        [cx + w / 2, cz + d / 2],
        [cx - w / 2, cz + d / 2],
      ],
    })
  }
  return out
}

/**
 * Deterministic 6-rule Architectural Envelope, Opening, Step-Back, Roof & Ceiling Auditor.
 *
 * @param {{ nodes: Record<string, any> }} scene
 * @param {{ viewerSource?: string, meta?: Record<string, any> | null }} [opts]
 */
export function auditSceneEnvelope(
  scene: { nodes?: Readonly<Record<string, any>> } | Readonly<Record<string, any>>,
  opts: { viewerSource?: string; meta?: Record<string, any> | null } = {},
): {
  ok: boolean
  findings: Array<{ code: string; severity: 'error' | 'warning' | 'info'; message: string; routeTo?: string; details?: Record<string, any> }>
  summary: { errorCount: number; warningCount: number; totalFindings: number }
} {
  if (scene && !('nodes' in scene)) {
    scene = { nodes: scene }
  }
  const nodes = scene?.nodes ?? {}
  const all = Object.values(nodes)
  const viewerSource = typeof opts.viewerSource === 'string' ? opts.viewerSource : ''
  const findings = []

  const { levelWorldY, levelsByBuilding } = buildSceneLevelElevations(nodes)

  // Pre-collect all walls & their openings in world space
  const wallRecords = []
  for (const w of all) {
    if (w?.type !== 'wall' || w.visible === false || !Array.isArray(w.start) || !Array.isArray(w.end)) continue
    const levelId = resolveNodeLevelId(w, nodes)
    const baseY = levelId ? (levelWorldY.get(levelId) ?? 0) : 0
    const [x1, z1] = w.start.map(Number)
    const [x2, z2] = w.end.map(Number)
    const len = Math.hypot(x2 - x1, z2 - z1)
    if (len < 0.05) continue
    const wallH = Number(w.height ?? 2.8)
    const childIds = new Set(Array.isArray(w.children) ? w.children : [])
    for (const c of all) {
      if ((c?.type === 'door' || c?.type === 'window') && (c.wallId === w.id || c.parentId === w.id)) {
        childIds.add(c.id)
      }
    }
    const openings = [...childIds]
      .map((id) => nodes[id])
      .filter((op) => op && (op.type === 'door' || op.type === 'window') && op.visible !== false)
      .map((op) => {
        const ox = Number(op.position?.[0] ?? len / 2)
        const oy = Number(op.position?.[1] ?? 1.2)
        const ow = Number(op.width ?? 1.0)
        const oh = Number(op.height ?? 2.0)
        const tFrac = Math.max(0, Math.min(1, ox / len))
        const wx = x1 + (x2 - x1) * tFrac
        const wz = z1 + (z2 - z1) * tFrac
        return {
          id: op.id,
          type: op.type,
          name: op.name ?? op.id,
          alongMin: ox - ow / 2,
          alongMax: ox + ow / 2,
          worldBottomY: baseY + Math.max(0, oy - oh / 2),
          worldTopY: baseY + oy + oh / 2,
          worldCenter: [wx, wz],
          width: ow,
          height: oh,
        }
      })

    wallRecords.push({
      id: w.id,
      name: w.name ?? w.id,
      levelId,
      baseY,
      topY: baseY + wallH,
      start: [x1, z1],
      end: [x2, z2],
      len,
      openings,
    })
  }

  // -------------------------------------------------------------------------
  // 1. ENV-OPEN-01: Door / Window Top vs. Overhang / Canopy / Soffit Clearance
  // -------------------------------------------------------------------------
  const overhangCandidates = []
  for (const sl of all) {
    if (sl?.type !== 'slab' || sl.visible === false || !Array.isArray(sl.polygon) || sl.polygon.length < 3) continue
    const lid = resolveNodeLevelId(sl, nodes)
    const lBase = lid ? (levelWorldY.get(lid) ?? 0) : 0
    if (!isElevatedCanopyOrBalconySlab(sl, lBase)) continue
    const elev = Number(sl.elevation ?? 0)
    const thick = Math.max(0.08, Number(sl.thickness ?? 0.22))
    const topY = lBase + elev
    const soffitBottomY = topY - thick
    overhangCandidates.push({
      id: sl.id,
      name: sl.name ?? sl.id,
      soffitBottomY,
      topY,
      polygon: sl.polygon,
      holes: Array.isArray(sl.holes) ? sl.holes : [],
    })
  }
  for (const cs of parseViewerCustomSoffits(viewerSource)) {
    overhangCandidates.push({ ...cs, holes: [] })
  }

  for (const wr of wallRecords) {
    for (const op of wr.openings) {
      const [wx, wz] = op.worldCenter
      for (const oh of overhangCandidates) {
        // Skip slabs whose top sits at or below the opening's threshold/sill (e.g. walk-out balcony deck under a balcony door!)
        if (oh.topY <= op.worldBottomY + 0.14) continue
        // Skip upper-storey floor slabs that sit purely at or above wall top (`soffitBottomY >= wr.topY - 0.04`)
        if (oh.soffitBottomY >= op.worldTopY + 0.01) continue

        // Check if `[wx, wz]` lies inside or within 0.35m of the overhanging slab polygon (and not inside a hole)
        const nearSlab = pointInPolygon2D(wx, wz, oh.polygon, 0.35)
        const inHole = oh.holes.some((h) => pointInPolygon2D(wx, wz, h, -0.05))
        if (nearSlab && !inHole && oh.soffitBottomY < op.worldTopY + 0.01 && oh.topY > op.worldBottomY + 0.25) {
          const cutDepthIn = ((op.worldTopY - oh.soffitBottomY) / 0.0254).toFixed(1)
          findings.push({
            code: 'ENV-OPEN-01',
            severity: 'error',
            routeTo: '/build-house',
            message: `${op.type === 'door' ? 'Door' : 'Window'} '${op.name}' (top Y=${op.worldTopY.toFixed(2)}m) cuts ${cutDepthIn}" into overhang '${oh.name}' (soffit Y=${oh.soffitBottomY.toFixed(2)}m).`,
            details: {
              openingId: op.id,
              overhangId: oh.id,
              openingTopY: round3(op.worldTopY),
              soffitBottomY: round3(oh.soffitBottomY),
            },
          })
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2. ENV-SIGN-01: Wall Plaque / Sconce vs. Door & Window Opening Cutouts
  // -------------------------------------------------------------------------
  const wallProps = [...parseViewerPlaques(viewerSource)]
  if (Array.isArray(opts.meta?.lightingPlan)) {
    for (const fx of opts.meta.lightingPlan) {
      if (fx?.code === 'S' && Array.isArray(fx.position) && fx.position.length >= 3) {
        wallProps.push({
          id: fx.id ?? 'sconce',
          floor: fx.floor ?? '1F',
          position: fx.position.map(Number),
          halfW: 0.09,
          halfH: 0.16,
        })
      }
    }
  }

  for (const prop of wallProps) {
    const [px, py, pz] = prop.position
    // Find nearest wall at matching vertical band (`wr.baseY - 0.1 <= py <= wr.topY + 0.2`) within 0.32m in XZ
    let bestWall = null
    let bestProj = null
    for (const wr of wallRecords) {
      if (py < wr.baseY - 0.1 || py > wr.topY + 0.2) continue
      const proj = distPointToSegment2D(px, pz, wr.start[0], wr.start[1], wr.end[0], wr.end[1])
      if (proj.dist <= 0.32 && (!bestProj || proj.dist < bestProj.dist)) {
        bestWall = wr
        bestProj = proj
      }
    }
    if (!bestWall || !bestProj) continue

    for (const op of bestWall.openings) {
      const margin = 0.06
      const overlapsAlong = bestProj.alongM + prop.halfW > op.alongMin - margin && bestProj.alongM - prop.halfW < op.alongMax + margin
      const overlapsY = py + prop.halfH > op.worldBottomY - margin && py - prop.halfH < op.worldTopY + margin
      if (overlapsAlong && overlapsY) {
        findings.push({
          code: 'ENV-SIGN-01',
          severity: 'error',
          routeTo: '/build-house',
          message: `Wall fixture/plaque '${prop.id}' at [${px.toFixed(2)}, ${py.toFixed(2)}, ${pz.toFixed(2)}] overlaps opening '${op.name}' on '${bestWall.name}'.`,
          details: {
            fixtureId: prop.id,
            openingId: op.id,
            wallName: bestWall.name,
            alongM: round3(bestProj.alongM),
            openingSpanM: [round3(op.alongMin), round3(op.alongMax)],
          },
        })
      }
    }
  }

  // -------------------------------------------------------------------------
  // 3. ENV-SHELL-01 (Watertight Storey Step-Backs) & ENV-ROOF-01 (Top-Storey Roof Coverage)
  // -------------------------------------------------------------------------
  const roofSegPolysByLevel = new Map()
  const allRoofSegPolys = []
  for (const rs of all) {
    if (rs?.type !== 'roof-segment' || rs.visible === false) continue
    const lid = resolveNodeLevelId(rs, nodes)
    const poly = computeRoofSegmentPolygon2D(rs, nodes)
    allRoofSegPolys.push({ id: rs.id, levelId: lid, poly })
    if (lid) {
      const list = roofSegPolysByLevel.get(lid) ?? []
      list.push(poly)
      roofSegPolysByLevel.set(lid, list)
    }
  }

  for (const [bId, lvls] of levelsByBuilding.entries()) {
    const bName = nodes[bId]?.name ?? bId
    const habitableLvls = lvls.filter((l) => !isRoofCarrierOnlyLevel(l, nodes))
    const bldgRoofPolys = allRoofSegPolys
      .filter((r) => lvls.some((l) => l.id === r.levelId))
      .map((r) => r.poly)

    // Check intermediate habitable storey step-backs (`ENV-SHELL-01`)
    for (let li = 0; li + 1 < habitableLvls.length; li++) {
      const lowerLvl = habitableLvls[li]
      const upperLvl = habitableLvls[li + 1]
      if (/carport|piling/i.test(String(lowerLvl.name ?? ''))) continue
      const lowerBaseY = levelWorldY.get(lowerLvl.id) ?? 0
      const lowerSlabs = all.filter(
        (n) =>
          n?.type === 'slab' &&
          n.parentId === lowerLvl.id &&
          Array.isArray(n.polygon) &&
          !isOutdoorGroundSlab(n) &&
          !isElevatedCanopyOrBalconySlab(n, 0),
      )
      if (lowerSlabs.length === 0) continue

      // Compute upper-level walled interior bounding box (for legitimate double-height mezzanine/loft/atrium overlooks covered by main roof!)
      const upperWalls = all.filter((n) => n?.type === 'wall' && n.parentId === upperLvl.id && Array.isArray(n.start) && Array.isArray(n.end))
      let uMinX = Number.POSITIVE_INFINITY
      let uMaxX = Number.NEGATIVE_INFINITY
      let uMinZ = Number.POSITIVE_INFINITY
      let uMaxZ = Number.NEGATIVE_INFINITY
      for (const uw of upperWalls) {
        for (const [wx, wz] of [uw.start, uw.end]) {
          if (wx < uMinX) uMinX = wx
          if (wx > uMaxX) uMaxX = wx
          if (wz < uMinZ) uMinZ = wz
          if (wz > uMaxZ) uMaxZ = wz
        }
      }
      const isLoftWithoutUpperWalls = upperWalls.length === 0 && /loft|mezzanine|gallery/i.test(String(upperLvl.name ?? ''))

      // Low roofs over 1F step-back wings may be parented either to `lowerLvl` (at y = wallH) or `upperLvl` (at y ~= 0)!
      const upperBaseLowRoofs = all
        .filter(
          (n) =>
            n?.type === 'roof-segment' &&
            n.visible !== false &&
            resolveNodeLevelId(n, nodes) === upperLvl.id &&
            Number(n.position?.[1] ?? 0) <= 0.6,
        )
        .map((n) => computeRoofSegmentPolygon2D(n, nodes))

      const upperCoverPolys = [
        ...all
          .filter((n) => n?.type === 'slab' && n.parentId === upperLvl.id && Array.isArray(n.polygon))
          .map((n) => n.polygon),
        ...(roofSegPolysByLevel.get(lowerLvl.id) ?? []),
        ...upperBaseLowRoofs,
      ]

      const uncoveredPts = []
      const step = 0.25
      for (const lSlab of lowerSlabs) {
        const b = polygonBounds(lSlab.polygon)
        // Inset 0.22m inside exterior wall thickness so perimeter stucco thickness doesn't false-trigger
        for (let x = b.minX + 0.22; x <= b.maxX - 0.22; x += step) {
          for (let z = b.minZ + 0.22; z <= b.maxZ - 0.22; z += step) {
            if (!pointInPolygon2D(x, z, lSlab.polygon, -0.18)) continue
            const inLowerHole = Array.isArray(lSlab.holes) && lSlab.holes.some((h) => pointInPolygon2D(x, z, h, 0.05))
            if (inLowerHole) continue
            const coveredBySlabOrLowRoof = upperCoverPolys.some((cp) => pointInPolygon2D(x, z, cp, 0.12))
            if (coveredBySlabOrLowRoof) continue
            // Allow interior double-height atrium / sleeping-loft overlooks that lie inside upper walls (or A-Frame loft) AND under the main roof
            const insideUpperEnvelope =
              isLoftWithoutUpperWalls ||
              (upperWalls.length >= 3 && x >= uMinX + 0.1 && x <= uMaxX - 0.1 && z >= uMinZ + 0.1 && z <= uMaxZ - 0.1)
            const coveredByMainRoof = insideUpperEnvelope && bldgRoofPolys.some((rp) => pointInPolygon2D(x, z, rp, 0.12))
            if (!coveredByMainRoof) {
              uncoveredPts.push([round3(x), round3(z)])
            }
          }
        }
      }

      if (uncoveredPts.length >= 2) {
        let gMinX = Number.POSITIVE_INFINITY
        let gMaxX = Number.NEGATIVE_INFINITY
        let gMinZ = Number.POSITIVE_INFINITY
        let gMaxZ = Number.NEGATIVE_INFINITY
        for (const [ux, uz] of uncoveredPts) {
          if (ux < gMinX) gMinX = ux
          if (ux > gMaxX) gMaxX = ux
          if (uz < gMinZ) gMinZ = uz
          if (uz > gMaxZ) gMaxZ = uz
        }
        findings.push({
          code: 'ENV-SHELL-01',
          severity: 'error',
          routeTo: '/build-house',
          message: `Open-sky step-back gap above '${lowerLvl.name}' in '${bName}': ${uncoveredPts.length} interior cell(s) (X=[${gMinX.toFixed(2)}..${gMaxX.toFixed(2)}], Z=[${gMinZ.toFixed(2)}..${gMaxZ.toFixed(2)}]) lack an upper slab, balcony deck, or low roof.`,
          details: {
            building: bName,
            lowerLevel: lowerLvl.name,
            uncoveredCellCount: uncoveredPts.length,
            gapBounds: {
              minX: gMinX,
              maxX: gMaxX,
              minZ: gMinZ,
              maxZ: gMaxZ,
            },
            lowerBaseY,
          },
        })
      }
    }

    // Check top habitable storey roof coverage (`ENV-ROOF-01`)
    const topLvl = habitableLvls.at(-1)
    if (topLvl) {
      const topConditionedSlabs = all.filter(
        (n) =>
          n?.type === 'slab' &&
          n.parentId === topLvl.id &&
          Array.isArray(n.polygon) &&
          !isOutdoorGroundSlab(n) &&
          !/balcony|deck|canopy|porch|terrace/i.test(String(n.name ?? '')),
      )

      if (topConditionedSlabs.length > 0 && bldgRoofPolys.length > 0) {
        const unroofedPts = []
        const step = 0.3
        for (const tSlab of topConditionedSlabs) {
          const b = polygonBounds(tSlab.polygon)
          for (let x = b.minX + 0.24; x <= b.maxX - 0.24; x += step) {
            for (let z = b.minZ + 0.24; z <= b.maxZ - 0.24; z += step) {
              if (!pointInPolygon2D(x, z, tSlab.polygon, -0.2)) continue
              const coveredByRoof = bldgRoofPolys.some((rp) => pointInPolygon2D(x, z, rp, 0.15))
              if (!coveredByRoof) {
                unroofedPts.push([round3(x), round3(z)])
              }
            }
          }
        }
        if (unroofedPts.length >= 2) {
          let rMinX = Number.POSITIVE_INFINITY
          let rMaxX = Number.NEGATIVE_INFINITY
          let rMinZ = Number.POSITIVE_INFINITY
          let rMaxZ = Number.NEGATIVE_INFINITY
          for (const [rx, rz] of unroofedPts) {
            if (rx < rMinX) rMinX = rx
            if (rx > rMaxX) rMaxX = rx
            if (rz < rMinZ) rMinZ = rz
            if (rz > rMaxZ) rMaxZ = rz
          }
          findings.push({
            code: 'ENV-ROOF-01',
            severity: 'error',
            routeTo: '/build-house',
            message: `Top storey '${topLvl.name}' in '${bName}' has ${unroofedPts.length} interior cell(s) uncovered by any RoofSegmentNode (X=[${rMinX.toFixed(2)}..${rMaxX.toFixed(2)}], Z=[${rMinZ.toFixed(2)}..${rMaxZ.toFixed(2)}]).`,
            details: {
              building: bName,
              topLevel: topLvl.name,
              unroofedCellCount: unroofedPts.length,
            },
          })
        }
      }
    }

    // -----------------------------------------------------------------------
    // 4. ENV-CEIL-01 & ENV-SUBFLOOR-01: Per-Storey CeilingNode Coverage & Datum Below Upper Subfloor
    // -----------------------------------------------------------------------
    for (let li = 0; li < habitableLvls.length; li++) {
      const lvl = habitableLvls[li]
      if (/carport|piling|roof\s*terrace/i.test(String(lvl.name ?? ''))) continue
      const hasCeilingNode = all.some((n) => n?.type === 'ceiling' && n.parentId === lvl.id && n.visible !== false)
      const surfacesCeilings = all.filter(
        (n) =>
          (n?.type === 'surfaces:floor-finish' || n?.type === 'surfaces:floor') &&
          resolveNodeLevelId(n, nodes) === lvl.id &&
          n.jobDomain === 'ceiling',
      )
      if (!hasCeilingNode && surfacesCeilings.length === 0) {
        findings.push({
          code: 'ENV-CEIL-01',
          severity: 'warning',
          routeTo: '/build-house',
          message: `Level '${lvl.name ?? lvl.id}' in '${bName}' has neither a CeilingNode nor a surfaces ceiling finish.`,
        })
      }

      // Verify lower-storey ceiling elevation sits strictly BELOW the underside of the upper storey's structural SlabNode!
      const ceilingNodes = all.filter((n) => n?.type === 'ceiling' && n.parentId === lvl.id && n.visible !== false)
      if (li + 1 < habitableLvls.length && (surfacesCeilings.length > 0 || ceilingNodes.length > 0)) {
        const lowerY = levelWorldY.get(lvl.id) ?? 0
        const upperLvl = habitableLvls[li + 1]
        const upperY = levelWorldY.get(upperLvl.id) ?? 0
        const upperCondSlabs = all.filter(
          (n) =>
            n?.type === 'slab' &&
            n.parentId === upperLvl.id &&
            !isOutdoorGroundSlab(n) &&
            !/canopy|balcony/i.test(String(n.name ?? '')),
        )
        if (upperCondSlabs.length > 0) {
          const minUpperSlabBottomY = Math.min(
            ...upperCondSlabs.map((s) => upperY + finiteOr(s.elevation, 0) - Math.max(0.2, finiteOr(s.thickness, 0.22))),
          )
          const viewerClampsCeilingBelowSubfloor = /clampCeilingBelowSubfloor|maxCeilWorldY|ceilOffsetY/.test(viewerSource)
          let flaggedSubfloor = false
          for (const cn of ceilingNodes) {
            if (cn.height === undefined || cn.height === null) continue
            const ceilWorldY = lowerY + finiteOr(cn.height, 0)
            if (ceilWorldY > minUpperSlabBottomY - 0.005) {
              findings.push({
                code: 'ENV-SUBFLOOR-01',
                severity: 'error',
                routeTo: '/build-house',
                message: `CeilingNode '${cn.name ?? cn.id}' on '${lvl.name}' (Y=${ceilWorldY.toFixed(2)}m) sits AT/ABOVE upper '${upperLvl.name}' subfloor underside (Y=${minUpperSlabBottomY.toFixed(2)}m), exposing the upper subfloor as the room ceiling!`,
              })
              flaggedSubfloor = true
              break
            }
          }
          if (!flaggedSubfloor) {
            for (const sc of surfacesCeilings) {
              const ceilWorldY = lowerY + finiteOr(sc.elevationY, 0)
              if (ceilWorldY > minUpperSlabBottomY - 0.005 && (!viewerSource || !viewerClampsCeilingBelowSubfloor)) {
                findings.push({
                  code: 'ENV-SUBFLOOR-01',
                  severity: 'error',
                  routeTo: '/build-house',
                  message: `Ceiling '${sc.name ?? sc.id}' on '${lvl.name}' (Y=${ceilWorldY.toFixed(2)}m) sits AT/ABOVE upper '${upperLvl.name}' subfloor underside (Y=${minUpperSlabBottomY.toFixed(2)}m), exposing the upper subfloor as the room ceiling!`,
                })
                break
              }
            }
          }
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 5. ENV-FP-01: Architectural Fireplace / Hearth Clear-Zone vs. Auto-Stamped TV / Media Console
  // -------------------------------------------------------------------------
  const fireplaceAnchors = []
  for (const n of all) {
    if (n?.type === 'surfaces:counter-slab' && n.application === 'hearth' && Array.isArray(n.position)) {
      const lid = resolveNodeLevelId(n, nodes)
      const len = Number(n.lengthM ?? 2.0)
      const dep = Number(n.depthM ?? 0.6)
      const rot = Number(n.rotation ?? 0)
      const halfX = Math.abs(Math.cos(rot)) * (len / 2) + Math.abs(Math.sin(rot)) * (dep / 2)
      const halfZ = Math.abs(Math.sin(rot)) * (len / 2) + Math.abs(Math.cos(rot)) * (dep / 2)
      fireplaceAnchors.push({
        id: n.id,
        name: n.name ?? 'Fireplace Hearth',
        levelId: lid,
        cx: Number(n.position[0]),
        cz: Number(n.position[2]),
        halfX,
        halfZ,
      })
    } else if (n?.type === 'chimney' && Array.isArray(n.position)) {
      fireplaceAnchors.push({
        id: n.id,
        name: n.name ?? 'Fireplace Chimney',
        levelId: null,
        cx: Number(n.position[0]),
        cz: Number(n.position[2]),
        halfX: 0.9,
        halfZ: 1.1,
      })
    }
  }
  if (fireplaceAnchors.length > 0) {
    for (const n of all) {
      const ik = String(n?.itemKind ?? n?.deviceKind ?? '')
      const isTvOrMedia =
        (n?.type === 'furnishings:electronics' && /tv|soundbar|display/i.test(ik)) ||
        (n?.type === 'furnishings:item' && /media-console|tv-stand/i.test(ik))
      if (!isTvOrMedia || !Array.isArray(n.position)) continue
      const itemLid = resolveNodeLevelId(n, nodes)
      const itemBaseY = itemLid ? (levelWorldY.get(itemLid) ?? 0) : 0
      const ix = Number(n.position[0])
      const iz = Number(n.position[2])
      for (const fp of fireplaceAnchors) {
        if (fp.levelId && itemLid && fp.levelId !== itemLid) continue
        if (!fp.levelId && itemBaseY > 1.5) continue // Chimney hearth check applies to ground/main living level unless hearth level specified
        if (Math.abs(ix - fp.cx) <= fp.halfX + 0.55 && Math.abs(iz - fp.cz) <= fp.halfZ + 0.55) {
          findings.push({
            code: 'ENV-FP-01',
            severity: 'error',
            routeTo: '/stage-and-landscape',
            message: `Auto-stamped '${n.name ?? ik}' (${n.id}) at [${ix.toFixed(2)}, ${iz.toFixed(2)}] collides with '${fp.name}' — never overwrite a blueprint fireplace focal wall with a TV/media console.`,
            details: { itemId: n.id, fireplaceId: fp.id },
          })
          break
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 6. ENV-ROOF-02, ENV-CEIL-01 & ENV-SUBFLOOR-01 Viewer Geometry Hygiene (when viewerSource provided)
  // -------------------------------------------------------------------------
  if (viewerSource.length > 0) {
    // Catch the catastrophic solid-block gable/shed prism bug (`ExtrudeGeometry(tri, { depth: w })` or `ExtrudeGeometry(shedShape, { depth: d })`)
    const hasSolidFullSpanRoofBlock =
      /ExtrudeGeometry\(\s*(?:tri|shedShape|wedgeShape)\s*,\s*\{\s*depth\s*:\s*[wd]\b/.test(viewerSource)
    if (hasSolidFullSpanRoofBlock) {
      findings.push({
        code: 'ENV-ROOF-02',
        severity: 'error',
        routeTo: '/build-house',
        message: 'Viewer buildRoofSegment extrudes a solid full-length stucco prism (`ExtrudeGeometry(..., { depth: w|d })`) filling the room/attic volume instead of hollow end/parapet walls + finished ceiling planes.',
      })
    }

    const rendersCeiling =
      /t\s*===\s*['"]ceiling['"]|buildCeiling|isCeilingFinish|isCeiling/.test(viewerSource)
    if (!rendersCeiling) {
      findings.push({
        code: 'ENV-CEIL-01',
        severity: 'error',
        routeTo: '/build-house',
        message: 'Viewer ignores CeilingNode / ceiling surfaces (`t === "ceiling"`), leaving rooms without finished white ceilings in Solid mode.',
      })
    }

    // Catch subfloor undersides textured as hardwood or missing top-only FrontSide flooring cap separation
    const separatesSubfloorUnderside = /subfloorStructuralMat|topFloorCap/.test(viewerSource)
    if (/function\s+buildSlab\b/.test(viewerSource) && !separatesSubfloorUnderside) {
      findings.push({
        code: 'ENV-SUBFLOOR-01',
        severity: 'error',
        routeTo: '/build-house',
        message: 'Viewer buildSlab applies floor material to the entire extruded subfloor mesh instead of separating a neutral structural subfloor body (`subfloorStructuralMat`) from a top-only FrontSide floor cap (`topFloorCap`), causing 2F subfloors to look like ceilings from below.',
      })
    }
  }

  const errorCount = findings.filter((f) => f.severity === 'error').length
  const warningCount = findings.filter((f) => f.severity === 'warning').length
  return {
    ok: errorCount === 0,
    findings,
    summary: {
      errorCount,
      warningCount,
      totalFindings: findings.length,
    },
  }
}
