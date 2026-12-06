/**
 * Pure deterministic stair geometry solver (`straight`, `l-turn`, `u-turn`, `winder`),
 * `@pascal-app/core`-exact segment chaining, `6'-8"` (`2.032m`) stairwell slab opening
 * projector, notched wood / LVL / steel stringer & trimmer sizing (AWC DCA 6 / IRC R502.10),
 * and scene autopopulation for `stairs:assembly`, `stairs:trimmer-header`, and `stairs:guardrail`.
 *
 * Framework-free (`INV-STR-01`): zero React, Three.js, `@pascal-app/*`, `node:*`, or `bun:*` imports.
 */

import {
  FOOT_M,
  INCH_M,
  IRC_2024_STAIR_LIMITS,
  IRC_STAIR_LIMITS,
  METERS_TO_FEET,
  METERS_TO_INCHES,
  STAIR_HARDWARE_CATALOG,
  STRINGER_STOCK_CATALOG,
  type RailSideMode,
  type SceneNodeLike,
  type StairArchetype,
  type StairCodeEdition,
  type StairConstructionStyle,
  type StairGuardStyle,
  type StairStringerStock,
  type StairTreadSpecies,
  type UnderStairSoffitKind,
  type Vec2,
  type Vec3,
  finiteOr,
  getStairCodeLimits,
  resolveNodeLevelId,
  round2,
  round4,
} from './tables'

const EPS = 1e-4

export type StairSegmentDescriptor = {
  id?: string
  name: string
  segmentType: 'stair' | 'landing' | 'winder'
  attachmentSide: 'front' | 'left' | 'right'
  width: number
  length: number
  height: number
  stepCount: number
}

export type WorldSegmentFootprint = {
  index: number
  id: string
  name?: string
  segmentType: string
  width: number
  length: number
  height: number
  stepCount: number
  stepRiseM: number
  stepRunM: number
  localPosition: Vec3
  localRotation: number
  worldRotation: number
  startWorld: Vec3
  endWorld: Vec3
  yStart: number
  yEnd: number
  polygon: Vec2[]
  bounds: {
    minX: number
    maxX: number
    minZ: number
    maxZ: number
  }
}

export type SolvedStairPlan = {
  codeEdition: StairCodeEdition
  layout: StairArchetype
  turn: 'left' | 'right'
  widthM: number
  totalRiseM: number
  totalSteps: number
  stepRiseM: number
  stepRiseIn: number
  treadDepthM: number
  treadDepthIn: number
  landingDepthM: number
  wellGapM: number
  stair: {
    name: string
    position: Vec3
    rotation: number
    stairType: 'straight'
    width: number
    totalRise: number
    stepCount: number
    railingMode: RailSideMode
    codeEdition: StairCodeEdition
  }
  segments: StairSegmentDescriptor[]
  worldSegments: WorldSegmentFootprint[]
  worldBounds: {
    minX: number
    maxX: number
    minZ: number
    maxZ: number
  }
}

export type SolveStairGeometrySpec = {
  name?: string
  layout?: StairArchetype
  turn?: 'left' | 'right'
  totalRiseM: number
  widthM?: number
  targetRiserM?: number
  treadDepthM?: number
  landingDepthM?: number
  wellGapM?: number
  stepCount?: number
  flight1Steps?: number
  winderSteps?: number
  position?: Vec3
  rotation?: number
  baseElevationY?: number
  railingMode?: RailSideMode
  codeEdition?: StairCodeEdition
}

export type StairwellOpeningResult = {
  bounds: {
    minX: number
    maxX: number
    minZ: number
    maxZ: number
  }
  polygon: Vec2[]
}

export type StringerAndTrimmerSizing = {
  stairId: string
  stringerStock: StairStringerStock
  stringerCount: number
  effectiveThroatIn: number
  minRequiredThroatIn: number
  throatPass: boolean
  maxFlightHorizontalRunFt: number
  maxAllowedSpanFt: number
  spanPass: boolean
  trimmerDesignation: string
  headerDesignation: string
  stringerConnectorSku: string
  headerHangerSku: string
  totalStringerLinearFt: number
}

export type AutopopulateStairsOptions = {
  codeEdition?: StairCodeEdition
  constructionStyle?: StairConstructionStyle
  guardStyle?: StairGuardStyle
  treadSpecies?: StairTreadSpecies
  underStairSoffit?: UnderStairSoffitKind
  cutUpperSlabOpenings?: boolean
  includeGalleryGuard?: boolean
}

export type AutopopulateStairsResult = {
  createdNodes: SceneNodeLike[]
  updatedNodes: Array<{ id: string; patch: Record<string, unknown> }>
  summary: {
    stairsProcessed: number
    assembliesCreated: number
    headersCreated: number
    guardrailsCreated: number
    slabsCut: number
  }
}

export type WorldWallSegment = {
  id: string
  start: Vec2
  end: Vec2
  thickness: number
  bottomY: number
  topY: number
}

export type EdgeWallHit = {
  backed: boolean
  clearGapM: number
  wallId?: string
}

export type SegmentWallBacking = {
  segmentId: string
  segmentType: string
  left: EdgeWallHit
  right: EdgeWallHit
  back: EdgeWallHit
}

export type StairWallBackingOptions = {
  maxClearGapM?: number
  minClearGapM?: number
  minCoverageRatio?: number
  fallbackBaseY?: number
  openGuardSide?: RailSideMode
  segmentTransforms?: ReadonlyArray<{ position: Vec3; rotation: number }>
}

export type StairWallBackingMap = {
  anyWallDetected: boolean
  segments: SegmentWallBacking[]
  openGuardLinearM: number
  wallHandrailLinearM: number
  openGuardNewelCount: number
  inferredOpenGuardSide: RailSideMode
  inferredWallHandrailSide: RailSideMode
}

/**
 * Canonical `@pascal-app/core` stair XZ rotation:
 * positive `angle` rotates local `+Z` toward world `+X` (matches Three.js `group.rotation.y = angle`).
 */
export function rotateStairXZ(x: number, z: number, angle: number): Vec2 {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return [x * cos + z * sin, -x * sin + z * cos]
}

/**
 * Cumulative local transforms for a chained `@pascal-app/core` straight/L/U/winder stair.
 * Exact 1:1 match with `@pascal-app/core/dist/systems/stair/stair-footprint.js`.
 */
export function computeSegmentTransforms(
  segments: ReadonlyArray<Record<string, any>>,
): Array<{ position: Vec3; rotation: number }> {
  const transforms: Array<{ position: Vec3; rotation: number }> = []
  let currentX = 0
  let currentY = 0
  let currentZ = 0
  let currentRot = 0

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]
    if (!seg) continue
    if (i === 0) {
      transforms.push({ position: [0, 0, 0], rotation: 0 })
      continue
    }
    const prev = segments[i - 1]
    const prevW = finiteOr(prev?.width, 1.0)
    const prevL = finiteOr(prev?.length, 1.0)
    const prevH = finiteOr(prev?.height, 0)
    const side = (seg.attachmentSide as string | undefined) ?? 'front'

    let attachX = 0
    let attachZ = 0
    let rotDelta = 0
    if (side === 'left') {
      attachX = prevW / 2
      attachZ = prevL / 2
      rotDelta = Math.PI / 2
    } else if (side === 'right') {
      attachX = -prevW / 2
      attachZ = prevL / 2
      rotDelta = -Math.PI / 2
    } else {
      attachX = 0
      attachZ = prevL
      rotDelta = 0
    }

    const [dx, dz] = rotateStairXZ(attachX, attachZ, currentRot)
    currentX += dx
    currentY += prevH
    currentZ += dz
    currentRot += rotDelta
    transforms.push({
      position: [round4(currentX), round4(currentY), round4(currentZ)],
      rotation: currentRot,
    })
  }
  return transforms
}

/**
 * Convert a stair-local `[lx, ly, lz]` point into level/world `[wx, wy, wz]`.
 */
export function stairLocalToWorld(
  stairPos: ReadonlyArray<number> | undefined,
  stairRot: number | undefined,
  baseY: number,
  lx: number,
  ly: number,
  lz: number,
): Vec3 {
  const [wx, wz] = rotateStairXZ(lx, lz, finiteOr(stairRot, 0))
  return [
    round4(finiteOr(stairPos?.[0], 0) + wx),
    round4(finiteOr(baseY, 0) + finiteOr(stairPos?.[1], 0) + ly),
    round4(finiteOr(stairPos?.[2], 0) + wz),
  ]
}

/**
 * Compute world-space footprint polygon & bounding box for each segment in a stair.
 */
