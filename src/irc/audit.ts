/**
 * Deterministic 12-rule IRC 2024 (`R311.7`, `R312.1`, `R302.7`, `R302.11(3)`, `R502.10`)
 * & IBC 2024 (`1011`, `1015`) stair code & spatial scene auditor (`STR-IRC-00` .. `STR-IRC-11`).
 *
 * Framework-free (`INV-STR-01`): zero React, Three.js, `@pascal-app/*`, `node:*`, or `bun:*` imports.
 */

import {
  INCH_M,
  STRINGER_STOCK_CATALOG,
  type SceneNodeLike,
  type StairCodeEdition,
  type StairStringerStock,
  type Vec2,
  finiteOr,
  getStairCodeLimits,
  resolveNodeLevelId,
  round4,
} from './tables'
import {
  buildSceneLevelElevations,
  collectOrderedStairSegments,
  computeWorldSegmentFootprints,
  isRoofCarrierOnlyLevel,
  pointInPolygon2D,
  rotateStairXZ,
  sizeStairStringersAndTrimmers,
} from './solver'

export type StairAuditSeverity = 'error' | 'warning'

export type StairAuditFinding = {
  code:
    | 'STR-IRC-00'
    | 'STR-IRC-01'
    | 'STR-IRC-02'
    | 'STR-IRC-03'
    | 'STR-IRC-04'
    | 'STR-IRC-05'
    | 'STR-IRC-06'
    | 'STR-IRC-07'
    | 'STR-IRC-08'
    | 'STR-IRC-09'
    | 'STR-IRC-10'
    | 'STR-IRC-11'
  severity: StairAuditSeverity
  stairId?: string
  nodeId?: string
  routeTo: string
  message: string
  details?: Record<string, unknown>
}

export type StairAuditSummary = {
  id: string
  name: string
  codeEdition: StairCodeEdition
  segmentCount: number
  flightCount: number
  landingCount: number
  totalSteps: number
  totalRiseM: number
  riserIn: number
  treadIn: number
  widthIn: number
}

export type StairAuditReport = {
  stairCount: number
  codeEdition: StairCodeEdition
  multiStoreyBuildingsWithoutStair: string[]
  findings: StairAuditFinding[]
  errorCount: number
  warningCount: number
  summaries: StairAuditSummary[]
}

function segmentProperIntersectionFraction(
  a0: ReadonlyArray<number>,
  a1: ReadonlyArray<number>,
  b0: ReadonlyArray<number>,
  b1: ReadonlyArray<number>,
): number | null {
  const cross = (o: ReadonlyArray<number>, p: ReadonlyArray<number>, q: ReadonlyArray<number>) =>
    (finiteOr(p[0], 0) - finiteOr(o[0], 0)) * (finiteOr(q[1], 0) - finiteOr(o[1], 0)) -
    (finiteOr(p[1], 0) - finiteOr(o[1], 0)) * (finiteOr(q[0], 0) - finiteOr(o[0], 0))
  const d1 = cross(a0, a1, b0)
  const d2 = cross(a0, a1, b1)
  const d3 = cross(b0, b1, a0)
  const d4 = cross(b0, b1, a1)
  const intersects =
    ((d1 > 1e-4 && d2 < -1e-4) || (d1 < -1e-4 && d2 > 1e-4)) &&
    ((d3 > 1e-4 && d4 < -1e-4) || (d3 < -1e-4 && d4 > 1e-4))
  if (!intersects) return null
  return d3 / (d3 - d4)
}

function unwrapSceneNodes(
  sceneOrNodes: { nodes?: Readonly<Record<string, any>> } | Readonly<Record<string, any>>,
): Readonly<Record<string, any>> {
  if (!sceneOrNodes || typeof sceneOrNodes !== 'object') return {}
  if (
    'nodes' in sceneOrNodes &&
    sceneOrNodes.nodes &&
    typeof sceneOrNodes.nodes === 'object' &&
    !('type' in sceneOrNodes && typeof (sceneOrNodes as Record<string, unknown>).type === 'string')
  ) {
    return sceneOrNodes.nodes as Readonly<Record<string, any>>
  }
  return sceneOrNodes as Readonly<Record<string, any>>
}

function findMultiStoreyBuildingsWithoutStair(nodes: Readonly<Record<string, any>>): string[] {
  const { levelsByBuilding } = buildSceneLevelElevations(nodes)
  const missing: string[] = []
  const all = Object.values(nodes)
  for (const [bId, lvls] of levelsByBuilding.entries()) {
    if (bId === '__orphan_building__') continue
    const habitableLvls = lvls.filter((l) => !isRoofCarrierOnlyLevel(l, nodes))
    if (habitableLvls.length < 2) continue
    const lvlIds = new Set<string>(lvls.map((l) => String(l.id)))
    const hasStair = all.some((n) => {
      if (!n || n.type !== 'stair' || n.visible === false) return false
      const resolved = resolveNodeLevelId(
        n as SceneNodeLike,
        nodes as Readonly<Record<string, SceneNodeLike>>,
      )
      return resolved !== null && lvlIds.has(resolved)
    })
    if (!hasStair) {
      missing.push(String(nodes[bId]?.name ?? bId))
    }
  }
  return missing
}

/**
 * Deterministic 12-rule scene stair auditor (`STR-IRC-00` .. `STR-IRC-11`):
 * - `STR-IRC-00`: Multi-storey habitable building missing a `stair` node
 * - `STR-IRC-01`: Riser height bounds (`4.0"`–`7.75"` IRC / `7.0"` IBC) & flight variance `<= 3/8"`
 * - `STR-IRC-02`: Tread depth (`>= 10.0"` IRC / `11.0"` IBC) & winder walk-line going
 * - `STR-IRC-03`: Clear stair width (`>= 36.0"` IRC / `44.0"` IBC)
 * - `STR-IRC-04`: Top arrival elevation aligns with upper storey datum (`<= 3.5 cm`)
 * - `STR-IRC-05`: Upper slab headroom (`>= 6'-8"`) cutout & walkable arrival slab beyond top nosing
 * - `STR-IRC-06`: Intermediate landing length (`>= 36"` / `44"`) & wall collision check
 * - `STR-IRC-07`: Viewer multi-segment & cutaway upper-rail clipping check (when `viewerSource` passed)
 * - `STR-IRC-08`: Max vertical rise of a single flight between landings (`151"` IRC / `144"` IBC)
 * - `STR-IRC-09`: Guard height (`>= 36"` IRC / `42"` IBC) & `< 4.0"` sphere opening on open sides / `stairs:guardrail`
 * - `STR-IRC-10`: Graspable handrail height (`34"`–`38"`) & presence when risers `>= 4` (IRC) / `>= 2` (IBC)
 * - `STR-IRC-11`: Notched stringer effective throat (`>= 5.0"`), span limit, & `R302.7` / `R302.11(3)` fire protection on `stairs:assembly`
 */