export function computeWorldSegmentFootprints(
  stairNode: Record<string, any>,
  segments: ReadonlyArray<Record<string, any>>,
  baseY = 0,
): WorldSegmentFootprint[] {
  const rawPos = stairNode?.position
  const stairPos: Vec3 = Array.isArray(rawPos)
    ? [finiteOr(rawPos[0], 0), finiteOr(rawPos[1], 0), finiteOr(rawPos[2], 0)]
    : [0, 0, 0]
  const stairRot = finiteOr(stairNode?.rotation, 0)
  const localTransforms = computeSegmentTransforms(segments)

  return segments.map((seg, idx) => {
    const tf = localTransforms[idx] ?? { position: [0, 0, 0] as Vec3, rotation: 0 }
    const w = Math.max(0.1, finiteOr(seg?.width ?? stairNode?.width, 1.0))
    const len = Math.max(0.05, finiteOr(seg?.length, 1.0))
    const h = finiteOr(seg?.height, 0)
    const segType = typeof seg?.segmentType === 'string' ? seg.segmentType : 'stair'
    const steps =
      segType === 'landing' && h <= 1e-4
        ? 0
        : Math.max(1, Math.round(finiteOr(seg?.stepCount, 1)))

    const localCorners: Vec2[] = (
      [
        [-w / 2, 0],
        [w / 2, 0],
        [w / 2, len],
        [-w / 2, len],
      ] as const
    ).map(([cx, cz]) => {
      const [sx, sz] = rotateStairXZ(cx, cz, tf.rotation)
      return [tf.position[0] + sx, tf.position[2] + sz]
    })

    const worldCorners: Vec2[] = localCorners.map(([lx, lz]) => {
      const [wx, , wz] = stairLocalToWorld(stairPos, stairRot, baseY, lx, 0, lz)
      return [wx, wz]
    })

    const xs = worldCorners.map((p) => p[0])
    const zs = worldCorners.map((p) => p[1])
    const startWorld = stairLocalToWorld(
      stairPos,
      stairRot,
      baseY,
      tf.position[0],
      tf.position[1],
      tf.position[2],
    )
    const [endDx, endDz] = rotateStairXZ(0, len, tf.rotation)
    const endWorld = stairLocalToWorld(
      stairPos,
      stairRot,
      baseY,
      tf.position[0] + endDx,
      tf.position[1] + h,
      tf.position[2] + endDz,
    )

    return {
      index: idx,
      id: typeof seg?.id === 'string' && seg.id.length > 0 ? seg.id : `seg_${idx}`,
      name: typeof seg?.name === 'string' ? seg.name : undefined,
      segmentType: segType,
      width: w,
      length: len,
      height: h,
      stepCount: steps,
      stepRiseM: steps > 0 ? h / steps : 0,
      stepRunM: steps > 0 ? len / steps : len,
      localPosition: tf.position,
      localRotation: tf.rotation,
      worldRotation: stairRot + tf.rotation,
      startWorld,
      endWorld,
      yStart: round4(baseY + stairPos[1] + tf.position[1]),
      yEnd: round4(baseY + stairPos[1] + tf.position[1] + h),
      polygon: worldCorners,
      bounds: {
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minZ: Math.min(...zs),
        maxZ: Math.max(...zs),
      },
    }
  })
}

/**
 * Deterministically solve an IRC R311.7 / IBC 1011-compliant single- or multi-flight stair
 * (`straight` | `l-turn` | `u-turn` | `winder`), emitting exact `@pascal-app/core` `StairNode`
 * and `StairSegmentNode[]` descriptors.
 */
export function solveStairGeometry(spec: SolveStairGeometrySpec): SolvedStairPlan {
  const codeEdition: StairCodeEdition = spec?.codeEdition === 'IBC-2024' ? 'IBC-2024' : 'IRC-2024'
  const limits = getStairCodeLimits(codeEdition)
  const layout: StairArchetype = spec?.layout ?? 'straight'
  const turn: 'left' | 'right' = spec?.turn === 'right' ? 'right' : 'left'
  const totalRiseM = finiteOr(spec?.totalRiseM, Number.NaN)
  if (!(totalRiseM > 0.3)) {
    throw new Error(
      `solveStairGeometry: totalRiseM must be a finite number > 0.3m (received ${String(spec?.totalRiseM)})`,
    )
  }

  const defaultWidthM = codeEdition === 'IBC-2024' ? limits.minWidthM : 1.0668
  const widthM = Math.max(limits.minWidthM, finiteOr(spec?.widthM, defaultWidthM))
  const defaultTargetRiserM = codeEdition === 'IBC-2024' ? 0.171 : 0.186
  const targetRiserM = Math.min(
    limits.maxRiserM,
    Math.max(0.16, finiteOr(spec?.targetRiserM, defaultTargetRiserM)),
  )

  const layoutMinSteps = layout === 'winder' ? 5 : layout === 'straight' ? 1 : 2
  if (totalRiseM < layoutMinSteps * limits.minRiserM - 1e-6) {
    throw new Error(
      `solveStairGeometry: totalRiseM (${totalRiseM.toFixed(3)}m) is too small for '${layout}' minimum ${layoutMinSteps} risers at ${(limits.minRiserM / INCH_M).toFixed(2)}" min riser.`,
    )
  }
  const minStepsForCode = Math.max(
    layoutMinSteps,
    Math.ceil((totalRiseM - 1e-6) / limits.maxRiserM),
  )
  const maxStepsForCode = Math.max(
    minStepsForCode,
    Math.floor((totalRiseM + 1e-6) / limits.minRiserM),
  )
  const requestedSteps =
    spec?.stepCount !== undefined ? Math.round(finiteOr(spec.stepCount, 0)) : 0
  let totalSteps =
    requestedSteps > 0
      ? Math.min(maxStepsForCode, Math.max(minStepsForCode, requestedSteps))
      : Math.min(maxStepsForCode, Math.max(minStepsForCode, Math.round(totalRiseM / targetRiserM)))

  if (layout === 'u-turn' && !spec?.flight1Steps && !(requestedSteps > 0) && totalSteps % 2 === 1) {
    const evenCandidate = totalSteps + 1
    if (evenCandidate <= maxStepsForCode && totalRiseM / evenCandidate >= limits.minRiserM) {
      totalSteps = evenCandidate
    }
  }

  const stepRiseM = totalRiseM / totalSteps
  const maxStepsPerFlight = Math.max(1, Math.floor((limits.maxFlightRiseM + 1e-4) / stepRiseM))
  const defaultTreadDepthM =
    codeEdition === 'IBC-2024' ? Math.max(limits.minTreadM, 11.25 * INCH_M) : 10.5 * INCH_M
  const treadDepthM = Math.max(limits.minTreadM, finiteOr(spec?.treadDepthM, defaultTreadDepthM))
  const landingDepthM = Math.max(
    widthM,
    limits.minLandingM,
    finiteOr(spec?.landingDepthM, widthM),
  )
  const wellGapM = Math.max(0, finiteOr(spec?.wellGapM, 0.08))
  const position: Vec3 = Array.isArray(spec?.position)
    ? [
        finiteOr(spec.position[0], 0),
        finiteOr(spec.position[1], 0),
        finiteOr(spec.position[2], 0),
      ]
    : [0, 0, 0]
  const rotation = finiteOr(spec?.rotation, 0)
  const baseElevationY = finiteOr(spec?.baseElevationY, 0)

  const clampTwoFlightSplit = (defaultFirst: number): number => {
    const raw = spec?.flight1Steps
      ? Math.min(totalSteps - 1, Math.max(1, Math.round(finiteOr(spec.flight1Steps, defaultFirst))))
      : defaultFirst
    const lo = Math.max(1, totalSteps - maxStepsPerFlight)
    const hi = Math.min(totalSteps - 1, maxStepsPerFlight)
    return lo <= hi ? Math.min(hi, Math.max(lo, raw)) : raw
  }

  const splitFlightIfTall = (
    totalFlightSteps: number,
    flightLabel: string,
    firstAttachSide: 'front' | 'left' | 'right',
  ) => {
    const subCount = Math.min(
      totalFlightSteps,
      Math.max(1, Math.ceil(totalFlightSteps / maxStepsPerFlight)),
    )
    let rem = totalFlightSteps
    for (let idx = 0; idx < subCount; idx++) {
      const left = subCount - idx
      const subSteps = left === 1 ? rem : Math.min(maxStepsPerFlight, Math.ceil(rem / left))
      rem -= subSteps
      segments.push({
        name: subCount === 1 ? flightLabel : `${flightLabel} (Part ${idx + 1})`,
        segmentType: 'stair',
        attachmentSide: idx === 0 ? firstAttachSide : 'front',
        width: round4(widthM),
        length: round4(subSteps * treadDepthM),
        height: round4(subSteps * stepRiseM),
        stepCount: subSteps,
      })
      if (idx < subCount - 1) {
        segments.push({
          name: `${flightLabel} Mid-Landing ${idx + 1}`,
          segmentType: 'landing',
          attachmentSide: 'front',
          width: round4(widthM),
          length: round4(landingDepthM),
          height: 0,
          stepCount: 0,
        })
      }
    }
  }

  const segments: StairSegmentDescriptor[] = []
  if (layout === 'straight') {
    const needsMidLanding =
      (totalRiseM > limits.maxFlightRiseM + 1e-4 || totalSteps > maxStepsPerFlight) &&
      totalSteps >= 2
    if (needsMidLanding) {
      const flightCount = Math.min(
        totalSteps,
        Math.max(2, Math.ceil(totalSteps / maxStepsPerFlight)),
      )
      if (flightCount === 2) {
        const f1Steps = clampTwoFlightSplit(Math.floor(totalSteps / 2))
        const f2Steps = totalSteps - f1Steps
        const h1 = round4(f1Steps * stepRiseM)
        const h2 = round4(totalRiseM - h1)
        segments.push(
          {
            name: 'Lower Straight Flight',
            segmentType: 'stair',
            attachmentSide: 'front',
            width: round4(widthM),
            length: round4(f1Steps * treadDepthM),
            height: h1,
            stepCount: f1Steps,
          },
          {
            name: 'Intermediate Straight Landing',
            segmentType: 'landing',
            attachmentSide: 'front',
            width: round4(widthM),
            length: round4(landingDepthM),
            height: 0,
            stepCount: 0,
          },
          {
            name: 'Upper Straight Flight',
            segmentType: 'stair',
            attachmentSide: 'front',
            width: round4(widthM),
            length: round4(f2Steps * treadDepthM),
            height: h2,
            stepCount: f2Steps,
          },
        )
      } else {
        let remainingSteps = totalSteps
        let accumulatedHeight = 0
        for (let fIdx = 0; fIdx < flightCount; fIdx++) {
          const flightsLeft = flightCount - fIdx
          const fSteps =
            flightsLeft === 1
              ? remainingSteps
              : Math.min(maxStepsPerFlight, Math.ceil(remainingSteps / flightsLeft))
          remainingSteps -= fSteps
          const fHeight =
            flightsLeft === 1
              ? round4(totalRiseM - accumulatedHeight)
              : round4(fSteps * stepRiseM)
          accumulatedHeight += fHeight
          segments.push({
            name: `Straight Flight ${fIdx + 1}`,
            segmentType: 'stair',
            attachmentSide: 'front',
            width: round4(widthM),
            length: round4(fSteps * treadDepthM),
            height: fHeight,
            stepCount: fSteps,
          })
          if (fIdx < flightCount - 1) {
            segments.push({
              name: `Intermediate Straight Landing ${fIdx + 1}`,
              segmentType: 'landing',
              attachmentSide: 'front',
              width: round4(widthM),
              length: round4(landingDepthM),
              height: 0,
              stepCount: 0,
            })
          }
        }
      }
    } else {
      const runLen = round4(totalSteps * treadDepthM)
      segments.push({
        name: 'Main Flight',
        segmentType: 'stair',
        attachmentSide: 'front',
        width: round4(widthM),
        length: runLen,
        height: round4(totalRiseM),
        stepCount: totalSteps,
      })
    }
  } else if (layout === 'l-turn') {
    const f1Steps = clampTwoFlightSplit(Math.ceil(totalSteps / 2))
    const f2Steps = totalSteps - f1Steps
    splitFlightIfTall(f1Steps, 'Lower Flight', 'front')
    segments.push({
      name: 'Quarter-Space Turn Landing',
      segmentType: 'landing',
      attachmentSide: 'front',
      width: round4(widthM),
      length: round4(landingDepthM),
      height: 0,
      stepCount: 0,
    })
    splitFlightIfTall(f2Steps, 'Upper Flight', turn === 'right' ? 'right' : 'left')
  } else if (layout === 'u-turn') {
    const f1Steps = clampTwoFlightSplit(Math.floor(totalSteps / 2))
    const f2Steps = totalSteps - f1Steps
    const side: 'left' | 'right' = turn === 'right' ? 'right' : 'left'
    splitFlightIfTall(f1Steps, 'Lower Flight', 'front')
    segments.push({
      name: 'Half-Space Landing (Entry Half)',
      segmentType: 'landing',
      attachmentSide: 'front',
      width: round4(widthM),
      length: round4(landingDepthM),
      height: 0,
      stepCount: 0,
    })
    if (wellGapM > 0.005) {
      segments.push({
        name: 'Half-Space Landing (Well Bridge)',
        segmentType: 'landing',
        attachmentSide: side,
        width: round4(landingDepthM),
        length: round4(wellGapM),
        height: 0,
        stepCount: 0,
      })
      segments.push({
        name: 'Half-Space Landing (Return Half)',
        segmentType: 'landing',
        attachmentSide: 'front',
        width: round4(landingDepthM),
        length: round4(widthM),
        height: 0,
        stepCount: 0,
      })
    } else {
      segments.push({
        name: 'Half-Space Landing (Return Half)',
        segmentType: 'landing',
        attachmentSide: side,
        width: round4(landingDepthM),
        length: round4(widthM),
        height: 0,
        stepCount: 0,
      })
    }
    splitFlightIfTall(f2Steps, 'Upper Return Flight', side)
  } else if (layout === 'winder') {
    const rawWinderSteps =
      spec?.winderSteps !== undefined ? Math.round(finiteOr(spec.winderSteps, 3)) : 3
    const wSteps = Math.max(2, Math.min(Math.max(2, totalSteps - 2), rawWinderSteps))
    const remSteps = Math.max(2, totalSteps - wSteps)
    const f1Steps = spec?.flight1Steps
      ? Math.min(remSteps - 1, Math.max(1, Math.round(finiteOr(spec.flight1Steps, 1))))
      : Math.floor(remSteps / 2)
    const f2Steps = totalSteps - f1Steps - wSteps
    const h1 = round4(f1Steps * stepRiseM)
    const hW = round4(wSteps * stepRiseM)
    const h2 = round4(totalRiseM - h1 - hW)
    const winderBoxLen = Math.max(landingDepthM, wSteps * treadDepthM)
    segments.push(
      {
        name: 'Lower Flight',
        segmentType: 'stair',
        attachmentSide: 'front',
        width: round4(widthM),
        length: round4(f1Steps * treadDepthM),
        height: h1,
        stepCount: f1Steps,
      },
      {
        name: '90-Deg Winder Turn Box',
        segmentType: 'winder',
        attachmentSide: 'front',
        width: round4(widthM),
        length: round4(winderBoxLen),
        height: hW,
        stepCount: wSteps,
      },
      {
        name: 'Upper Flight',
        segmentType: 'stair',
        attachmentSide: turn === 'right' ? 'right' : 'left',
        width: round4(widthM),
        length: round4(f2Steps * treadDepthM),
        height: h2,
        stepCount: f2Steps,
      },
    )
  } else {
    throw new Error(`solveStairGeometry: unsupported layout '${String(layout)}'`)
  }

  const stairDesc = {
    name: spec?.name ?? `${layout.toUpperCase()} Staircase (${totalSteps} Risers)`,
    position,
    rotation,
    stairType: 'straight' as const,
    width: round4(widthM),
    totalRise: round4(totalRiseM),
    stepCount: totalSteps,
    railingMode: spec?.railingMode ?? 'both',
    codeEdition,
  }

  const footprints = computeWorldSegmentFootprints(stairDesc, segments, baseElevationY)
  const allXs = footprints.flatMap((f) => [f.bounds.minX, f.bounds.maxX])
  const allZs = footprints.flatMap((f) => [f.bounds.minZ, f.bounds.maxZ])

  return {
    codeEdition,
    layout,
    turn,
    widthM: round4(widthM),
    totalRiseM: round4(totalRiseM),
    totalSteps,
    stepRiseM: round4(stepRiseM),
    stepRiseIn: round4(stepRiseM / INCH_M),
    treadDepthM: round4(treadDepthM),
    treadDepthIn: round4(treadDepthM / INCH_M),
    landingDepthM: round4(landingDepthM),
    wellGapM: round4(wellGapM),
    stair: stairDesc,
    segments,
    worldSegments: footprints,
    worldBounds: {
      minX: round4(Math.min(...allXs)),
      maxX: round4(Math.max(...allXs)),
      minZ: round4(Math.min(...allZs)),
      maxZ: round4(Math.max(...allZs)),
    },
  }
}

/**
 * Deterministically compute the upper-level `SlabNode.holes` stairwell cutout
 * required to maintain `IRC R311.7.2` / `IBC 1011.3` minimum `6'-8"` (`2.032 m`) vertical
 * headroom along every tread and intermediate landing, while preserving solid arrival slab
 * beyond the top exit nosing.
 */