export function auditSceneStairs(
  sceneOrNodes: { nodes?: Readonly<Record<string, any>> } | Readonly<Record<string, any>>,
  opts: { viewerSource?: string; codeEdition?: StairCodeEdition } = {},
): StairAuditReport {
  const nodes = unwrapSceneNodes(sceneOrNodes)
  const defaultEdition: StairCodeEdition =
    opts.codeEdition === 'IBC-2024' ? 'IBC-2024' : 'IRC-2024'
  const all = Object.values(nodes)
  const stairs = all.filter((n) => n && n.type === 'stair' && n.visible !== false)
  const missingStairBldgs = findMultiStoreyBuildingsWithoutStair(nodes)

  const findings: StairAuditFinding[] = missingStairBldgs.map((bName) => ({
    code: 'STR-IRC-00',
    severity: 'error',
    routeTo: '/build-stairs',
    message: `Multi-storey building '${bName}' has >=2 habitable levels but zero 'stair' nodes.`,
  }))

  const { levelWorldY, levelsByBuilding } = buildSceneLevelElevations(nodes)
  const summaries: StairAuditSummary[] = []
  let hasMultiSegmentStair = false

  for (const stair of stairs) {
    const stairId = String(stair.id)
    const stairName = String(stair.name ?? stairId)
    const assembly = all.find(
      (n) =>
        n &&
        n.type === 'stairs:assembly' &&
        (n.targetStairId === stairId || n.stairId === stairId) &&
        n.visible !== false,
    )
    const stairEdition: StairCodeEdition =
      opts.codeEdition ??
      (assembly?.codeEdition === 'IBC-2024' || stair.codeEdition === 'IBC-2024'
        ? 'IBC-2024'
        : defaultEdition)
    const limits = getStairCodeLimits(stairEdition)

    const levelId = resolveNodeLevelId(
      stair as SceneNodeLike,
      nodes as Readonly<Record<string, SceneNodeLike>>,
    )
    const levelNode =
      levelId && Object.prototype.hasOwnProperty.call(nodes, levelId) ? nodes[levelId] : null
    const buildingId = typeof levelNode?.parentId === 'string' ? levelNode.parentId : null
    const rawBldgLevels = buildingId
      ? (levelsByBuilding.get(buildingId) ?? [])
      : ([...levelsByBuilding.values()].find((lvls) => lvls.some((l) => l.id === levelId)) ?? [])
    const bldgLevels = rawBldgLevels.filter((l) => !isRoofCarrierOnlyLevel(l, nodes))
    const srcIdx = levelId ? bldgLevels.findIndex((l) => l.id === levelId) : -1
    const upperLevel =
      srcIdx >= 0 && srcIdx + 1 < bldgLevels.length ? bldgLevels[srcIdx + 1] : null

    const baseY = levelId ? (levelWorldY.get(levelId) ?? 0) : 0
    const upperY = upperLevel
      ? (levelWorldY.get(String(upperLevel.id)) ?? baseY + finiteOr(levelNode?.height, 3.0))
      : null

    const segNodes = collectOrderedStairSegments(stair, nodes)
    if (segNodes.length > 1) hasMultiSegmentStair = true

    const effectiveSegments =
      segNodes.length > 0
        ? segNodes
        : [
            {
              id: `${stairId}_implicit`,
              segmentType: 'stair',
              attachmentSide: 'front',
              width: finiteOr(stair.width, 1.0),
              length: finiteOr(stair.length, 3.2),
              height: finiteOr(stair.totalRise ?? levelNode?.height, 3.0),
              stepCount: Math.max(1, Math.round(finiteOr(stair.stepCount, 16))),
            },
          ]

    const worldSegs = computeWorldSegmentFootprints(stair, effectiveSegments, baseY)
    const flightSegs = worldSegs.filter((s) => s.segmentType !== 'landing')
    const landingSegs = worldSegs.filter((s) => s.segmentType === 'landing')

    const totalRise = flightSegs.reduce((acc, s) => acc + s.height, 0)
    const totalSteps = flightSegs.reduce((acc, s) => acc + s.stepCount, 0)
    const riserHeights = flightSegs.map((s) => s.stepRiseM)
    const maxRiser = riserHeights.length > 0 ? Math.max(...riserHeights) : 0
    const minRiser = riserHeights.length > 0 ? Math.min(...riserHeights) : 0
    const minTread = flightSegs.length > 0 ? Math.min(...flightSegs.map((s) => s.stepRunM)) : 0
    const minWidth = worldSegs.length > 0 ? Math.min(...worldSegs.map((s) => s.width)) : 0

    // STR-IRC-01: Riser height bounds & variance <= 3/8"
    if (maxRiser > limits.maxRiserM + 5e-4 || minRiser < limits.minRiserM - 5e-4) {
      const offendingRiser = maxRiser > limits.maxRiserM + 5e-4 ? maxRiser : minRiser
      findings.push({
        code: 'STR-IRC-01',
        severity: 'error',
        stairId,
        routeTo: '/build-stairs',
        message: `Stair '${stairName}' riser ${(offendingRiser / INCH_M).toFixed(2)}" violates ${stairEdition} riser bounds (${(limits.minRiserM / INCH_M).toFixed(2)}"–${(limits.maxRiserM / INCH_M).toFixed(2)}").`,
        details: {
          maxRiserIn: round4(maxRiser / INCH_M),
          minRiserIn: round4(minRiser / INCH_M),
          totalSteps,
        },
      })
    } else if (maxRiser - minRiser > limits.maxRiserVarianceM + 5e-4) {
      findings.push({
        code: 'STR-IRC-01',
        severity: 'error',
        stairId,
        routeTo: '/build-stairs',
        message: `Stair '${stairName}' flight-to-flight riser variance ${((maxRiser - minRiser) / INCH_M).toFixed(2)}" exceeds 3/8" maximum variance.`,
      })
    }

    // STR-IRC-02: Tread depth >= minTreadM (and winder walk-line going)
    const straightFlightSegs = flightSegs.filter((s) => s.segmentType !== 'winder')
    const minStraightTread =
      straightFlightSegs.length > 0
        ? Math.min(...straightFlightSegs.map((s) => s.stepRunM))
        : minTread
    if (straightFlightSegs.length > 0 && minStraightTread < limits.minTreadM - 1e-3) {
      findings.push({
        code: 'STR-IRC-02',
        severity: 'error',
        stairId,
        routeTo: '/build-stairs',
        message: `Stair '${stairName}' tread depth ${(minStraightTread / INCH_M).toFixed(2)}" violates ${stairEdition} minimum ${(limits.minTreadM / INCH_M).toFixed(2)}" going.`,
        details: { minTreadIn: round4(minStraightTread / INCH_M) },
      })
    }
    for (const wSeg of flightSegs.filter((s) => s.segmentType === 'winder')) {
      const rawSeg = Object.prototype.hasOwnProperty.call(nodes, wSeg.id)
        ? nodes[wSeg.id]
        : undefined
      const boxScale = Math.min(1, wSeg.length / Math.max(0.1, wSeg.width))
      const innerR = finiteOr(rawSeg?.innerRadiusM, 12.0 * INCH_M) * boxScale
      const outerR = innerR + wSeg.width * boxScale
      const walkRadiusM = Math.min(outerR, innerR + 12.0 * INCH_M)
      const arcAtWalkLineM = (Math.PI / 2) * walkRadiusM
      const winderWalkTreadM =
        wSeg.stepCount > 0 ? arcAtWalkLineM / wSeg.stepCount : wSeg.length
      if (winderWalkTreadM < limits.minWinderWalkLineTreadM - 1e-3) {
        findings.push({
          code: 'STR-IRC-02',
          severity: 'error',
          stairId,
          routeTo: '/build-stairs',
          message: `Stair '${stairName}' winder walk-line going ${(winderWalkTreadM / INCH_M).toFixed(2)}" violates ${stairEdition} minimum ${(limits.minWinderWalkLineTreadM / INCH_M).toFixed(1)}".`,
        })
      }
    }

    // STR-IRC-03: Clear stair width
    if (minWidth < limits.minWidthM - 1e-3) {
      findings.push({
        code: 'STR-IRC-03',
        severity: 'error',
        stairId,
        routeTo: '/build-stairs',
        message: `Stair '${stairName}' width ${(minWidth / INCH_M).toFixed(1)}" violates ${stairEdition} minimum ${(limits.minWidthM / INCH_M).toFixed(1)}" clear width.`,
      })
    }

    // STR-IRC-04: Top arrival elevation aligns with upper storey datum
    const topWorldY = worldSegs.at(-1)?.yEnd ?? baseY + totalRise
    if (upperY !== null && Math.abs(topWorldY - upperY) > limits.maxArrivalElevationDeltaM) {
      findings.push({
        code: 'STR-IRC-04',
        severity: 'error',
        stairId,
        routeTo: '/build-stairs',
        message: `Stair '${stairName}' top elevation (${topWorldY.toFixed(3)}m) misses upper level '${String(upperLevel?.name ?? upperLevel?.id)}' (${upperY.toFixed(3)}m) by ${Math.abs(topWorldY - upperY).toFixed(3)}m.`,
      })
    }

    // STR-IRC-05: Upper slab headroom cutout (6'-8" = 2.032m) & walkable top arrival slab
    if (upperLevel && upperY !== null) {
      const upperSlabs = all.filter(
        (n) =>
          n?.type === 'slab' &&
          n.visible !== false &&
          n.parentId === upperLevel.id &&
          Array.isArray(n.polygon),
      )
      if (upperSlabs.length > 0) {
        let blockedTreads = 0
        for (const fSeg of flightSegs) {
          const [dirX, dirZ] = rotateStairXZ(0, 1, fSeg.worldRotation)
          for (let s = 0; s < fSeg.stepCount; s++) {
            const treadY = fSeg.yStart + (s + 1) * fSeg.stepRiseM
            const distFromTop = fSeg.length - (s + 0.5) * fSeg.stepRunM
            const isFinalFlight = fSeg === flightSegs.at(-1)
            if (isFinalFlight && distFromTop < 0.14) continue

            const cx = fSeg.startWorld[0] + dirX * ((s + 0.5) * fSeg.stepRunM)
            const cz = fSeg.startWorld[2] + dirZ * ((s + 0.5) * fSeg.stepRunM)

            for (const sl of upperSlabs) {
              const slThick = Math.max(0.16, finiteOr(sl.thickness, 0.28))
              const soffitY = upperY + finiteOr(sl.elevation, 0) - slThick
              if (soffitY - treadY < limits.minHeadroomM - 0.02) {
                const inOuter = pointInPolygon2D(cx, cz, sl.polygon as Vec2[], -0.03)
                const inHole =
                  Array.isArray(sl.holes) &&
                  sl.holes.some((h: Vec2[]) => pointInPolygon2D(cx, cz, h, 0.04))
                if (inOuter && !inHole) {
                  blockedTreads += 1
                }
              }
            }
          }
        }
        if (blockedTreads > 0) {
          findings.push({
            code: 'STR-IRC-05',
            severity: 'warning',
            stairId,
            routeTo: '/build-stairs',
            message: `Stair '${stairName}' has ${blockedTreads} step(s) with < 6'-8" headroom beneath an uncut upper SlabNode on '${String(upperLevel.name ?? upperLevel.id)}' (missing slab.holes cutout).`,
            details: { blockedTreads, upperLevelId: upperLevel.id },
          })
        }

        const exitSeg = worldSegs.at(-1) ?? flightSegs.at(-1)
        if (exitSeg) {
          const [dirX, dirZ] = rotateStairXZ(0, 1, exitSeg.worldRotation)
          const arriveX = exitSeg.endWorld[0] + dirX * 0.35
          const arriveZ = exitSeg.endWorld[2] + dirZ * 0.35
          const onSolidUpperSlab = upperSlabs.some((sl) => {
            const inOuter = pointInPolygon2D(arriveX, arriveZ, sl.polygon as Vec2[], 0.05)
            const inHole =
              Array.isArray(sl.holes) &&
              sl.holes.some((h: Vec2[]) => pointInPolygon2D(arriveX, arriveZ, h, -0.04))
            return inOuter && !inHole
          })
          if (!onSolidUpperSlab) {
            findings.push({
              code: 'STR-IRC-05',
              severity: 'error',
              stairId,
              routeTo: '/build-stairs',
              message: `Stair '${stairName}' top exit ([${arriveX.toFixed(2)}, ${arriveZ.toFixed(2)}]) steps into open void instead of solid walkable slab on '${String(upperLevel.name ?? upperLevel.id)}'.`,
            })
          }
        }
      }
    }

    // STR-IRC-06: Intermediate landing dimension >= 36"/44" & flight centerline wall-slice check
    for (const lSeg of landingSegs) {
      const rawLSeg = Object.prototype.hasOwnProperty.call(nodes, lSeg.id)
        ? nodes[lSeg.id]
        : undefined
      const segName = String(lSeg.name ?? rawLSeg?.name ?? '')
      if (/bridge|gap/i.test(segName)) continue
      const minDim = Math.min(lSeg.width, lSeg.length)
      if (minDim < limits.minLandingM - 0.02) {
        findings.push({
          code: 'STR-IRC-06',
          severity: 'error',
          stairId,
          routeTo: '/build-stairs',
          message: `Stair '${stairName}' landing dimension ${(minDim / INCH_M).toFixed(1)}" violates ${stairEdition} minimum ${(limits.minLandingM / INCH_M).toFixed(1)}".`,
        })
      }
    }

    const levelWalls = all.filter(
      (n) =>
        n?.type === 'wall' &&
        n.visible !== false &&
        n.parentId === levelId &&
        Array.isArray(n.start) &&
        Array.isArray(n.end),
    )
    for (const fSeg of flightSegs) {
      const [dirX, dirZ] = rotateStairXZ(0, 1, fSeg.worldRotation)
      if (fSeg.length > 0.4) {
        const p0 = [fSeg.startWorld[0] + dirX * 0.12, fSeg.startWorld[2] + dirZ * 0.12]
        const p1 = [fSeg.endWorld[0] - dirX * 0.12, fSeg.endWorld[2] - dirZ * 0.12]
        for (const w of levelWalls) {
          const hitFrac = segmentProperIntersectionFraction(p0, p1, w.start, w.end)
          if (hitFrac === null) continue
          const alongFlightM = 0.12 + hitFrac * (fSeg.length - 0.24)
          const flightSoffitAtHitY =
            fSeg.yStart + (alongFlightM / fSeg.length) * fSeg.height - 0.16
          const wallTopY = baseY + finiteOr(w.height, 2.743)
          // Exempt low under-stair closet / knee walls that stay strictly beneath this flight's sloped carriage
          if (wallTopY <= Math.max(fSeg.yStart, flightSoffitAtHitY) + 0.02) continue
          findings.push({
            code: 'STR-IRC-06',
            severity: 'error',
            stairId,
            routeTo: '/build-stairs',
            message: `Stair '${stairName}' flight slices directly through wall '${String(w.name ?? w.id)}'.`,
          })
        }
      }
    }

    // STR-IRC-08: Uninterrupted vertical rise between landings <= 151" (IRC R311.7.3) / 144" (IBC 1011.8)
    let uninterruptedRiseM = 0
    for (let sIdx = 0; sIdx <= worldSegs.length; sIdx++) {
      const seg = worldSegs[sIdx]
      const isBreak = !seg || seg.segmentType === 'landing'
      if (!isBreak) {
        uninterruptedRiseM += seg.height
      } else {
        if (uninterruptedRiseM > limits.maxFlightRiseM + 1e-3) {
          findings.push({
            code: 'STR-IRC-08',
            severity: 'error',
            stairId,
            routeTo: '/build-stairs',
            message: `Stair '${stairName}' uninterrupted flight rise ${(uninterruptedRiseM / INCH_M).toFixed(1)}" exceeds ${stairEdition} maximum ${(limits.maxFlightRiseM / INCH_M).toFixed(0)}" between landings.`,
          })
        }
        uninterruptedRiseM = 0
      }
    }

    // STR-IRC-09: Guard height & 4" sphere opening on open stair drops > 30" (0.762m) and assembly metadata
    const effectiveGuardSide =
      typeof assembly?.openGuardSide === 'string'
        ? assembly.openGuardSide
        : typeof stair.railingMode === 'string'
          ? stair.railingMode
          : 'both'
    const effectiveWallSide =
      assembly?.hasWallHandrail === false
        ? 'none'
        : typeof assembly?.wallHandrailSide === 'string'
          ? assembly.wallHandrailSide
          : effectiveGuardSide === 'both' || effectiveGuardSide === 'none'
            ? 'none'
            : 'left'

    if (totalRise > 30 * INCH_M && effectiveGuardSide === 'none' && effectiveWallSide === 'none') {
      findings.push({
        code: 'STR-IRC-09',
        severity: 'warning',
        stairId,
        routeTo: '/build-stairs',
        message: `Stair '${stairName}' rises ${(totalRise / INCH_M).toFixed(1)}" (> 30") with no open-side guard or handrail protection.`,
      })
    }
    if (assembly) {
      const guardH = finiteOr(assembly.guardHeightM, limits.minGuardHeightM)
      const maxOpen = finiteOr(assembly.maxBalusterClearSpacingM, 3.75 * INCH_M)
      const minSlopeGuardM =
        stairEdition === 'IBC-2024' ? limits.minGuardHeightM : 34.0 * INCH_M
      if (guardH < minSlopeGuardM - 1e-3) {
        findings.push({
          code: 'STR-IRC-09',
          severity: 'error',
          stairId,
          nodeId: String(assembly.id),
          routeTo: '/build-stairs',
          message: `Stair assembly '${String(assembly.name ?? assembly.id)}' guard height ${(guardH / INCH_M).toFixed(1)}" violates ${stairEdition} minimum ${(minSlopeGuardM / INCH_M).toFixed(1)}".`,
        })
      }
      if (maxOpen > limits.maxGuardOpeningM + 1e-4) {
        findings.push({
          code: 'STR-IRC-09',
          severity: 'error',
          stairId,
          nodeId: String(assembly.id),
          routeTo: '/build-stairs',
          message: `Stair assembly '${String(assembly.name ?? assembly.id)}' baluster clear spacing ${(maxOpen / INCH_M).toFixed(2)}" violates 4.00" sphere rule (IRC R312.1.3 / IBC 1015.4).`,
        })
      }
    }

    // STR-IRC-10: Handrail graspability & 34"–38" height when totalSteps >= handrailMinRisers
    if (totalSteps >= limits.handrailMinRisers) {
      if (effectiveGuardSide === 'none' && effectiveWallSide === 'none') {
        findings.push({
          code: 'STR-IRC-10',
          severity: 'error',
          stairId,
          ...(assembly?.id ? { nodeId: String(assembly.id) } : {}),
          routeTo: '/build-stairs',
          message: `Stair '${stairName}' has ${totalSteps} risers (>= ${limits.handrailMinRisers}) without a graspable handrail (IRC R311.7.8 / IBC 1011.11).`,
        })
      }
      if (assembly) {
        const hrHeightM = finiteOr(assembly.handrailHeightM, 36 * INCH_M)
        if (
          hrHeightM < limits.minHandrailHeightM - 1e-3 ||
          hrHeightM > limits.maxHandrailHeightM + 1e-3
        ) {
          findings.push({
            code: 'STR-IRC-10',
            severity: 'error',
            stairId,
            nodeId: String(assembly.id),
            routeTo: '/build-stairs',
            message: `Stair '${stairName}' handrail height ${(hrHeightM / INCH_M).toFixed(1)}" must be between 34.0" and 38.0" above tread nosings.`,
          })
        }
      }
    }

    // STR-IRC-11: Stringer throat >= 5.0", span <= maxAllowedSpanFt, & R302.7 / R302.11(3) fireblocking
    if (assembly) {
      const stockKey = (
        typeof assembly.stringerStock === 'string' &&
        Object.prototype.hasOwnProperty.call(STRINGER_STOCK_CATALOG, assembly.stringerStock)
          ? assembly.stringerStock
          : '2x12'
      ) as StairStringerStock
      const sizing = sizeStairStringersAndTrimmers({
        stairId,
        widthM: minWidth > 0 ? minWidth : 1.0,
        stepRiseM: maxRiser > 0 ? maxRiser : 7.25 * INCH_M,
        treadDepthM: minTread > 0 ? minTread : 10.5 * INCH_M,
        flights: flightSegs.map((f) => ({ lengthM: f.length, heightM: f.height })),
        preferredStock: stockKey,
      })
      if (!sizing.throatPass) {
        findings.push({
          code: 'STR-IRC-11',
          severity: 'error',
          stairId,
          nodeId: String(assembly.id),
          routeTo: '/build-stairs',
          message: `Stair '${stairName}' notched ${stockKey} stringer effective throat (${sizing.effectiveThroatIn.toFixed(2)}") is below 5.00" minimum (AWC DCA 6 / IRC R502.10).`,
        })
      }
      if (!sizing.spanPass) {
        findings.push({
          code: 'STR-IRC-11',
          severity: 'warning',
          stairId,
          nodeId: String(assembly.id),
          routeTo: '/build-stairs',
          message: `Stair '${stairName}' horizontal run (${sizing.maxFlightHorizontalRunFt.toFixed(2)} ft) exceeds ${stockKey} unsupported span limit (${sizing.maxAllowedSpanFt.toFixed(2)} ft).`,
        })
      }
      const isCombustibleWood =
        STRINGER_STOCK_CATALOG[stockKey].materialFamily !== 'structural-steel' &&
        assembly.constructionStyle !== 'poured-concrete' &&
        assembly.constructionStyle !== 'pt-exterior-deck'
      if (isCombustibleWood && assembly.hasStringerFireblocking === false) {
        findings.push({
          code: 'STR-IRC-11',
          severity: 'warning',
          stairId,
          nodeId: String(assembly.id),
          routeTo: '/build-stairs',
          message: `Stair '${stairName}' lacks top/bottom concealed stringer fireblocking required by IRC R302.11(3).`,
        })
      }
      if (isCombustibleWood && assembly.underStairSoffit === 'none' && assembly.closedRisers !== false) {
        findings.push({
          code: 'STR-IRC-11',
          severity: 'warning',
          stairId,
          nodeId: String(assembly.id),
          routeTo: '/build-stairs',
          message: `Stair '${stairName}' enclosed under-stair space lacks 1/2" gypsum soffit protection (IRC R302.7).`,
        })
      }
    }

    summaries.push({
      id: stairId,
      name: stairName,
      codeEdition: stairEdition,
      segmentCount: worldSegs.length,
      flightCount: flightSegs.length,
      landingCount: landingSegs.length,
      totalSteps,
      totalRiseM: round4(totalRise),
      riserIn: round4(maxRiser / INCH_M),
      treadIn: round4(minTread / INCH_M),
      widthIn: round4(minWidth / INCH_M),
    })
  }

  // Standalone `stairs:guardrail` nodes check (`STR-IRC-09`)
  for (const grd of all.filter((n) => n && n.type === 'stairs:guardrail' && n.visible !== false)) {
    const grdEdition: StairCodeEdition =
      opts.codeEdition ?? (grd.codeEdition === 'IBC-2024' ? 'IBC-2024' : defaultEdition)
    const grdLimits = getStairCodeLimits(grdEdition)
    const h = finiteOr(grd.heightM, grdLimits.minGuardHeightM)
    const openM = finiteOr(grd.maxOpeningM, 3.75 * INCH_M)
    if (h < grdLimits.minGuardHeightM - 1e-3) {
      findings.push({
        code: 'STR-IRC-09',
        severity: 'error',
        stairId: typeof grd.stairId === 'string' ? grd.stairId : undefined,
        nodeId: String(grd.id),
        routeTo: '/build-stairs',
        message: `Guardrail '${String(grd.name ?? grd.id)}' height ${(h / INCH_M).toFixed(1)}" violates ${grdEdition} minimum ${(grdLimits.minGuardHeightM / INCH_M).toFixed(1)}" level guard height.`,
      })
    }
    if (openM > grdLimits.maxGuardOpeningM + 1e-4) {
      findings.push({
        code: 'STR-IRC-09',
        severity: 'error',
        stairId: typeof grd.stairId === 'string' ? grd.stairId : undefined,
        nodeId: String(grd.id),
        routeTo: '/build-stairs',
        message: `Guardrail '${String(grd.name ?? grd.id)}' opening ${(openM / INCH_M).toFixed(2)}" violates 4.00" sphere rule.`,
      })
    }
  }

  // STR-IRC-07: Viewer multi-segment & cutaway upper-rail hygiene check (when viewerSource provided)
  if (typeof opts.viewerSource === 'string' && opts.viewerSource.length > 0) {
    const src = opts.viewerSource
    const truncatesToChildZero =
      /stair\.children\?\.\[0\]/.test(src) && !/buildArchitecturalStair3D/.test(src)
    if (truncatesToChildZero && hasMultiSegmentStair) {
      findings.push({
        code: 'STR-IRC-07',
        severity: 'error',
        routeTo: '/build-stairs',
        message:
          'Viewer buildStair reads only stair.children?.[0], silently dropping multi-flight landings and return flights.',
      })
    } else if (truncatesToChildZero) {
      findings.push({
        code: 'STR-IRC-07',
        severity: 'warning',
        routeTo: '/build-stairs',
        message:
          'Viewer buildStair is hardcoded to stair.children?.[0]; wire buildArchitecturalStair3D for multi-segment & cutaway rail support.',
      })
    }
    const hasCutawayRailClip = /isUpperStairRail|upperStairRailGroups/.test(src)
    if (!hasCutawayRailClip) {
      findings.push({
        code: 'STR-IRC-07',
        severity: 'warning',
        routeTo: '/build-stairs',
        message:
          'Viewer lacks cutaway upper-stair-railing clipping (isUpperStairRail), leaving 2F sloped guardrails hovering above sliced 1F walls.',
      })
    }
  }

  const errorCount = findings.filter((f) => f.severity === 'error').length
  const warningCount = findings.filter((f) => f.severity === 'warning').length

  return {
    stairCount: stairs.length,
    codeEdition: defaultEdition,
    multiStoreyBuildingsWithoutStair: missingStairBldgs,
    findings,
    errorCount,
    warningCount,
    summaries,
  }
}