export function computeStairwellOpening(
  stairPlanOrFootprints: any,
  opts: {
    upperLevelY: number
    slabThicknessM?: number
    minHeadroomM?: number
    marginM?: number
    includeFullShaftBox?: boolean
    extraOpenRects?: ReadonlyArray<{ minX: number; maxX: number; minZ: number; maxZ: number }>
  },
): StairwellOpeningResult | null {
  const segs: WorldSegmentFootprint[] = Array.isArray(stairPlanOrFootprints)
    ? stairPlanOrFootprints
    : (stairPlanOrFootprints?.worldSegments ?? [])
  const upperLevelY = finiteOr(opts?.upperLevelY, Number.NaN)
  if (!Number.isFinite(upperLevelY)) return null
  const slabThicknessM = Math.max(0.15, finiteOr(opts?.slabThicknessM, 0.3))
  const minHeadroomM = finiteOr(opts?.minHeadroomM, IRC_STAIR_LIMITS.minHeadroomM)
  const marginM = finiteOr(opts?.marginM, 0.02)
  const soffitY = upperLevelY - slabThicknessM

  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY

  for (const seg of segs) {
    if (!seg?.bounds) continue
    if (opts?.includeFullShaftBox) {
      minX = Math.min(minX, seg.bounds.minX)
      maxX = Math.max(maxX, seg.bounds.maxX)
      minZ = Math.min(minZ, seg.bounds.minZ)
      maxZ = Math.max(maxZ, seg.bounds.maxZ)
      continue
    }

    if (seg.segmentType === 'landing') {
      if (soffitY - seg.yEnd < minHeadroomM - EPS && Math.abs(seg.yEnd - upperLevelY) > 0.08) {
        minX = Math.min(minX, seg.bounds.minX)
        maxX = Math.max(maxX, seg.bounds.maxX)
        minZ = Math.min(minZ, seg.bounds.minZ)
        maxZ = Math.max(maxZ, seg.bounds.maxZ)
      }
      continue
    }

    const steps = Math.max(1, seg.stepCount)
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps
      const t1 = (s + 1) / steps
      // IRC R311.7.2 sloped plane tangent to tread nosings rises from (s+1)*rise at t0 to min(steps, s+2)*rise at t1
      const y0 = seg.yStart + (s + 1) * seg.stepRiseM
      const y1 = s + 1 < steps ? seg.yStart + (s + 2) * seg.stepRiseM : seg.yEnd
      const clearanceEnd = soffitY - y1
      const passesThroughSlab = y1 >= soffitY - 0.05
      if (clearanceEnd < minHeadroomM - EPS || passesThroughSlab) {
        let fracStart = t0
        if (soffitY - y0 >= minHeadroomM - EPS && y0 < soffitY - 0.05 && y1 > y0 + 1e-6) {
          const alpha = Math.max(0, Math.min(1, (soffitY - minHeadroomM - y0) / (y1 - y0)))
          fracStart = t0 + (t1 - t0) * alpha
        }
        const [dirX, dirZ] = rotateStairXZ(0, 1, seg.worldRotation)
        const [perpX, perpZ] = rotateStairXZ(1, 0, seg.worldRotation)
        const hw = seg.width / 2
        for (const frac of [fracStart, t1]) {
          const cx = seg.startWorld[0] + dirX * (seg.length * frac)
          const cz = seg.startWorld[2] + dirZ * (seg.length * frac)
          for (const sgn of [-1, 1] as const) {
            const px = cx + perpX * hw * sgn
            const pz = cz + perpZ * hw * sgn
            minX = Math.min(minX, px)
            maxX = Math.max(maxX, px)
            minZ = Math.min(minZ, pz)
            maxZ = Math.max(maxZ, pz)
          }
        }
      }
    }
  }

  for (const extra of opts?.extraOpenRects ?? []) {
    minX = Math.min(minX, extra.minX)
    maxX = Math.max(maxX, extra.maxX)
    minZ = Math.min(minZ, extra.minZ)
    maxZ = Math.max(maxZ, extra.maxZ)
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minZ)) {
    return null
  }

  const bounds = {
    minX: round4(minX - marginM),
    maxX: round4(maxX + marginM),
    minZ: round4(minZ - marginM),
    maxZ: round4(maxZ + marginM),
  }
  const polygon: Vec2[] = [
    [bounds.minX, bounds.minZ],
    [bounds.maxX, bounds.minZ],
    [bounds.maxX, bounds.maxZ],
    [bounds.minX, bounds.maxZ],
  ]
  return { bounds, polygon }
}

/**
 * Ray-casting 2D point-in-polygon check (inclusive of boundary within `tol` meters;
 * negative `tol` requires the point to lie strictly inside by at least `|tol|`).
 */
export function pointInPolygon2D(
  px: number,
  pz: number,
  poly: ReadonlyArray<Vec2>,
  tol = 0.02,
): boolean {
  if (!Array.isArray(poly) || poly.length < 3) return false
  let minEdgeDist = Number.POSITIVE_INFINITY
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const pJ = poly[j]
    const pI = poly[i]
    if (!pJ || !pI) continue
    const [ax, az] = pJ
    const [bx, bz] = pI
    const dx = bx - ax
    const dz = bz - az
    const lenSq = dx * dx + dz * dz
    const t =
      lenSq > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq)) : 0
    const dist = Math.hypot(px - (ax + t * dx), pz - (az + t * dz))
    if (tol >= 0 && dist <= tol) return true
    if (dist < minEdgeDist) minEdgeDist = dist
  }
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const pI = poly[i]
    const pJ = poly[j]
    if (!pI || !pJ) continue
    const [xi, zi] = pI
    const [xj, zj] = pJ
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi
    if (intersect) inside = !inside
  }
  if (tol < 0 && inside && minEdgeDist < Math.abs(tol)) {
    return false
  }
  return inside
}

/**
 * Compute level world Y map across all buildings in a Pascal scene.
 */
export function buildSceneLevelElevations(nodes: Readonly<Record<string, any>>): {
  levelWorldY: Map<string, number>
  levelsByBuilding: Map<string, any[]>
} {
  const levelWorldY = new Map<string, number>()
  const levelsByBuilding = new Map<string, any[]>()
  const allNodes = Object.values(nodes ?? {})

  for (const n of allNodes) {
    if (!n || n.type !== 'building') continue
    const baseY = Array.isArray(n.position) ? finiteOr(n.position[1], 0) : 0
    const childIds = new Set<string>(Array.isArray(n.children) ? n.children : [])
    for (const cand of allNodes) {
      if (cand?.type === 'level' && cand.parentId === n.id && typeof cand.id === 'string') {
        childIds.add(cand.id)
      }
    }
    const lvls = [...childIds]
      .map((id) => nodes[id])
      .filter((c): c is Record<string, any> => Boolean(c && c.type === 'level'))
      .sort((a, b) => finiteOr(a.level, 0) - finiteOr(b.level, 0))
    let y = baseY
    for (const lvl of lvls) {
      levelWorldY.set(String(lvl.id), y)
      y += finiteOr(lvl.height, 3.0)
    }
    levelsByBuilding.set(String(n.id), lvls)
  }

  // Fallback for orphan levels not parented to an explicit building node
  const orphanLvls = allNodes
    .filter((n) => n && n.type === 'level' && !levelWorldY.has(String(n.id)))
    .sort((a, b) => finiteOr(a.level, 0) - finiteOr(b.level, 0))
  if (orphanLvls.length > 0) {
    let y = 0
    for (const lvl of orphanLvls) {
      const explicitElev = finiteOr(lvl.elevation, Number.NaN)
      levelWorldY.set(String(lvl.id), Number.isFinite(explicitElev) ? explicitElev : y)
      y += finiteOr(lvl.height, 3.0)
    }
    levelsByBuilding.set('__orphan_building__', orphanLvls)
  }

  return { levelWorldY, levelsByBuilding }
}

export function isRoofCarrierOnlyLevel(lvl: any, nodes: Readonly<Record<string, any>>): boolean {
  if (!lvl || lvl.type !== 'level') return false
  const all = Object.values(nodes ?? {})
  const hasHabitableChild = all.some(
    (n) =>
      n &&
      n.visible !== false &&
      n.parentId === lvl.id &&
      (n.type === 'slab' || n.type === 'zone' || n.type === 'wall'),
  )
  if (hasHabitableChild) return false
  const hasRoofChild = all.some(
    (n) =>
      n &&
      n.visible !== false &&
      n.parentId === lvl.id &&
      (n.type === 'roof' || n.type === 'roof-segment'),
  )
  return hasRoofChild || /^\s*roof\s*$/i.test(String(lvl.name ?? ''))
}

export function collectOrderedStairSegments(
  stair: any,
  nodes: Readonly<Record<string, any>>,
): any[] {
  const ordered: any[] = []
  const seen = new Set<string>()
  if (Array.isArray(stair?.children)) {
    for (const cid of stair.children) {
      const seg = typeof cid === 'string' ? nodes[cid] : undefined
      if (seg && seg.type === 'stair-segment' && seg.visible !== false && !seen.has(seg.id)) {
        seen.add(String(seg.id))
        ordered.push(seg)
      }
    }
  }
  for (const cand of Object.values(nodes ?? {})) {
    if (
      cand &&
      cand.type === 'stair-segment' &&
      cand.parentId === stair?.id &&
      cand.visible !== false &&
      typeof cand.id === 'string' &&
      !seen.has(cand.id)
    ) {
      seen.add(cand.id)
      ordered.push(cand)
    }
  }
  return ordered
}

function computeEffectiveThroatIn(
  stockSpec: (typeof STRINGER_STOCK_CATALOG)[StairStringerStock],
  riseIn: number,
  runIn: number,
): number {
  if (!stockSpec.isNotchedCutDefault) {
    return stockSpec.depthIn
  }
  const hypotIn = Math.hypot(riseIn, runIn)
  if (hypotIn <= 1e-6) return stockSpec.depthIn
  const cutDepthIn = (riseIn * runIn) / hypotIn
  return stockSpec.depthIn - cutDepthIn
}

/**
 * Size notched wood / engineered LVL / steel stair stringers and stairwell trimmer/header framing
 * per AWC DCA 6, IRC R502.10, and `IRC_2024_STAIR_LIMITS.minCutStringerThroatIn` (`5.0"`).
 */
export function sizeStairStringersAndTrimmers(opts: {
  stairId?: string
  widthM: number
  stepRiseM: number
  treadDepthM: number
  flights: ReadonlyArray<{ lengthM: number; heightM: number }>
  preferredStock?: StairStringerStock
}): StringerAndTrimmerSizing {
  const stairId = opts.stairId ?? 'stair'
  const widthM = Math.max(0.6, finiteOr(opts.widthM, 1.0))
  const widthIn = widthM * METERS_TO_INCHES
  const riseIn = Math.max(4.0, finiteOr(opts.stepRiseM, 7.25 * INCH_M) * METERS_TO_INCHES)
  const runIn = Math.max(9.0, finiteOr(opts.treadDepthM, 10.5 * INCH_M) * METERS_TO_INCHES)
  const minRequiredThroatIn = IRC_2024_STAIR_LIMITS.minCutStringerThroatIn

  const flights = opts.flights.length > 0 ? opts.flights : [{ lengthM: 3.0, heightM: 2.7 }]
  let maxFlightHorizontalRunM = 0
  let totalSlopedM = 0
  for (const f of flights) {
    const lenM = Math.max(0, finiteOr(f.lengthM, 0))
    const hM = Math.max(0, finiteOr(f.heightM, 0))
    if (lenM > maxFlightHorizontalRunM) maxFlightHorizontalRunM = lenM
    totalSlopedM += Math.hypot(lenM, hM)
  }
  const maxFlightHorizontalRunFt = maxFlightHorizontalRunM * METERS_TO_FEET

  let chosenStock: StairStringerStock = '2x12'
  if (opts.preferredStock && Object.prototype.hasOwnProperty.call(STRINGER_STOCK_CATALOG, opts.preferredStock)) {
    chosenStock = opts.preferredStock
  } else {
    const autoOrder: readonly StairStringerStock[] = ['2x12', 'lvl-1.75x11.875', 'mc12x10.6']
    for (const candidate of autoOrder) {
      const spec = STRINGER_STOCK_CATALOG[candidate]
      const throat = computeEffectiveThroatIn(spec, riseIn, runIn)
      if (
        throat >= minRequiredThroatIn &&
        maxFlightHorizontalRunFt <= spec.maxUnsupportedHorizontalSpanFt
      ) {
        chosenStock = candidate
        break
      }
      chosenStock = candidate
    }
  }

  const spec = STRINGER_STOCK_CATALOG[chosenStock]
  const effectiveThroatIn = computeEffectiveThroatIn(spec, riseIn, runIn)
  const throatPass = !spec.isNotchedCutDefault || effectiveThroatIn >= minRequiredThroatIn - 1e-6
  const spanPass = maxFlightHorizontalRunFt <= spec.maxUnsupportedHorizontalSpanFt + 1e-6

  let stringerCount: number
  if (chosenStock === 'hss-6x4x0.25') {
    stringerCount = 1
  } else if (chosenStock === 'mc12x10.6') {
    stringerCount = widthIn > 60 ? 3 : 2
  } else {
    const spaces = Math.max(2, Math.ceil(widthIn / spec.maxSpacingIn))
    stringerCount = Math.max(3, spaces + 1)
  }

  const totalStringerLinearFt = round2(Math.max(4, totalSlopedM * METERS_TO_FEET * stringerCount * 1.06))

  const needsHeavyLvl = maxFlightHorizontalRunFt > 12.0 || widthIn > 48.0
  const trimmerDesignation = needsHeavyLvl
    ? '(2) 1-3/4" x 11-7/8" 2.0E LVL Doubled Stairwell Trimmers'
    : '(2) 2x12 DF-L #1 Doubled Stairwell Trimmers'
  const headerDesignation = needsHeavyLvl
    ? '(2) 1-3/4" x 11-7/8" 2.0E LVL Doubled Stairwell Header'
    : '(2) 2x12 DF-L #1 Doubled Stairwell Header'
  const stringerConnectorSku =
    spec.materialFamily === 'structural-steel'
      ? STAIR_HARDWARE_CATALOG['HUS210-2'].sku
      : STAIR_HARDWARE_CATALOG.LSCZ.sku
  const headerHangerSku = needsHeavyLvl
    ? STAIR_HARDWARE_CATALOG.HHUS410.sku
    : STAIR_HARDWARE_CATALOG['HUS210-2'].sku

  return {
    stairId,
    stringerStock: chosenStock,
    stringerCount,
    effectiveThroatIn: round2(effectiveThroatIn),
    minRequiredThroatIn,
    throatPass,
    maxFlightHorizontalRunFt: round2(maxFlightHorizontalRunFt),
    maxAllowedSpanFt: spec.maxUnsupportedHorizontalSpanFt,
    spanPass,
    trimmerDesignation,
    headerDesignation,
    stringerConnectorSku,
    headerHangerSku,
    totalStringerLinearFt,
  }
}

function mapStyleToDefaultStock(style: StairConstructionStyle): StairStringerStock {
  switch (style) {
    case 'mono-steel':
      return 'hss-6x4x0.25'
    case 'floating-cantilever':
      return 'mc12x10.6'
    case 'housed-box-oak':
      return 'lvl-1.75x11.875'
    case 'oak-stringer':
    case 'pt-exterior-deck':
    case 'poured-concrete':
    default:
      return '2x12'
  }
}

function inferStairArchetypeFromSegments(segments: ReadonlyArray<Record<string, any>>): StairArchetype {
  if (segments.some((s) => s?.segmentType === 'winder')) return 'winder'
  const landingCount = segments.filter((s) => s?.segmentType === 'landing').length
  if (landingCount >= 2) return 'u-turn'
  if (landingCount === 1) {
    const hasSideTurn = segments.some(
      (s) => s?.attachmentSide === 'left' || s?.attachmentSide === 'right',
    )
    return hasSideTurn ? 'l-turn' : 'straight'
  }
  return 'straight'
}

function polygonsOverlap2D(a: ReadonlyArray<Vec2>, b: ReadonlyArray<Vec2>): boolean {
  if (a.length < 3 || b.length < 3) return false
  const aXs = a.map((p) => p[0])
  const aZs = a.map((p) => p[1])
  const bXs = b.map((p) => p[0])
  const bZs = b.map((p) => p[1])
  if (
    Math.max(...aXs) < Math.min(...bXs) + 0.02 ||
    Math.min(...aXs) > Math.max(...bXs) - 0.02 ||
    Math.max(...aZs) < Math.min(...bZs) + 0.02 ||
    Math.min(...aZs) > Math.max(...bZs) - 0.02
  ) {
    return false
  }
  return true
}

/**
 * Extract world-space `WallNode` segments with vertical `[bottomY, topY]` bounds across all levels.
 */
export function collectWorldWallSegments(
  nodes: Readonly<Record<string, any>>,
  fallbackBaseY = 0,
): WorldWallSegment[] {
  const all = Object.values(nodes ?? {})
  const { levelWorldY } = buildSceneLevelElevations(nodes)
  const out: WorldWallSegment[] = []

  for (const w of all) {
    if (!w || w.type !== 'wall' || w.visible === false) continue
    if (!Array.isArray(w.start) || !Array.isArray(w.end)) continue
    const x0 = finiteOr(w.start[0], Number.NaN)
    const z0 = finiteOr(w.start[1], Number.NaN)
    const x1 = finiteOr(w.end[0], Number.NaN)
    const z1 = finiteOr(w.end[1], Number.NaN)
    if (!Number.isFinite(x0) || !Number.isFinite(z0) || !Number.isFinite(x1) || !Number.isFinite(z1)) {
      continue
    }
    if (Math.hypot(x1 - x0, z1 - z0) < 0.06) continue

    const wLevelId = resolveNodeLevelId(w as SceneNodeLike, nodes as Record<string, SceneNodeLike>)
    const lvlY = wLevelId && levelWorldY.has(wLevelId) ? levelWorldY.get(wLevelId)! : fallbackBaseY
    const posY = Array.isArray(w.position) ? finiteOr(w.position[1], 0) : 0
    const bottomY = lvlY + posY
    const height = Math.max(0.4, finiteOr(w.height, 2.7432))
    const thickness = Math.max(0.06, finiteOr(w.thickness, 0.15))

    out.push({
      id: typeof w.id === 'string' && w.id.length > 0 ? w.id : 'wall',
      start: [x0, z0],
      end: [x1, z1],
      thickness,
      bottomY,
      topY: bottomY + height,
    })
  }
  return out
}

/**
 * Test whether a world-space horizontal/sloped edge `p0 -> p1` with unit-ish `outwardNormal`
 * (`+N` pointing away from the stair/opening toward an adjacent wall) is backed by one or more
 * parallel `WallNode`s within `maxClearGapM` (`default = 0.24m`, `~9.5"`).
 */
export function isWorldEdgeWallBacked(
  p0: Vec2,
  p1: Vec2,
  outwardNormal: Vec2,
  y0: number,
  y1: number,
  walls: ReadonlyArray<WorldWallSegment>,
  opts: {
    maxClearGapM?: number
    minClearGapM?: number
    minCoverageRatio?: number
    requireGuardHeightAboveBaseM?: number
  } = {},
): EdgeWallHit {
  const dx = p1[0] - p0[0]
  const dz = p1[1] - p0[1]
  const edgeLen = Math.hypot(dx, dz)
  const nLen = Math.hypot(outwardNormal[0], outwardNormal[1])
  if (!Number.isFinite(edgeLen) || edgeLen < 0.03 || !Number.isFinite(nLen) || nLen < 1e-6) {
    return { backed: false, clearGapM: Number.POSITIVE_INFINITY }
  }

  const tx = dx / edgeLen
  const tz = dz / edgeLen
  const nx = outwardNormal[0] / nLen
  const nz = outwardNormal[1] / nLen

  const maxClearGapM = finiteOr(opts.maxClearGapM, 0.24)
  const minClearGapM = finiteOr(opts.minClearGapM, -0.14)
  const minCoverageRatio = Math.max(0.15, Math.min(0.95, finiteOr(opts.minCoverageRatio, 0.5)))

  const segLoY = Math.min(y0, y1)
  const segHiY = Math.max(y0, y1)
  const segMidY = 0.5 * (segLoY + segHiY)
  const minWallTopY =
    opts.requireGuardHeightAboveBaseM !== undefined
      ? segLoY + opts.requireGuardHeightAboveBaseM
      : Math.max(segLoY + 0.75, segMidY + 0.45)

  const intervals: Array<{ lo: number; hi: number; clearGapM: number; wallId: string }> = []

  for (const w of walls) {
    if (w.bottomY > segHiY + 0.2 || w.topY < minWallTopY) continue

    const wx = w.end[0] - w.start[0]
    const wz = w.end[1] - w.start[1]
    const wLen = Math.hypot(wx, wz)
    if (wLen < 0.06) continue
    const wtx = wx / wLen
    const wtz = wz / wLen

    const absDot = Math.abs(tx * wtx + tz * wtz)
    if (absDot < 0.92) continue

    const s0 = (w.start[0] - p0[0]) * tx + (w.start[1] - p0[1]) * tz
    const s1 = (w.end[0] - p0[0]) * tx + (w.end[1] - p0[1]) * tz
    const lo = Math.max(0, Math.min(s0, s1))
    const hi = Math.min(edgeLen, Math.max(s0, s1))
    if (hi - lo <= 0.02) continue

    const d0 = (w.start[0] - p0[0]) * nx + (w.start[1] - p0[1]) * nz
    const d1 = (w.end[0] - p0[0]) * nx + (w.end[1] - p0[1]) * nz
    const ds = s1 - s0
    const dLo = Math.abs(ds) > 1e-6 ? d0 + ((lo - s0) / ds) * (d1 - d0) : d0
    const dHi = Math.abs(ds) > 1e-6 ? d0 + ((hi - s0) / ds) * (d1 - d0) : d1
    if (Math.abs(dHi - dLo) > 0.2) continue

    const centerDist = 0.5 * (dLo + dHi)
    if (centerDist < -0.08) continue

    const clearGapM = centerDist - w.thickness * 0.5
    if (clearGapM < minClearGapM || clearGapM > maxClearGapM) continue

    intervals.push({ lo, hi, clearGapM, wallId: w.id })
  }

  if (intervals.length === 0) {
    return { backed: false, clearGapM: Number.POSITIVE_INFINITY }
  }

  intervals.sort((a, b) => a.lo - b.lo)
  let coveredLen = 0
  let curLo = intervals[0]!.lo
  let curHi = intervals[0]!.hi
  let bestGap = intervals[0]!.clearGapM
  let bestWallId = intervals[0]!.wallId

  for (let i = 1; i < intervals.length; i++) {
    const it = intervals[i]!
    if (it.clearGapM < bestGap) {
      bestGap = it.clearGapM
      bestWallId = it.wallId
    }
    if (it.lo <= curHi + 0.05) {
      curHi = Math.max(curHi, it.hi)
    } else {
      coveredLen += curHi - curLo
      curLo = it.lo
      curHi = it.hi
    }
  }
  coveredLen += curHi - curLo

  const requiredCoverage = Math.min(edgeLen * 0.85, Math.max(0.035, edgeLen * minCoverageRatio))
  if (coveredLen + 1e-4 < requiredCoverage) {
    return { backed: false, clearGapM: Number.POSITIVE_INFINITY }
  }

  return {
    backed: true,
    clearGapM: round4(bestGap),
    wallId: bestWallId,
  }
}

/**
 * Compute per-segment (`left`, `right`, `back`) wall-backing across straight, 90-deg L-turn,
 * 180-deg U-turn, and 90-deg winder stairs so any walled flight, landing, or winder outer edge
 * receives a Type I graspable wall handrail (`IRC R311.7.8`) instead of a redundant open guardrail.
 */
export function computeStairWallBackingMap(
  stair: Record<string, any>,
  segments: ReadonlyArray<Record<string, any>>,
  nodes: Readonly<Record<string, any>>,
  opts: StairWallBackingOptions = {},
): StairWallBackingMap {
  const fallbackBaseY = finiteOr(opts.fallbackBaseY, 0)
  const walls = collectWorldWallSegments(nodes, fallbackBaseY)

  const { levelWorldY } = buildSceneLevelElevations(nodes)
  const stairLevelId = resolveNodeLevelId(
    stair as SceneNodeLike,
    nodes as Record<string, SceneNodeLike>,
  )
  const baseY =
    stairLevelId && levelWorldY.has(stairLevelId) ? levelWorldY.get(stairLevelId)! : fallbackBaseY

  const rawPos = Array.isArray(stair?.position) ? stair.position : [0, 0, 0]
  const stairPos: Vec3 = [
    finiteOr(rawPos[0], 0),
    finiteOr(rawPos[1], 0),
    finiteOr(rawPos[2], 0),
  ]
  const stairRot = finiteOr(stair?.rotation, 0)
  const transforms = opts.segmentTransforms ?? computeSegmentTransforms(segments)

  const toWorldXZ = (
    tf: { position: Vec3; rotation: number },
    lx: number,
    lz: number,
  ): Vec2 => {
    const [sx, sz] = rotateStairXZ(lx, lz, tf.rotation)
    const [wx, , wz] = stairLocalToWorld(
      stairPos,
      stairRot,
      baseY,
      tf.position[0] + sx,
      0,
      tf.position[2] + sz,
    )
    return [wx, wz]
  }

  const segResults: SegmentWallBacking[] = []
  let anyWallDetected = false
  let openGuardLinearM = 0
  let wallHandrailLinearM = 0
  let openGuardNewelCount = 0
  let leftOpenCount = 0
  let rightOpenCount = 0
  let leftWallCount = 0
  let rightWallCount = 0

  const edgeOpts = {
    maxClearGapM: opts.maxClearGapM,
    minClearGapM: opts.minClearGapM,
    minCoverageRatio: opts.minCoverageRatio,
  }

  for (let idx = 0; idx < segments.length; idx++) {
    const seg = segments[idx]
    if (!seg) continue
    const nextSeg = idx + 1 < segments.length ? segments[idx + 1] : undefined
    const tf = transforms[idx] ?? { position: [0, 0, 0] as Vec3, rotation: 0 }
    const worldRot = stairRot + tf.rotation
    const w = Math.max(0.1, finiteOr(seg.width ?? stair?.width, 1.0))
    const len = Math.max(0.05, finiteOr(seg.length, 1.0))
    const h = Math.max(0, finiteOr(seg.height, 0))
    const segType = typeof seg.segmentType === 'string' ? seg.segmentType : 'stair'
    const y0 = baseY + stairPos[1] + tf.position[1]
    const y1 = y0 + (segType === 'landing' ? 0 : h)

    const leftHit: EdgeWallHit =
      walls.length > 0
        ? isWorldEdgeWallBacked(
            toWorldXZ(tf, w / 2, 0),
            toWorldXZ(tf, w / 2, len),
            rotateStairXZ(1, 0, worldRot),
            y0,
            y1,
            walls,
            edgeOpts,
          )
        : { backed: false, clearGapM: Number.POSITIVE_INFINITY }

    const rightHit: EdgeWallHit =
      walls.length > 0
        ? isWorldEdgeWallBacked(
            toWorldXZ(tf, -w / 2, 0),
            toWorldXZ(tf, -w / 2, len),
            rotateStairXZ(-1, 0, worldRot),
            y0,
            y1,
            walls,
            edgeOpts,
          )
        : { backed: false, clearGapM: Number.POSITIVE_INFINITY }

    const backHit: EdgeWallHit =
      walls.length > 0
        ? isWorldEdgeWallBacked(
            toWorldXZ(tf, -w / 2, len),
            toWorldXZ(tf, w / 2, len),
            rotateStairXZ(0, 1, worldRot),
            y0,
            y1,
            walls,
            edgeOpts,
          )
        : { backed: false, clearGapM: Number.POSITIVE_INFINITY }

    const leftConnected = nextSeg?.attachmentSide === 'left'
    const rightConnected = nextSeg?.attachmentSide === 'right'
    const frontConnected = nextSeg === undefined || nextSeg.attachmentSide === 'front'
    const requestedOpen = opts.openGuardSide ?? 'both'
    const allowOpenL = requestedOpen === 'left' || requestedOpen === 'both'
    const allowOpenR = requestedOpen === 'right' || requestedOpen === 'both'

    if (segType === 'landing' || h < 0.02) {
      if (!leftConnected) {
        if (leftHit.backed) {
          anyWallDetected = true
          wallHandrailLinearM += len
          leftWallCount += 1
        } else {
          leftOpenCount += 1
          if (allowOpenL) {
            openGuardLinearM += len
            openGuardNewelCount += 1
          }
        }
      }
      if (!rightConnected) {
        if (rightHit.backed) {
          anyWallDetected = true
          wallHandrailLinearM += len
          rightWallCount += 1
        } else {
          rightOpenCount += 1
          if (allowOpenR) {
            openGuardLinearM += len
            openGuardNewelCount += 1
          }
        }
      }
      if (!frontConnected) {
        if (backHit.backed) {
          anyWallDetected = true
          wallHandrailLinearM += w
        } else {
          const allowOpenBack =
            requestedOpen === 'both' ||
            (requestedOpen === 'right' &&
              (nextSeg?.attachmentSide === 'left' || seg.attachmentSide === 'right')) ||
            (requestedOpen === 'left' &&
              (nextSeg?.attachmentSide === 'right' || seg.attachmentSide === 'left'))
          if (allowOpenBack) {
            openGuardLinearM += w
            openGuardNewelCount += 1
          }
        }
      }
    } else if (segType === 'winder') {
      const turnDir: 'left' | 'right' =
        seg.turnDirection === 'left' || seg.turnDirection === 'right'
          ? seg.turnDirection
          : nextSeg?.attachmentSide === 'left'
            ? 'left'
            : 'right'
      const outerSideHit = turnDir === 'left' ? rightHit : leftHit
      const innerSideHit = turnDir === 'left' ? leftHit : rightHit
      const allowOuterOpen = turnDir === 'left' ? allowOpenR : allowOpenL
      const allowInnerOpen = turnDir === 'left' ? allowOpenL : allowOpenR
      const slopedSideM = Math.hypot(w, h * 0.55)
      const slopedBackM = Math.hypot(w, h * 0.45)

      if (outerSideHit.backed) {
        anyWallDetected = true
        wallHandrailLinearM += slopedSideM
        if (turnDir === 'left') rightWallCount += 1
        else leftWallCount += 1
      } else {
        if (turnDir === 'left') rightOpenCount += 1
        else leftOpenCount += 1
        if (allowOuterOpen) {
          openGuardLinearM += slopedSideM
          openGuardNewelCount += 2
        }
      }

      if (backHit.backed) {
        anyWallDetected = true
        wallHandrailLinearM += slopedBackM
      } else if (allowOuterOpen) {
        openGuardLinearM += slopedBackM
        openGuardNewelCount += 1
      }

      if (!innerSideHit.backed) {
        if (turnDir === 'left') leftOpenCount += 1
        else rightOpenCount += 1
        if (allowInnerOpen) openGuardNewelCount += 1
      } else {
        anyWallDetected = true
        if (turnDir === 'left') leftWallCount += 1
        else rightWallCount += 1
      }
    } else {
      const slopedLen = Math.hypot(len, h)
      if (leftHit.backed) {
        anyWallDetected = true
        wallHandrailLinearM += slopedLen
        leftWallCount += 1
      } else {
        leftOpenCount += 1
        if (allowOpenL) {
          openGuardLinearM += slopedLen
          openGuardNewelCount += 2
        }
      }
      if (rightHit.backed) {
        anyWallDetected = true
        wallHandrailLinearM += slopedLen
        rightWallCount += 1
      } else {
        rightOpenCount += 1
        if (allowOpenR) {
          openGuardLinearM += slopedLen
          openGuardNewelCount += 2
        }
      }
    }

    segResults.push({
      segmentId: typeof seg.id === 'string' && seg.id.length > 0 ? seg.id : `seg_${idx}`,
      segmentType: segType,
      left: leftHit,
      right: rightHit,
      back: backHit,
    })
  }

  let inferredOpenGuardSide: RailSideMode = 'both'
  let inferredWallHandrailSide: RailSideMode = 'none'
  if (anyWallDetected) {
    if (leftOpenCount > 0 && rightOpenCount > 0) inferredOpenGuardSide = 'both'
    else if (leftOpenCount > 0) inferredOpenGuardSide = 'left'
    else if (rightOpenCount > 0) inferredOpenGuardSide = 'right'
    else inferredOpenGuardSide = 'none'

    if (leftWallCount > 0 && rightWallCount > 0) inferredWallHandrailSide = 'both'
    else if (leftWallCount > 0) inferredWallHandrailSide = 'left'
    else if (rightWallCount > 0) inferredWallHandrailSide = 'right'
    else inferredWallHandrailSide = 'none'
  }

  return {
    anyWallDetected,
    segments: segResults,
    openGuardLinearM: round4(openGuardLinearM),
    wallHandrailLinearM: round4(wallHandrailLinearM),
    openGuardNewelCount,
    inferredOpenGuardSide,
    inferredWallHandrailSide,
  }
}

/**
 * Deterministically populate `stairs:assembly`, `stairs:trimmer-header`, `stairs:guardrail`,
 * and upper-level `SlabNode.holes` cutouts for every visible `StairNode` in a Pascal scene.
 */
export function autopopulateStairsScene(
  nodes: Readonly<Record<string, any>>,
  options: AutopopulateStairsOptions = {},
): AutopopulateStairsResult {
  const codeEdition: StairCodeEdition =
    options.codeEdition === 'IBC-2024' ? 'IBC-2024' : 'IRC-2024'
  const limits = getStairCodeLimits(codeEdition)
  const constructionStyle: StairConstructionStyle = options.constructionStyle ?? 'oak-stringer'
  const guardStyle: StairGuardStyle = options.guardStyle ?? 'square-picket'
  const treadSpecies: StairTreadSpecies =
    options.treadSpecies ?? (constructionStyle === 'poured-concrete' ? 'concrete' : 'white-oak')
  const underStairSoffit: UnderStairSoffitKind =
    options.underStairSoffit ??
    (codeEdition === 'IBC-2024' ? 'type-x-gypsum' : 'half-inch-gypsum')
  const cutUpperSlabOpenings = options.cutUpperSlabOpenings !== false
  const includeGalleryGuard = options.includeGalleryGuard !== false

  const all = Object.values(nodes ?? {})
  const stairs = all.filter((n) => n && n.type === 'stair' && n.visible !== false)
  const { levelWorldY, levelsByBuilding } = buildSceneLevelElevations(nodes)

  const createdNodes: SceneNodeLike[] = []
  const updatedNodes: Array<{ id: string; patch: Record<string, unknown> }> = []
  const pendingSlabHoles = new Map<string, Vec2[][]>()
  const pendingLevelChildren = new Map<string, Set<string>>()

  let assembliesCreated = 0
  let headersCreated = 0
  let guardrailsCreated = 0
  let slabsCut = 0

  const addLevelChild = (lvlId: string, childId: string) => {
    const lvl = Object.prototype.hasOwnProperty.call(nodes, lvlId) ? nodes[lvlId] : undefined
    if (!lvl) return
    let set = pendingLevelChildren.get(lvlId)
    if (!set) {
      set = new Set<string>(Array.isArray(lvl.children) ? lvl.children : [])
      pendingLevelChildren.set(lvlId, set)
    }
    set.add(childId)
  }

  for (const stair of stairs) {
    const stairId = String(stair.id)
    const levelId = resolveNodeLevelId(stair as SceneNodeLike, nodes as Record<string, SceneNodeLike>)
    const levelNode =
      levelId && Object.prototype.hasOwnProperty.call(nodes, levelId) ? nodes[levelId] : undefined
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
    const maxStepRiseM =
      flightSegs.length > 0
        ? Math.max(...flightSegs.map((s) => s.stepRiseM))
        : 7.25 * INCH_M
    const minStepRunM =
      flightSegs.length > 0
        ? Math.min(...flightSegs.map((s) => s.stepRunM))
        : 10.5 * INCH_M
    const widthM =
      worldSegs.length > 0
        ? Math.min(...worldSegs.map((s) => s.width))
        : finiteOr(stair.width, 1.0)

    const defaultStock = mapStyleToDefaultStock(constructionStyle)
    const sizing = sizeStairStringersAndTrimmers({
      stairId,
      widthM,
      stepRiseM: maxStepRiseM,
      treadDepthM: minStepRunM,
      flights: flightSegs.map((f) => ({ lengthM: f.length, heightM: f.height })),
      preferredStock:
        defaultStock === '2x12' || defaultStock === '2x10' ? undefined : defaultStock,
    })

    const wallMap = computeStairWallBackingMap(stair, effectiveSegments, nodes, {
      fallbackBaseY: baseY,
    })

    const hasExistingAssembly = all.some(
      (n) =>
        n &&
        n.type === 'stairs:assembly' &&
        (n.targetStairId === stairId || n.stairId === stairId) &&
        n.visible !== false,
    )
    if (!hasExistingAssembly) {
      const asmId = `stairs_asm_${stairId}`
      const archetype = inferStairArchetypeFromSegments(effectiveSegments)
      const hasSceneWalls = all.some((n) => n && n.type === 'wall' && n.visible !== false)
      const explicitSingleSideMode =
        stair.railingMode === 'left' ||
        stair.railingMode === 'right' ||
        stair.railingMode === 'none'
          ? (stair.railingMode as RailSideMode)
          : undefined
      const openGuardSide: RailSideMode = explicitSingleSideMode
        ? explicitSingleSideMode
        : wallMap.anyWallDetected
          ? wallMap.inferredOpenGuardSide
          : stair.railingMode === 'both'
            ? 'both'
            : constructionStyle === 'floating-cantilever'
              ? 'right'
              : 'both'
      const wallHandrailSide: RailSideMode = wallMap.anyWallDetected
        ? wallMap.inferredWallHandrailSide !== 'none'
          ? wallMap.inferredWallHandrailSide
          : openGuardSide === 'none'
            ? 'left'
            : 'none'
        : openGuardSide === 'none'
          ? 'left'
          : !hasSceneWalls || openGuardSide === 'both'
            ? 'none'
            : openGuardSide === 'left'
              ? 'right'
              : 'left'
      const asmNode: SceneNodeLike = {
        id: asmId,
        type: 'stairs:assembly',
        name: `${String(stair.name ?? 'Stair')} Engineering Assembly`,
        parentId: levelId ?? stair.parentId ?? null,
        levelId: levelId ?? null,
        visible: true,
        targetStairId: stairId,
        stairId,
        archetype,
        codeEdition,
        constructionStyle,
        guardStyle,
        treadSpecies,
        stringerStock: sizing.stringerStock,
        stringerCount: sizing.stringerCount,
        effectiveThroatIn: sizing.effectiveThroatIn,
        openGuardSide,
        wallHandrailSide,
        underStairSoffit:
          constructionStyle === 'poured-concrete' || constructionStyle === 'pt-exterior-deck'
            ? 'none'
            : underStairSoffit,
        hasStringerFireblocking:
          sizing.stringerStock === '2x12' ||
          sizing.stringerStock === '2x10' ||
          sizing.stringerStock === 'lvl-1.75x11.875',
        hasWallHandrail: true,
        handrailHeightM: round4(36 * INCH_M),
        guardHeightM: round4(limits.minGuardHeightM),
        maxBalusterClearSpacingM: round4(3.75 * INCH_M),
        nosingProjectionM: round4(1.0 * INCH_M),
        closedRisers:
          constructionStyle !== 'floating-cantilever' && constructionStyle !== 'mono-steel',
        position: Array.isArray(stair.position)
          ? [
              finiteOr(stair.position[0], 0),
              finiteOr(stair.position[1], 0),
              finiteOr(stair.position[2], 0),
            ]
          : [0, 0, 0],
        rotation: finiteOr(stair.rotation, 0),
      }
      createdNodes.push(asmNode)
      if (levelId) addLevelChild(levelId, asmId)
      assembliesCreated += 1
    }

    if (upperLevel && upperY !== null) {
      const upperLevelId = String(upperLevel.id)
      const upperSlabs = all.filter(
        (n) =>
          n?.type === 'slab' &&
          n.visible !== false &&
          n.parentId === upperLevelId &&
          Array.isArray(n.polygon),
      )
      const lowerCeilings = levelId
        ? all.filter(
            (n) =>
              n?.type === 'ceiling' &&
              n.visible !== false &&
              n.parentId === levelId &&
              Array.isArray(n.polygon),
          )
        : []
      const slabThick =
        upperSlabs.length > 0 ? Math.max(0.16, finiteOr(upperSlabs[0].thickness, 0.28)) : 0.28
      const opening = computeStairwellOpening(
        { worldSegments: worldSegs },
        {
          upperLevelY: upperY,
          slabThicknessM: slabThick,
          minHeadroomM: limits.minHeadroomM,
        },
      )

      if (opening) {
        if (cutUpperSlabOpenings) {
          for (const sl of [...upperSlabs, ...lowerCeilings]) {
            const slId = String(sl.id)
            const existingHoles: Vec2[][] = pendingSlabHoles.get(slId)
              ? [...pendingSlabHoles.get(slId)!]
              : Array.isArray(sl.holes)
                ? [...sl.holes]
                : []
            const alreadyCut = existingHoles.some((h) => polygonsOverlap2D(h, opening.polygon))
            const centerX = (opening.bounds.minX + opening.bounds.maxX) / 2
            const centerZ = (opening.bounds.minZ + opening.bounds.maxZ) / 2
            if (!alreadyCut && pointInPolygon2D(centerX, centerZ, sl.polygon, 0.05)) {
              existingHoles.push(opening.polygon)
              pendingSlabHoles.set(slId, existingHoles)
              if (sl.type === 'slab') slabsCut += 1
            }
          }
        }

        const hasExistingHeader = all.some(
          (n) =>
            n &&
            n.type === 'stairs:trimmer-header' &&
            n.stairId === stairId &&
            n.visible !== false,
        )
        if (!hasExistingHeader) {
          const hdrId = `stairs_hdr_${stairId}`
          const hdrNode: SceneNodeLike = {
            id: hdrId,
            type: 'stairs:trimmer-header',
            name: `${String(stair.name ?? 'Stair')} Well Trimmer & Header Framing`,
            parentId: upperLevelId,
            levelId: upperLevelId,
            visible: true,
            stairId,
            openingPolygon: opening.polygon,
            elevationY: 0,
            slabThicknessM: slabThick,
            trimmerDesignation: sizing.trimmerDesignation,
            headerDesignation: sizing.headerDesignation,
            stringerCount: sizing.stringerCount,
            headerHangerSku: sizing.headerHangerSku,
            hangerSku: sizing.headerHangerSku,
            stringerConnectorSku: sizing.stringerConnectorSku,
            firestopTopBottom: true,
          }
          createdNodes.push(hdrNode)
          addLevelChild(upperLevelId, hdrId)
          headersCreated += 1
        }

        const hasExistingGuard = all.some(
          (n) =>
            n && n.type === 'stairs:guardrail' && n.stairId === stairId && n.visible !== false,
        )
        if (includeGalleryGuard && !hasExistingGuard) {
          const grdId = `stairs_grd_${stairId}`
          const exitSeg = worldSegs.at(-1) ?? flightSegs.at(-1)
          const [exitDirX, exitDirZ] = exitSeg
            ? rotateStairXZ(0, 1, exitSeg.worldRotation)
            : [0, 1]
          const b = opening.bounds
          const corners: Vec2[] = [
            [b.minX, b.minZ],
            [b.maxX, b.minZ],
            [b.maxX, b.maxZ],
            [b.minX, b.maxZ],
          ]
          // Leave the walk-off edge open where the upper flight exits onto the arrival floor
          const edges: Array<{ p0: Vec2; p1: Vec2; nx: number; nz: number }> = [
            { p0: corners[0]!, p1: corners[1]!, nx: 0, nz: -1 },
            { p0: corners[1]!, p1: corners[2]!, nx: 1, nz: 0 },
            { p0: corners[2]!, p1: corners[3]!, nx: 0, nz: 1 },
            { p0: corners[3]!, p1: corners[0]!, nx: -1, nz: 0 },
          ]
          let exitEdgeIdx = 0
          let bestDot = -Infinity
          edges.forEach((e, idx) => {
            const dot = e.nx * exitDirX + e.nz * exitDirZ
            if (dot > bestDot) {
              bestDot = dot
              exitEdgeIdx = idx
            }
          })
          const upperWalls = collectWorldWallSegments(nodes, upperY)
          const guardRuns: Vec2[][] = []
          let currentRun: Vec2[] = []
          for (let k = 1; k <= 3; k++) {
            const e = edges[(exitEdgeIdx + k) % 4]!
            const edgeBacked =
              upperWalls.length > 0 &&
              isWorldEdgeWallBacked(
                e.p0,
                e.p1,
                [e.nx, e.nz],
                upperY,
                upperY,
                upperWalls,
                {
                  maxClearGapM: 0.26,
                  minCoverageRatio: 0.55,
                  requireGuardHeightAboveBaseM: 0.85,
                },
              ).backed
            if (edgeBacked) {
              if (currentRun.length >= 2) {
                guardRuns.push(currentRun)
              }
              currentRun = []
              continue
            }
            if (currentRun.length === 0) currentRun.push(e.p0)
            currentRun.push(e.p1)
          }
          if (currentRun.length >= 2) {
            guardRuns.push(currentRun)
          }

          guardRuns.forEach((orderedPoints, runIdx) => {
            const runNodeId = runIdx === 0 ? grdId : `${grdId}_${runIdx + 1}`
            const grdNode: SceneNodeLike = {
              id: runNodeId,
              type: 'stairs:guardrail',
              name:
                guardRuns.length > 1
                  ? `${String(stair.name ?? 'Stair')} 2F Well Gallery Guardrail (${runIdx + 1})`
                  : `${String(stair.name ?? 'Stair')} 2F Well Gallery Guardrail`,
              parentId: upperLevelId,
              levelId: upperLevelId,
              visible: true,
              stairId,
              codeEdition,
              guardStyle,
              treadSpecies,
              elevationY: 0,
              heightM: round4(limits.minGuardHeightM),
              maxOpeningM: round4(3.75 * INCH_M),
              hasToeKick: false,
              points: orderedPoints,
            }
            createdNodes.push(grdNode)
            addLevelChild(upperLevelId, runNodeId)
            guardrailsCreated += 1
          })
        }
      }
    }
  }

  for (const [slabId, holes] of pendingSlabHoles.entries()) {
    updatedNodes.push({ id: slabId, patch: { holes } })
  }
  for (const [lvlId, childSet] of pendingLevelChildren.entries()) {
    const origChildren: string[] = Array.isArray(nodes[lvlId]?.children)
      ? nodes[lvlId].children
      : []
    const origSet = new Set(origChildren)
    if (childSet.size !== origSet.size || [...childSet].some((id) => !origSet.has(id))) {
      updatedNodes.push({ id: lvlId, patch: { children: [...childSet] } })
    }
  }

  return {
    createdNodes,
    updatedNodes,
    summary: {
      stairsProcessed: stairs.length,
      assembliesCreated,
      headersCreated,
      guardrailsCreated,
      slabsCut,
    },
  }
}
