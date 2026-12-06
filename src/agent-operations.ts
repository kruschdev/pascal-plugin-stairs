/**
 * Pure E-016 Agent Tool handlers for `@kruschdev/pascal-plugin-stairs`.
 *
 * Purity rule (`check-render-entry.ts`): ONLY imports from `./irc` and
 * `type { CallerInjectedPart } from '@kruschdev/pascal-mep-kernel/bom'`.
 * Zero Three.js, React, `@pascal-app/*`, `node:*`, or `bun:*` imports.
 */
import type { CallerInjectedPart } from '@kruschdev/pascal-mep-kernel/bom'
import {
  GUARD_STYLE_CATALOG,
  RAIL_SIDE_MODES,
  STAIR_ARCHETYPES,
  STAIR_CODE_EDITIONS,
  STAIR_CONSTRUCTION_STYLES,
  STAIR_GUARD_STYLES,
  STAIR_STRINGER_STOCKS,
  STAIR_TREAD_SPECIES,
  UNDER_STAIR_SOFFIT_KINDS,
  auditSceneEnvelope,
  auditSceneStairs,
  autopopulateStairsScene,
  buildSceneLevelElevations,
  buildStairsPascalBom,
  collectOrderedStairSegments,
  computeStairWallBackingMap,
  computeStairwellOpening,
  computeWorldSegmentFootprints,
  finiteOr,
  generateStairsBom,
  generateStairsSchedulePack,
  getStairCodeLimits,
  pointInPolygon2D,
  resolveNodeLevelId,
  round2,
  round4,
  sizeStairStringersAndTrimmers,
  solveStairGeometry,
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
} from './irc'

export type NodeUpdatePatch = {
  id: string
  patch: Record<string, unknown>
}

export type AgentOperationChanges = {
  create: SceneNodeLike[]
  update: NodeUpdatePatch[]
  delete?: string[]
}

export type AgentOperationResult = {
  ok: boolean
  tool: string
  text: string
  error?: string
  createdNodes?: SceneNodeLike[]
  updatedNodes?: NodeUpdatePatch[]
  deletedNodeIds?: string[]
  changes?: AgentOperationChanges
  data?: Record<string, unknown>
}

function normalizeSceneNodes(
  input: Readonly<Record<string, any>> | { nodes?: Readonly<Record<string, any>> } | null | undefined,
): Record<string, SceneNodeLike> {
  if (!input || typeof input !== 'object') return {}
  if (
    'nodes' in input &&
    input.nodes &&
    typeof input.nodes === 'object' &&
    !('type' in input && typeof (input as Record<string, unknown>).type === 'string')
  ) {
    return { ...(input.nodes as Record<string, SceneNodeLike>) }
  }
  return { ...(input as Record<string, SceneNodeLike>) }
}

function makeUniqueId(prefix: string, existing: Readonly<Record<string, unknown>>, used: Set<string>): string {
  let idx = 1
  while (idx < 100_000) {
    const candidate = `${prefix}_${idx}`
    if (!Object.prototype.hasOwnProperty.call(existing, candidate) && !used.has(candidate)) {
      used.add(candidate)
      return candidate
    }
    idx += 1
  }
  const fallback = `${prefix}_${Date.now()}`
  used.add(fallback)
  return fallback
}

function hasOwnNode(
  nodes: Readonly<Record<string, SceneNodeLike>>,
  id: unknown,
): id is string {
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    Object.prototype.hasOwnProperty.call(nodes, id) &&
    Boolean(nodes[id])
  )
}

function getOwnNode(
  nodes: Readonly<Record<string, SceneNodeLike>>,
  id: unknown,
): SceneNodeLike | undefined {
  return hasOwnNode(nodes, id) ? nodes[id] : undefined
}

function pickEnum<T extends string>(val: unknown, allowed: readonly T[], fallback: T): T {
  return typeof val === 'string' && (allowed as readonly string[]).includes(val) ? (val as T) : fallback
}

function parseVec3(val: unknown, fallback: Vec3 = [0, 0, 0]): Vec3 {
  if (Array.isArray(val) && val.length >= 3) {
    return [finiteOr(val[0], fallback[0]), finiteOr(val[1], fallback[1]), finiteOr(val[2], fallback[2])]
  }
  return fallback
}

function parseVec2List(val: unknown): Vec2[] {
  if (!Array.isArray(val)) return []
  const out: Vec2[] = []
  for (const pt of val) {
    if (Array.isArray(pt) && pt.length >= 2) {
      const x = finiteOr(pt[0], Number.NaN)
      const z = finiteOr(pt[1], Number.NaN)
      if (Number.isFinite(x) && Number.isFinite(z)) {
        out.push([round4(x), round4(z)])
      }
    }
  }
  return out
}

function collectSortedLevels(nodes: Readonly<Record<string, SceneNodeLike>>): SceneNodeLike[] {
  return Object.values(nodes)
    .filter((n): n is SceneNodeLike => Boolean(n && n.type === 'level'))
    .sort((a, b) => finiteOr(a.level, 0) - finiteOr(b.level, 0))
}

function computeLevelBaseElevationM(levelId: string | null | undefined, levels: readonly SceneNodeLike[]): number {
  if (!levelId) return 0
  const target = levels.find((l) => l.id === levelId)
  if (!target) return 0
  if (typeof target.elevation === 'number' && Number.isFinite(target.elevation)) {
    return target.elevation
  }
  const targetIdx = levels.indexOf(target)
  let y = 0
  for (let i = 0; i < targetIdx; i++) {
    const lvl = levels[i]
    y += finiteOr(lvl?.height, 3.048)
  }
  return round4(y)
}

function findSlabsOnLevel(nodes: Readonly<Record<string, SceneNodeLike>>, levelId: string): SceneNodeLike[] {
  return Object.values(nodes).filter(
    (n): n is SceneNodeLike =>
      Boolean(
        n &&
          n.type === 'slab' &&
          n.visible !== false &&
          (n.parentId === levelId || resolveNodeLevelId(n, nodes) === levelId),
      ),
  )
}

function findCeilingsOnLevel(nodes: Readonly<Record<string, SceneNodeLike>>, levelId: string): SceneNodeLike[] {
  return Object.values(nodes).filter(
    (n): n is SceneNodeLike =>
      Boolean(
        n &&
          n.type === 'ceiling' &&
          n.visible !== false &&
          Array.isArray(n.polygon) &&
          (n.parentId === levelId || resolveNodeLevelId(n, nodes) === levelId),
      ),
  )
}

function polygonPerimeterM(poly: readonly Vec2[]): number {
  if (poly.length < 2) return 0
  let sum = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    if (!a || !b) continue
    sum += Math.hypot(b[0] - a[0], b[1] - a[1])
  }
  return round4(sum)
}

function polygonBounds(poly: readonly Vec2[]): { widthM: number; lengthM: number; center: Vec2 } {
  if (poly.length === 0) return { widthM: 1.0, lengthM: 3.0, center: [0, 0] }
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY
  for (const pt of poly) {
    if (pt[0] < minX) minX = pt[0]
    if (pt[0] > maxX) maxX = pt[0]
    if (pt[1] < minZ) minZ = pt[1]
    if (pt[1] > maxZ) maxZ = pt[1]
  }
  return {
    widthM: round4(Math.max(0.5, maxX - minX)),
    lengthM: round4(Math.max(0.5, maxZ - minZ)),
    center: [round4((minX + maxX) * 0.5), round4((minZ + maxZ) * 0.5)],
  }
}

function polygonsApproxEqual(a: unknown, b: readonly Vec2[]): boolean {
  if (!Array.isArray(a) || a.length !== b.length) return false
  for (let i = 0; i < b.length; i++) {
    const pa = a[i]
    const pb = b[i]
    if (!Array.isArray(pa) || !pb) return false
    if (Math.abs(finiteOr(pa[0], 0) - pb[0]) > 0.02 || Math.abs(finiteOr(pa[1], 0) - pb[1]) > 0.02) {
      return false
    }
  }
  return true
}

function appendChildId(existingChildren: unknown, childId: string): string[] {
  const arr = Array.isArray(existingChildren)
    ? existingChildren.filter((x): x is string => typeof x === 'string')
    : []
  return arr.includes(childId) ? arr : [...arr, childId]
}

function buildResult(params: {
  ok: boolean
  tool: string
  text: string
  error?: string
  createdNodes?: SceneNodeLike[]
  updatedNodes?: NodeUpdatePatch[]
  deletedNodeIds?: string[]
  data?: Record<string, unknown>
}): AgentOperationResult {
  const createdNodes = params.createdNodes ?? []
  const updatedNodes = params.updatedNodes ?? []
  const deletedNodeIds = params.deletedNodeIds ?? []
  return {
    ok: params.ok,
    tool: params.tool,
    text: params.text,
    ...(params.error ? { error: params.error } : {}),
    createdNodes,
    updatedNodes,
    ...(deletedNodeIds.length > 0 ? { deletedNodeIds } : {}),
    changes: {
      create: createdNodes,
      update: updatedNodes,
      ...(deletedNodeIds.length > 0 ? { delete: deletedNodeIds } : {}),
    },
    ...(params.data ? { data: params.data } : {}),
  }
}

function defaultStockForConstructionStyle(
  style: StairConstructionStyle,
  sizedStock: StairStringerStock,
): StairStringerStock {
  if (style === 'mono-steel' || style === 'floating-cantilever') return 'hss-6x4x0.25'
  if (style === 'poured-concrete') return 'mc12x10.6'
  return sizedStock
}

function handleSolveAndPlace(rawNodes: Readonly<Record<string, any>>, rawArgs: any): AgentOperationResult {
  const tool = 'stairs_solve_and_place'
  const nodes = normalizeSceneNodes(rawNodes)
  const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as Record<string, unknown>

  const levels = collectSortedLevels(nodes)
  const requestedLevelId = hasOwnNode(nodes, args.levelId) ? args.levelId : undefined
  const lowerLevel = requestedLevelId ? nodes[requestedLevelId] : levels[0]
  const lowerLevelId = lowerLevel?.id ?? null

  let upperLevel: SceneNodeLike | undefined
  if (hasOwnNode(nodes, args.upperLevelId)) {
    upperLevel = nodes[args.upperLevelId]
  } else if (lowerLevel) {
    const idx = levels.findIndex((l) => l.id === lowerLevel.id)
    if (idx >= 0 && idx + 1 < levels.length) {
      upperLevel = levels[idx + 1]
    }
  }
  const upperLevelId = upperLevel?.id ?? null

  const codeEdition = pickEnum<StairCodeEdition>(args.codeEdition, STAIR_CODE_EDITIONS, 'IRC-2024')
  const limits = getStairCodeLimits(codeEdition)
  const layout = pickEnum<StairArchetype>(args.layout ?? args.archetype, STAIR_ARCHETYPES, 'straight')
  const turn: 'left' | 'right' = args.turn === 'left' ? 'left' : 'right'
  const constructionStyle = pickEnum<StairConstructionStyle>(
    args.constructionStyle,
    STAIR_CONSTRUCTION_STYLES,
    'oak-stringer',
  )
  const guardStyle = pickEnum<StairGuardStyle>(args.guardStyle, STAIR_GUARD_STYLES, 'square-picket')
  const treadSpecies = pickEnum<StairTreadSpecies>(
    args.treadSpecies,
    STAIR_TREAD_SPECIES,
    constructionStyle === 'poured-concrete'
      ? 'concrete'
      : constructionStyle === 'pt-exterior-deck'
        ? 'douglas-fir'
        : 'white-oak',
  )

  const inferredRise = finiteOr(lowerLevel?.height, 3.048)
  const totalRiseM = finiteOr(args.totalRiseM, inferredRise)
  const minLayoutSteps = layout === 'winder' ? 5 : layout === 'straight' ? 1 : 2
  if (!(totalRiseM >= minLayoutSteps * limits.minRiserM && totalRiseM > 0.3)) {
    return buildResult({
      ok: false,
      tool,
      error: `Invalid totalRiseM (${String(args.totalRiseM)}); expected > 0.3m and sufficient for '${layout}'.`,
      text: 'Failed to solve stair: `totalRiseM` is below minimum code rise for the selected layout.',
    })
  }

  const requestedWidthM = finiteOr(
    args.widthM ?? args.clearWidthM,
    Math.max(1.0668, limits.minWidthM),
  )
  const widthM = Math.max(requestedWidthM, limits.minWidthM)
  const position = parseVec3(args.position, [0, 0, 0])
  const rotation = finiteOr(args.rotation, 0)
  const name =
    typeof args.name === 'string' && args.name.trim().length > 0
      ? args.name.trim()
      : `Main ${layout.toUpperCase()} Stair`

  const hasSceneWalls = Object.values(nodes).some(
    (n) => n && n.type === 'wall' && n.visible !== false,
  )
  const hasExplicitOpenGuardArg =
    args.openGuardSide !== undefined ||
    args.railSides !== undefined ||
    args.railSide !== undefined
  const hasExplicitWallHandrailArg = args.wallHandrailSide !== undefined
  const prelimOpenGuardSide = pickEnum<RailSideMode>(
    args.openGuardSide ?? args.railSides ?? args.railSide,
    RAIL_SIDE_MODES,
    constructionStyle === 'floating-cantilever' ? 'right' : 'both',
  )

  const { levelWorldY } = buildSceneLevelElevations(nodes)
  const lowerY = lowerLevelId
    ? (levelWorldY.get(lowerLevelId) ?? computeLevelBaseElevationM(lowerLevelId, levels))
    : 0

  const plan = solveStairGeometry({
    name,
    layout,
    turn,
    totalRiseM,
    widthM,
    position,
    rotation,
    baseElevationY: lowerY,
    railingMode: prelimOpenGuardSide,
    codeEdition,
  })

  const wallMap = hasSceneWalls
    ? computeStairWallBackingMap(
        {
          ...plan.stair,
          parentId: lowerLevelId,
          levelId: lowerLevelId,
        },
        plan.segments,
        nodes,
        { fallbackBaseY: lowerY },
      )
    : null

  const openGuardSide: RailSideMode = hasExplicitOpenGuardArg
    ? prelimOpenGuardSide
    : wallMap?.anyWallDetected
      ? wallMap.inferredOpenGuardSide
      : prelimOpenGuardSide
  const wallHandrailSide: RailSideMode = hasExplicitWallHandrailArg
    ? pickEnum<RailSideMode>(args.wallHandrailSide, RAIL_SIDE_MODES, 'none')
    : wallMap?.anyWallDetected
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

  const usedIds = new Set<string>()
  const stairId = makeUniqueId('stair', nodes, usedIds)
  const createdNodes: SceneNodeLike[] = []
  const updatedNodes: NodeUpdatePatch[] = []
  const childPatchesByLevel = new Map<string, string[]>()

  const pushLevelChild = (lvlId: string | null | undefined, childId: string) => {
    if (!lvlId || !hasOwnNode(nodes, lvlId)) return
    const prev = childPatchesByLevel.get(lvlId) ?? appendChildId(nodes[lvlId]?.children, childId)
    childPatchesByLevel.set(lvlId, prev.includes(childId) ? prev : [...prev, childId])
  }

  const segIds: string[] = []
  const flightSpecs: Array<{ lengthM: number; heightM: number }> = []
  for (const seg of plan.segments) {
    const segId = makeUniqueId('sseg', nodes, usedIds)
    segIds.push(segId)
    const segRecord = seg as unknown as Record<string, unknown>
    if (segRecord.segmentType !== 'landing' && finiteOr(segRecord.height, 0) > 0) {
      flightSpecs.push({
        lengthM: Math.max(0.3, finiteOr(segRecord.length, 1.0)),
        heightM: Math.max(0.1, finiteOr(segRecord.height, totalRiseM)),
      })
    }
    createdNodes.push({
      ...segRecord,
      id: segId,
      type: 'stair-segment',
      parentId: stairId,
      levelId: lowerLevelId,
    })
  }

  const preferredStock =
    typeof args.stringerStock === 'string' &&
    (STAIR_STRINGER_STOCKS as readonly string[]).includes(args.stringerStock)
      ? (args.stringerStock as StairStringerStock)
      : undefined
  const sizing = sizeStairStringersAndTrimmers({
    stairId,
    widthM: plan.widthM,
    stepRiseM: plan.stepRiseM,
    treadDepthM: plan.treadDepthM,
    flights: flightSpecs.length > 0 ? flightSpecs : [{ lengthM: Math.max(2.4, totalRiseM * 1.25), heightM: totalRiseM }],
    ...(preferredStock ? { preferredStock } : {}),
  })
  const stringerStock = preferredStock ?? defaultStockForConstructionStyle(constructionStyle, sizing.stringerStock)

  const stairBase = plan.stair as unknown as Record<string, unknown>
  const stairNode: SceneNodeLike = {
    ...stairBase,
    id: stairId,
    type: 'stair',
    name,
    parentId: lowerLevelId,
    levelId: lowerLevelId,
    upperLevelId,
    layout: plan.layout,
    turn,
    codeEdition,
    constructionStyle,
    guardStyle,
    treadSpecies,
    stringerStock,
    railingMode: openGuardSide,
    children: segIds,
  }
  createdNodes.unshift(stairNode)
  pushLevelChild(lowerLevelId, stairId)

  const underStairSoffit = pickEnum<UnderStairSoffitKind>(
    args.underStairSoffit ?? args.soffitKind,
    UNDER_STAIR_SOFFIT_KINDS,
    constructionStyle === 'poured-concrete' || constructionStyle === 'pt-exterior-deck'
      ? 'none'
      : codeEdition === 'IBC-2024'
        ? 'type-x-gypsum'
        : 'half-inch-gypsum',
  )
  const handrailHeightM = round4((limits.minHandrailHeightM + limits.maxHandrailHeightM) * 0.5)
  const assemblyId = makeUniqueId('stairs_asm', nodes, usedIds)
  const assemblyNode: SceneNodeLike = {
    id: assemblyId,
    type: 'stairs:assembly',
    name: `${name} — Millwork & Carriage Assembly`,
    parentId: lowerLevelId,
    levelId: lowerLevelId,
    targetStairId: stairId,
    stairId,
    upperLevelId,
    archetype: plan.layout,
    layout: plan.layout,
    constructionStyle,
    guardStyle,
    treadSpecies,
    stringerStock,
    stringerCount: sizing.stringerCount,
    effectiveThroatIn: sizing.effectiveThroatIn,
    throatPass: sizing.throatPass,
    underStairSoffit,
    hasStringerFireblocking:
      stringerStock === '2x12' || stringerStock === '2x10' || stringerStock === 'lvl-1.75x11.875',
    openGuardSide,
    wallHandrailSide,
    hasWallHandrail:
      wallHandrailSide !== 'none' || Boolean(wallMap && wallMap.wallHandrailLinearM > 0.05),
    railSide: openGuardSide,
    handrailHeightM,
    guardHeightM: limits.minGuardHeightM,
    closedRisers: constructionStyle !== 'mono-steel' && constructionStyle !== 'floating-cantilever',
    openRisers: constructionStyle === 'mono-steel' || constructionStyle === 'floating-cantilever',
    codeEdition,
    totalRiseM: round4(totalRiseM),
    widthM: round4(plan.widthM),
    stepRiseM: round4(plan.stepRiseM),
    treadDepthM: round4(plan.treadDepthM),
    position,
    rotation,
    visible: true,
  }
  createdNodes.push(assemblyNode)
  pushLevelChild(lowerLevelId, assemblyId)

  const shouldCutOpening = args.cutHeadroomOpening !== false
  const shouldCreateTrimmer =
    args.includeTrimmerHeader !== false && args.frameOpening !== false
  let openingPolygon: Vec2[] | null = null
  let trimmerHeaderId: string | null = null

  if (shouldCutOpening) {
    const upperY = upperLevelId
      ? (levelWorldY.get(upperLevelId) ?? computeLevelBaseElevationM(upperLevelId, levels))
      : lowerY + position[1] + totalRiseM
    const upperSlabs = upperLevelId ? findSlabsOnLevel(nodes, upperLevelId) : []
    const lowerCeilings = lowerLevelId ? findCeilingsOnLevel(nodes, lowerLevelId) : []
    const prelimSlabThicknessM = finiteOr(upperSlabs[0]?.thickness, 0.28)
    const worldUpperY = upperY > lowerY + 0.2 ? upperY : lowerY + position[1] + totalRiseM

    const opening = computeStairwellOpening(plan, {
      upperLevelY: worldUpperY,
      slabThicknessM: prelimSlabThicknessM,
      minHeadroomM: limits.minHeadroomM,
    })

    if (opening && Array.isArray(opening.polygon) && opening.polygon.length >= 3) {
      openingPolygon = opening.polygon.map((pt) => [round4(pt[0]), round4(pt[1])] as Vec2)
    } else {
      const halfW = plan.widthM * 0.5
      openingPolygon = [
        [round4(position[0] - halfW), round4(position[2])],
        [round4(position[0] + halfW), round4(position[2])],
        [round4(position[0] + halfW), round4(position[2] + Math.max(2.4, plan.widthM * 2.2))],
        [round4(position[0] - halfW), round4(position[2] + Math.max(2.4, plan.widthM * 2.2))],
      ]
    }

    let matchedSlab: SceneNodeLike | undefined = upperSlabs[0]
    let slabThicknessM = prelimSlabThicknessM
    if (openingPolygon) {
      const bounds = polygonBounds(openingPolygon)
      matchedSlab =
        upperSlabs.find(
          (s) =>
            Array.isArray(s.polygon) &&
            pointInPolygon2D(bounds.center[0], bounds.center[1], s.polygon as Vec2[], 0.05),
        ) ?? upperSlabs[0]
      slabThicknessM = finiteOr(matchedSlab?.thickness, 0.28)
      for (const surf of [...upperSlabs, ...lowerCeilings]) {
        const poly = Array.isArray(surf.polygon) ? (surf.polygon as Vec2[]) : null
        if (poly && !pointInPolygon2D(bounds.center[0], bounds.center[1], poly, 0.05)) {
          continue
        }
        const existingHoles = Array.isArray(surf.holes) ? [...(surf.holes as unknown[])] : []
        if (!existingHoles.some((h) => polygonsApproxEqual(h, openingPolygon!))) {
          existingHoles.push(openingPolygon)
          updatedNodes.push({
            id: surf.id,
            patch: { holes: existingHoles },
          })
        }
      }
    }

    if (openingPolygon && shouldCreateTrimmer) {
      const bounds = polygonBounds(openingPolygon)
      const headerParentId = upperLevelId ?? lowerLevelId
      trimmerHeaderId = makeUniqueId('stairs_hdr', nodes, usedIds)
      const trimmerNode: SceneNodeLike = {
        id: trimmerHeaderId,
        type: 'stairs:trimmer-header',
        name: `${name} — Doubled LVL Stairwell Trimmer & Header`,
        parentId: headerParentId,
        levelId: headerParentId,
        stairId,
        slabId: matchedSlab?.id ?? null,
        openingPolygon,
        elevationY: headerParentId === lowerLevelId && !upperLevelId ? round4(totalRiseM) : 0,
        slabThicknessM,
        trimmerDesignation: sizing.trimmerDesignation,
        headerDesignation: sizing.headerDesignation,
        stringerCount: sizing.stringerCount,
        headerHangerSku: sizing.headerHangerSku,
        hangerSku: sizing.headerHangerSku,
        stringerConnectorSku: sizing.stringerConnectorSku,
        firestopTopBottom: true,
        perimeterM: polygonPerimeterM(openingPolygon),
        widthM: bounds.widthM,
        lengthM: bounds.lengthM,
        position: [0, 0, 0],
        visible: true,
      }
      createdNodes.push(trimmerNode)
      pushLevelChild(headerParentId, trimmerHeaderId)
    }
  }

  for (const [lvlId, children] of childPatchesByLevel.entries()) {
    updatedNodes.push({
      id: lvlId,
      patch: { children },
    })
  }

  return buildResult({
    ok: true,
    tool,
    text: `Solved and placed ${codeEdition} ${plan.layout} stair "${name}" (${stairId}): rise=${round2(plan.stepRiseIn)}" / tread=${round2(plan.treadDepthIn)}" / width=${round2(plan.widthM)}m (${createdNodes.length} nodes created).`,
    createdNodes,
    updatedNodes,
    data: {
      stairId,
      segmentIds: segIds,
      assemblyId,
      trimmerHeaderId,
      openingPolygon,
      archetype: plan.layout,
      totalSteps: plan.totalSteps,
      totalRisers: plan.totalSteps,
      stepRiseIn: round2(plan.stepRiseIn),
      riserHeightIn: round2(plan.stepRiseIn),
      treadDepthIn: round2(plan.treadDepthIn),
      widthM: round4(plan.widthM),
      stringerStock,
      stringerCount: sizing.stringerCount,
      effectiveThroatIn: round2(sizing.effectiveThroatIn),
    },
  })
}

function handleAutopopulateScene(rawNodes: Readonly<Record<string, any>>, rawArgs: any): AgentOperationResult {
  const tool = 'stairs_autopopulate_scene'
  const nodes = normalizeSceneNodes(rawNodes)
  const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as Record<string, unknown>

  const codeEdition = pickEnum<StairCodeEdition>(args.codeEdition, STAIR_CODE_EDITIONS, 'IRC-2024')
  const constructionStyle = pickEnum<StairConstructionStyle>(
    args.constructionStyle,
    STAIR_CONSTRUCTION_STYLES,
    'oak-stringer',
  )
  const guardStyle = pickEnum<StairGuardStyle>(args.guardStyle, STAIR_GUARD_STYLES, 'square-picket')
  const treadSpecies = pickEnum<StairTreadSpecies>(
    args.treadSpecies,
    STAIR_TREAD_SPECIES,
    constructionStyle === 'poured-concrete' ? 'concrete' : 'white-oak',
  )
  const underStairSoffit = pickEnum<UnderStairSoffitKind>(
    args.underStairSoffit,
    UNDER_STAIR_SOFFIT_KINDS,
    constructionStyle === 'poured-concrete' || constructionStyle === 'pt-exterior-deck'
      ? 'none'
      : codeEdition === 'IBC-2024'
        ? 'type-x-gypsum'
        : 'half-inch-gypsum',
  )
  const cutUpperSlabOpenings = (args.cutUpperSlabOpenings ?? args.cutHeadroomOpenings) !== false
  const includeGalleryGuard = args.includeGalleryGuard !== false

  const workingNodes: Record<string, SceneNodeLike> = { ...nodes }
  const createdById = new Map<string, SceneNodeLike>()
  const mergedUpdatesById = new Map<string, Record<string, unknown>>()

  const recordCreate = (node: SceneNodeLike) => {
    workingNodes[node.id] = node
    createdById.set(node.id, node)
  }

  const recordUpdate = (u: NodeUpdatePatch) => {
    const existingWorking = getOwnNode(workingNodes, u.id) ?? ({ id: u.id, type: 'unknown' } as SceneNodeLike)
    const nextNode: SceneNodeLike = { ...existingWorking, ...u.patch }
    workingNodes[u.id] = nextNode
    if (createdById.has(u.id)) {
      createdById.set(u.id, nextNode)
    } else {
      mergedUpdatesById.set(u.id, {
        ...(mergedUpdatesById.get(u.id) ?? {}),
        ...u.patch,
      })
    }
  }

  const existingStairs = Object.values(workingNodes).filter(
    (n) => n && n.type === 'stair' && n.visible !== false,
  )
  const levels = collectSortedLevels(workingNodes)

  if (existingStairs.length === 0 && levels.length >= 2) {
    for (let i = 0; i < levels.length - 1; i++) {
      const lower = levels[i]!
      const upper = levels[i + 1]!
      const riseM = finiteOr(lower.height, 3.048)
      const solved = handleSolveAndPlace(workingNodes, {
        levelId: lower.id,
        upperLevelId: upper.id,
        name: `Level ${i + 1} to ${i + 2} Stair`,
        layout: args.layout ?? 'u-turn',
        totalRiseM: riseM,
        constructionStyle,
        guardStyle,
        treadSpecies,
        underStairSoffit,
        codeEdition,
        cutHeadroomOpening: cutUpperSlabOpenings,
      })
      if (solved.ok) {
        for (const c of solved.createdNodes ?? []) {
          recordCreate(c)
        }
        for (const u of solved.updatedNodes ?? []) {
          recordUpdate(u)
        }
      }
    }
  }

  const pop = autopopulateStairsScene(workingNodes, {
    constructionStyle,
    guardStyle,
    treadSpecies,
    underStairSoffit,
    codeEdition,
    cutUpperSlabOpenings,
    includeGalleryGuard,
  })

  for (const c of pop.createdNodes ?? []) {
    recordCreate(c as SceneNodeLike)
  }
  for (const u of pop.updatedNodes ?? []) {
    recordUpdate({ id: u.id, patch: u.patch as Record<string, unknown> })
  }

  const createdNodes = [...createdById.values()]
  const updatedNodes: NodeUpdatePatch[] = [...mergedUpdatesById.entries()].map(([id, patch]) => ({
    id,
    patch,
  }))
  const audit = auditSceneStairs({ nodes: workingNodes }, { codeEdition })

  return buildResult({
    ok: true,
    tool,
    text: `Autopopulated scene stairs (${createdNodes.length} created, ${updatedNodes.length} updated). Post-populate IRC/IBC audit: ${audit.errorCount} errors, ${audit.findings.length} total findings.`,
    createdNodes,
    updatedNodes,
    data: {
      createdCount: createdNodes.length,
      updatedCount: updatedNodes.length,
      auditErrorCount: audit.errorCount,
      auditFindingCount: audit.findings.length,
    },
  })
}

function handleCutHeadroomOpening(rawNodes: Readonly<Record<string, any>>, rawArgs: any): AgentOperationResult {
  const tool = 'stairs_cut_headroom_opening'
  const nodes = normalizeSceneNodes(rawNodes)
  const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as Record<string, unknown>

  const stairId = typeof args.stairId === 'string' ? args.stairId : ''
  const stairNode = getOwnNode(nodes, stairId)
  if (!stairNode || stairNode.type !== 'stair') {
    return buildResult({
      ok: false,
      tool,
      error: `Stair node "${stairId}" not found.`,
      text: `Cannot cut headroom opening: stair node "${stairId}" does not exist.`,
    })
  }

  const levels = collectSortedLevels(nodes)
  const { levelWorldY } = buildSceneLevelElevations(nodes)
  const lowerLevelId = resolveNodeLevelId(stairNode, nodes)
  let upperLevelId = hasOwnNode(nodes, args.upperLevelId)
    ? args.upperLevelId
    : hasOwnNode(nodes, stairNode.upperLevelId)
      ? stairNode.upperLevelId
      : null

  if (!upperLevelId && lowerLevelId) {
    const idx = levels.findIndex((l) => l.id === lowerLevelId)
    if (idx >= 0 && idx + 1 < levels.length) {
      upperLevelId = levels[idx + 1]!.id
    }
  }

  const explicitSlabCandidate = getOwnNode(nodes, args.slabId)
  const explicitSlab = explicitSlabCandidate?.type === 'slab' ? explicitSlabCandidate : undefined
  const candidateSlabs = explicitSlab
    ? [explicitSlab]
    : upperLevelId
      ? findSlabsOnLevel(nodes, upperLevelId)
      : []
  const targetSlab = candidateSlabs[0]
  if (!targetSlab) {
    return buildResult({
      ok: false,
      tool,
      error: 'No upper-level slab found to cut stairwell headroom opening.',
      text: `Cannot cut headroom opening for stair "${stairId}": no upper-level slab found.`,
    })
  }

  const segments = collectOrderedStairSegments(stairNode, nodes) as SceneNodeLike[]
  const lowerLevel = lowerLevelId ? getOwnNode(nodes, lowerLevelId) : undefined
  const lowerY = lowerLevelId
    ? (levelWorldY.get(lowerLevelId) ?? computeLevelBaseElevationM(lowerLevelId, levels))
    : 0
  const totalRiseFromSegs = segments.reduce(
    (acc, s) => acc + (s.segmentType === 'landing' ? 0 : Math.max(0, finiteOr(s.height, 0))),
    0,
  )
  const totalRiseM =
    totalRiseFromSegs > 0.2
      ? totalRiseFromSegs
      : finiteOr(
          stairNode.totalRise ?? stairNode.totalRiseM,
          finiteOr(lowerLevel?.height, 3.048),
        )

  const defaultUpperY = upperLevelId
    ? (levelWorldY.get(upperLevelId) ?? computeLevelBaseElevationM(upperLevelId, levels))
    : lowerY + totalRiseM
  const upperLevelY = finiteOr(
    args.upperLevelY,
    defaultUpperY > lowerY + 0.2 ? defaultUpperY : lowerY + totalRiseM,
  )
  const slabThicknessM = finiteOr(args.slabThicknessM, finiteOr(targetSlab.thickness, 0.28))
  const marginM = Math.max(0, Math.min(0.5, finiteOr(args.marginM, 0.02)))
  const codeEdition = pickEnum<StairCodeEdition>(stairNode.codeEdition, STAIR_CODE_EDITIONS, 'IRC-2024')
  const limits = getStairCodeLimits(codeEdition)

  let worldSegments
  if (segments.length > 0) {
    worldSegments = computeWorldSegmentFootprints(stairNode, segments, lowerY)
  } else {
    const plan = solveStairGeometry({
      name: typeof stairNode.name === 'string' ? stairNode.name : 'Stair',
      layout: pickEnum<StairArchetype>(stairNode.layout, STAIR_ARCHETYPES, 'straight'),
      turn: stairNode.turn === 'left' ? 'left' : 'right',
      totalRiseM,
      widthM: finiteOr(stairNode.width ?? stairNode.widthM, 1.0668),
      position: parseVec3(stairNode.position, [0, 0, 0]),
      rotation: finiteOr(stairNode.rotation, 0),
      baseElevationY: lowerY,
      codeEdition,
    })
    worldSegments = plan.worldSegments
  }

  const computed = computeStairwellOpening(
    { worldSegments },
    { upperLevelY, slabThicknessM, marginM, minHeadroomM: limits.minHeadroomM },
  )
  if (!computed || !Array.isArray(computed.polygon) || computed.polygon.length < 3) {
    return buildResult({
      ok: false,
      tool,
      error: 'Unable to compute a valid stairwell headroom opening polygon.',
      text: `Failed to compute stairwell headroom opening for "${stairId}".`,
    })
  }

  const openingPolygon: Vec2[] = computed.polygon.map((p) => [round4(p[0]), round4(p[1])])
  const bounds = polygonBounds(openingPolygon)
  const matchedSlab =
    explicitSlab ??
    candidateSlabs.find(
      (s) =>
        Array.isArray(s.polygon) &&
        pointInPolygon2D(bounds.center[0], bounds.center[1], s.polygon as Vec2[], 0.05),
    ) ??
    targetSlab
  const createdNodes: SceneNodeLike[] = []
  const updatedNodes: NodeUpdatePatch[] = []

  const lowerCeilings = lowerLevelId ? findCeilingsOnLevel(nodes, lowerLevelId) : []
  for (const surf of [...candidateSlabs, ...lowerCeilings]) {
    const poly = Array.isArray(surf.polygon) ? (surf.polygon as Vec2[]) : null
    if (
      surf !== explicitSlab &&
      poly &&
      !pointInPolygon2D(bounds.center[0], bounds.center[1], poly, 0.05)
    ) {
      continue
    }
    const existingHoles = Array.isArray(surf.holes) ? [...(surf.holes as unknown[])] : []
    if (!existingHoles.some((h) => polygonsApproxEqual(h, openingPolygon))) {
      existingHoles.push(openingPolygon)
      updatedNodes.push({
        id: surf.id,
        patch: { holes: existingHoles },
      })
    }
  }

  const shouldIncludeTrimmer =
    (args.includeTrimmerHeader ?? args.createTrimmerHeader) !== false
  let trimmerHeaderId: string | null = null
  if (shouldIncludeTrimmer) {
    const flightSegs = worldSegments.filter((s) => s.segmentType !== 'landing')
    const sizing = sizeStairStringersAndTrimmers({
      stairId,
      widthM:
        worldSegments.length > 0
          ? Math.min(...worldSegments.map((s) => s.width))
          : finiteOr(stairNode.width ?? stairNode.widthM, 1.0668),
      stepRiseM:
        flightSegs.length > 0 ? Math.max(...flightSegs.map((s) => s.stepRiseM)) : 0.185,
      treadDepthM:
        flightSegs.length > 0 ? Math.min(...flightSegs.map((s) => s.stepRunM)) : 0.2667,
      flights: flightSegs.map((f) => ({ lengthM: f.length, heightM: f.height })),
    })
    const existingTrimmer = Object.values(nodes).find(
      (n) => n && n.type === 'stairs:trimmer-header' && n.stairId === stairId && n.visible !== false,
    )
    const perimeterM = polygonPerimeterM(openingPolygon)
    if (existingTrimmer) {
      trimmerHeaderId = existingTrimmer.id
      updatedNodes.push({
        id: existingTrimmer.id,
        patch: {
          slabId: matchedSlab.id,
          openingPolygon,
          elevationY: 0,
          position: [0, 0, 0],
          perimeterM,
          widthM: bounds.widthM,
          lengthM: bounds.lengthM,
          slabThicknessM,
          trimmerDesignation: sizing.trimmerDesignation,
          headerDesignation: sizing.headerDesignation,
          stringerCount: sizing.stringerCount,
          headerHangerSku: sizing.headerHangerSku,
          hangerSku: sizing.headerHangerSku,
          stringerConnectorSku: sizing.stringerConnectorSku,
        },
      })
    } else {
      const usedIds = new Set<string>()
      trimmerHeaderId = makeUniqueId('stairs_hdr', nodes, usedIds)
      const parentLevelId = upperLevelId ?? resolveNodeLevelId(matchedSlab, nodes) ?? lowerLevelId
      createdNodes.push({
        id: trimmerHeaderId,
        type: 'stairs:trimmer-header',
        name: `${stairNode.name ?? stairId} — Doubled LVL Stairwell Trimmer & Header`,
        parentId: parentLevelId,
        levelId: parentLevelId,
        stairId,
        slabId: matchedSlab.id,
        openingPolygon,
        elevationY: 0,
        slabThicknessM,
        trimmerDesignation: sizing.trimmerDesignation,
        headerDesignation: sizing.headerDesignation,
        stringerCount: sizing.stringerCount,
        headerHangerSku: sizing.headerHangerSku,
        hangerSku: sizing.headerHangerSku,
        stringerConnectorSku: sizing.stringerConnectorSku,
        firestopTopBottom: true,
        perimeterM,
        widthM: bounds.widthM,
        lengthM: bounds.lengthM,
        position: [0, 0, 0],
        visible: true,
      })
      if (parentLevelId && hasOwnNode(nodes, parentLevelId)) {
        updatedNodes.push({
          id: parentLevelId,
          patch: { children: appendChildId(nodes[parentLevelId]?.children, trimmerHeaderId) },
        })
      }
    }
  }

  return buildResult({
    ok: true,
    tool,
    text: `Cut 6'-8" headroom stairwell opening in slab "${matchedSlab.id}" (${openingPolygon.length} vertices)${trimmerHeaderId ? ` with doubled LVL trimmer/header "${trimmerHeaderId}"` : ''}.`,
    createdNodes,
    updatedNodes,
    data: {
      stairId,
      slabId: matchedSlab.id,
      trimmerHeaderId,
      openingPolygon,
    },
  })
}

function handlePlaceBalconyGuard(rawNodes: Readonly<Record<string, any>>, rawArgs: any): AgentOperationResult {
  const tool = 'stairs_place_balcony_guard'
  const nodes = normalizeSceneNodes(rawNodes)
  const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as Record<string, unknown>

  const levels = collectSortedLevels(nodes)
  const explicitLevelId = typeof args.levelId === 'string' && args.levelId.length > 0 ? args.levelId : null
  if (explicitLevelId && !hasOwnNode(nodes, explicitLevelId)) {
    return buildResult({
      ok: false,
      tool,
      error: `Target level "${explicitLevelId}" not found.`,
      text: `Cannot place balcony guardrail: level "${explicitLevelId}" does not exist.`,
    })
  }

  let resolvedLevelId: string | null = explicitLevelId
  const linkedStair = getOwnNode(nodes, args.stairId)
  if (!resolvedLevelId && linkedStair) {
    if (hasOwnNode(nodes, linkedStair.upperLevelId)) {
      resolvedLevelId = linkedStair.upperLevelId
    } else {
      const stairLvlId = resolveNodeLevelId(linkedStair, nodes)
      if (stairLvlId) {
        const idx = levels.findIndex((l) => l.id === stairLvlId)
        resolvedLevelId = idx >= 0 && idx + 1 < levels.length ? levels[idx + 1]!.id : stairLvlId
      }
    }
  }
  if (!resolvedLevelId && levels.length > 0) {
    resolvedLevelId = (levels.at(-1) ?? levels[0])!.id
  }

  const points = parseVec2List(args.points)
  if (points.length < 2) {
    return buildResult({
      ok: false,
      tool,
      error: 'At least 2 [x, z] points are required to place a guardrail run.',
      text: 'Cannot place balcony guardrail: provide at least 2 `[x, z]` coordinates.',
    })
  }

  let runLengthM = 0
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!
    const b = points[i + 1]!
    runLengthM += Math.hypot(b[0] - a[0], b[1] - a[1])
  }
  if (!(runLengthM > 0.05)) {
    return buildResult({
      ok: false,
      tool,
      error: 'Guardrail run length must exceed 0.05m.',
      text: 'Cannot place zero-length balcony guardrail.',
    })
  }

  const codeEdition = pickEnum<StairCodeEdition>(args.codeEdition, STAIR_CODE_EDITIONS, 'IRC-2024')
  const limits = getStairCodeLimits(codeEdition)
  const guardStyle = pickEnum<StairGuardStyle>(args.guardStyle, STAIR_GUARD_STYLES, 'square-picket')
  const treadSpecies = pickEnum<StairTreadSpecies>(args.treadSpecies, STAIR_TREAD_SPECIES, 'white-oak')
  const elevationY = round4(finiteOr(args.elevationY, 0))
  const spec = GUARD_STYLE_CATALOG[guardStyle]
  const heightM = round4(Math.max(finiteOr(args.heightM, limits.minGuardHeightM), limits.minGuardHeightM))
  const hasToeKick = Boolean(args.hasToeKick)
  const stairId =
    typeof args.stairId === 'string' && args.stairId.length > 0 ? args.stairId : undefined

  const usedIds = new Set<string>()
  const guardId = makeUniqueId('stairs_grd', nodes, usedIds)
  const name =
    typeof args.name === 'string' && args.name.trim().length > 0
      ? args.name.trim()
      : `${spec.style} Open-Edge Guardrail`

  const guardNode: SceneNodeLike = {
    id: guardId,
    type: 'stairs:guardrail',
    name,
    parentId: resolvedLevelId,
    levelId: resolvedLevelId,
    ...(stairId ? { stairId } : {}),
    points,
    elevationY,
    lengthM: round4(runLengthM),
    guardStyle,
    treadSpecies,
    heightM,
    maxOpeningM: round4(limits.maxGuardOpeningM * 0.92),
    hasToeKick,
    newelCount: Math.max(2, points.length + Math.floor(runLengthM / 2.4)),
    sku: spec.sku,
    codeEdition,
    position: [0, 0, 0],
    visible: true,
  }

  const updatedNodes: NodeUpdatePatch[] =
    resolvedLevelId && hasOwnNode(nodes, resolvedLevelId)
      ? [
          {
            id: resolvedLevelId,
            patch: { children: appendChildId(nodes[resolvedLevelId]?.children, guardId) },
          },
        ]
      : []

  return buildResult({
    ok: true,
    tool,
    text: `Placed ${codeEdition} "${guardStyle}" balcony guardrail "${guardId}" (${round2(runLengthM)}m run, height ${round2(heightM)}m)${resolvedLevelId ? ` on level "${resolvedLevelId}"` : ''}.`,
    createdNodes: [guardNode],
    updatedNodes,
    data: {
      guardId,
      levelId: resolvedLevelId,
      ...(stairId ? { stairId } : {}),
      elevationY,
      lengthM: round4(runLengthM),
      heightM,
      guardStyle,
      treadSpecies,
      sku: spec.sku,
    },
  })
}

function handleConfigureAssembly(rawNodes: Readonly<Record<string, any>>, rawArgs: any): AgentOperationResult {
  const tool = 'stairs_configure_assembly'
  const nodes = normalizeSceneNodes(rawNodes)
  const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as Record<string, unknown>

  const targetId = typeof args.stairId === 'string' ? args.stairId : ''
  const targetNode = getOwnNode(nodes, targetId)
  if (!targetNode || (targetNode.type !== 'stair' && targetNode.type !== 'stairs:assembly')) {
    return buildResult({
      ok: false,
      tool,
      error: `Stair or stairs:assembly node "${targetId}" not found.`,
      text: `Cannot configure stair assembly: node "${targetId}" is not a valid \`stair\` or \`stairs:assembly\`.`,
    })
  }

  const linkedStairId = targetNode.targetStairId ?? targetNode.stairId
  const stairNode =
    targetNode.type === 'stair'
      ? targetNode
      : getOwnNode(nodes, linkedStairId) ?? targetNode

  const existingAssembly =
    targetNode.type === 'stairs:assembly'
      ? targetNode
      : Object.values(nodes).find(
          (n) =>
            n &&
            n.type === 'stairs:assembly' &&
            (n.targetStairId === stairNode.id || n.stairId === stairNode.id) &&
            n.visible !== false,
        )

  const baseSource = existingAssembly ?? stairNode
  const codeEdition = pickEnum<StairCodeEdition>(
    args.codeEdition ?? baseSource.codeEdition,
    STAIR_CODE_EDITIONS,
    'IRC-2024',
  )
  const limits = getStairCodeLimits(codeEdition)
  const constructionStyle = pickEnum<StairConstructionStyle>(
    args.constructionStyle ?? baseSource.constructionStyle,
    STAIR_CONSTRUCTION_STYLES,
    'oak-stringer',
  )
  const guardStyle = pickEnum<StairGuardStyle>(
    args.guardStyle ?? baseSource.guardStyle,
    STAIR_GUARD_STYLES,
    'square-picket',
  )
  const treadSpecies = pickEnum<StairTreadSpecies>(
    args.treadSpecies ?? baseSource.treadSpecies,
    STAIR_TREAD_SPECIES,
    constructionStyle === 'poured-concrete' ? 'concrete' : 'white-oak',
  )
  const underStairSoffit = pickEnum<UnderStairSoffitKind>(
    args.underStairSoffit ?? baseSource.underStairSoffit,
    UNDER_STAIR_SOFFIT_KINDS,
    constructionStyle === 'poured-concrete' || constructionStyle === 'pt-exterior-deck'
      ? 'none'
      : codeEdition === 'IBC-2024'
        ? 'type-x-gypsum'
        : 'half-inch-gypsum',
  )
  const openGuardSide = pickEnum<RailSideMode>(
    args.openGuardSide ?? args.railSide ?? baseSource.openGuardSide ?? baseSource.railSide,
    RAIL_SIDE_MODES,
    constructionStyle === 'poured-concrete' ? 'none' : 'right',
  )
  const wallHandrailSide = pickEnum<RailSideMode>(
    args.wallHandrailSide ?? baseSource.wallHandrailSide,
    RAIL_SIDE_MODES,
    openGuardSide === 'both' ? 'none' : openGuardSide === 'left' ? 'right' : 'left',
  )

  const preferredStock =
    typeof args.stringerStock === 'string' &&
    (STAIR_STRINGER_STOCKS as readonly string[]).includes(args.stringerStock)
      ? (args.stringerStock as StairStringerStock)
      : undefined

  const orderedSegs =
    stairNode.type === 'stair' ? collectOrderedStairSegments(stairNode, nodes) : []
  const worldSegs =
    orderedSegs.length > 0 ? computeWorldSegmentFootprints(stairNode, orderedSegs, 0) : []
  const flightSegs = worldSegs.filter((s) => s.segmentType !== 'landing')

  const widthM =
    worldSegs.length > 0
      ? Math.min(...worldSegs.map((s) => s.width))
      : finiteOr(stairNode.width ?? stairNode.widthM ?? baseSource.widthM, 1.0668)
  const stepRiseM =
    flightSegs.length > 0
      ? Math.max(...flightSegs.map((s) => s.stepRiseM))
      : finiteOr(baseSource.stepRiseM, 0.185)
  const treadDepthM =
    flightSegs.length > 0
      ? Math.min(...flightSegs.map((s) => s.stepRunM))
      : finiteOr(baseSource.treadDepthM, 0.2667)
  const flightsForSizing =
    flightSegs.length > 0
      ? flightSegs.map((f) => ({ lengthM: f.length, heightM: f.height }))
      : [
          {
            lengthM: Math.max(2.4, finiteOr(baseSource.totalRiseM ?? stairNode.totalRise, 2.7432) * 1.15),
            heightM: finiteOr(baseSource.totalRiseM ?? stairNode.totalRise, 2.7432),
          },
        ]

  const sizing = sizeStairStringersAndTrimmers({
    stairId: stairNode.id,
    widthM,
    stepRiseM,
    treadDepthM,
    flights: flightsForSizing,
    ...(preferredStock ? { preferredStock } : {}),
  })
  const stringerStock = preferredStock ?? defaultStockForConstructionStyle(constructionStyle, sizing.stringerStock)

  const handrailHeightM = round4(
    Math.min(
      limits.maxHandrailHeightM,
      Math.max(
        limits.minHandrailHeightM,
        finiteOr(args.handrailHeightM ?? baseSource.handrailHeightM, (limits.minHandrailHeightM + limits.maxHandrailHeightM) * 0.5),
      ),
    ),
  )
  const guardHeightM = round4(
    Math.max(limits.minGuardHeightM, finiteOr(args.guardHeightM ?? baseSource.guardHeightM, limits.minGuardHeightM)),
  )
  const openRisers =
    typeof args.openRisers === 'boolean'
      ? args.openRisers
      : Boolean(baseSource.openRisers ?? (constructionStyle === 'mono-steel' || constructionStyle === 'floating-cantilever'))

  const sharedPatch: Record<string, unknown> = {
    targetStairId: stairNode.id,
    stairId: stairNode.id,
    constructionStyle,
    guardStyle,
    treadSpecies,
    stringerStock,
    stringerCount: sizing.stringerCount,
    effectiveThroatIn: sizing.effectiveThroatIn,
    throatPass: sizing.throatPass,
    underStairSoffit,
    openGuardSide,
    wallHandrailSide,
    hasWallHandrail: wallHandrailSide !== 'none',
    railSide: openGuardSide,
    handrailHeightM,
    guardHeightM,
    closedRisers: !openRisers,
    openRisers,
    codeEdition,
  }

  const createdNodes: SceneNodeLike[] = []
  const updatedNodes: NodeUpdatePatch[] = []

  if (stairNode.type === 'stair') {
    updatedNodes.push({
      id: stairNode.id,
      patch: {
        railingMode: openGuardSide,
        constructionStyle,
        guardStyle,
        treadSpecies,
        stringerStock,
        codeEdition,
      },
    })
  }

  let assemblyId: string
  if (existingAssembly) {
    assemblyId = existingAssembly.id
    updatedNodes.push({
      id: existingAssembly.id,
      patch: sharedPatch,
    })
  } else {
    const usedIds = new Set<string>()
    assemblyId = makeUniqueId('stairs_asm', nodes, usedIds)
    const levelId = resolveNodeLevelId(stairNode, nodes)
    createdNodes.push({
      id: assemblyId,
      type: 'stairs:assembly',
      name: `${stairNode.name ?? stairNode.id} — Millwork & Carriage Assembly`,
      parentId: levelId,
      levelId,
      ...sharedPatch,
      hasStringerFireblocking:
        stringerStock === '2x12' || stringerStock === '2x10' || stringerStock === 'lvl-1.75x11.875',
      widthM: round4(widthM),
      stepRiseM: round4(stepRiseM),
      treadDepthM: round4(treadDepthM),
      position: parseVec3(stairNode.position, [0, 0, 0]),
      rotation: finiteOr(stairNode.rotation, 0),
      visible: true,
    })
    if (levelId && hasOwnNode(nodes, levelId)) {
      updatedNodes.push({
        id: levelId,
        patch: { children: appendChildId(nodes[levelId]?.children, assemblyId) },
      })
    }
  }

  return buildResult({
    ok: true,
    tool,
    text: `Configured stair assembly "${assemblyId}" (${constructionStyle}, ${treadSpecies}, ${guardStyle}, stringer=${stringerStock}, throat=${round2(sizing.effectiveThroatIn)}").`,
    createdNodes,
    updatedNodes,
    data: {
      stairId: stairNode.id,
      assemblyId,
      ...sharedPatch,
    },
  })
}

function handleAuditIrc(rawNodes: Readonly<Record<string, any>>, rawArgs: any): AgentOperationResult {
  const tool = 'stairs_audit_irc'
  const nodes = normalizeSceneNodes(rawNodes)
  const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as Record<string, unknown>
  const codeEdition = pickEnum<StairCodeEdition>(args.codeEdition, STAIR_CODE_EDITIONS, 'IRC-2024')
  const includeEnvelope = (args.includeEnvelopeAudit ?? args.includeEnvelope) !== false

  const stairAudit = auditSceneStairs({ nodes }, { codeEdition })
  const envelopeAudit = includeEnvelope ? auditSceneEnvelope({ nodes }) : { ok: true, findings: [] }
  const envErrorCount = envelopeAudit.findings.filter((f) => f.severity === 'error').length

  const summaryLines: string[] = [
    `Stair IRC/IBC Audit (${codeEdition}): ${stairAudit.errorCount} error(s), ${stairAudit.findings.length} stair finding(s)` +
      (includeEnvelope ? `, ${envelopeAudit.findings.length} envelope finding(s).` : '.'),
  ]
  for (const f of stairAudit.findings.slice(0, 12)) {
    summaryLines.push(`- [${f.severity.toUpperCase()}] ${f.code}: ${f.message}`)
  }

  return buildResult({
    ok: true,
    tool,
    text: summaryLines.join('\n'),
    data: {
      codeEdition,
      passed: stairAudit.errorCount === 0 && envErrorCount === 0,
      errorCount: stairAudit.errorCount + envErrorCount,
      stairErrorCount: stairAudit.errorCount,
      warningCount: stairAudit.findings.filter((f) => f.severity === 'warning').length,
      findings: stairAudit.findings,
      envelopeFindings: envelopeAudit.findings,
    },
  })
}

function handleGenerateSchedule(rawNodes: Readonly<Record<string, any>>, rawArgs: any): AgentOperationResult {
  const tool = 'stairs_generate_schedule'
  const nodes = normalizeSceneNodes(rawNodes)
  const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as Record<string, unknown>
  const codeEdition = pickEnum<StairCodeEdition>(args.codeEdition, STAIR_CODE_EDITIONS, 'IRC-2024')

  const schedule = generateStairsSchedulePack(nodes, { codeEdition })

  return buildResult({
    ok: true,
    tool,
    text: schedule.markdown || `Generated stair schedule pack (${schedule.flights.length} flight(s)).`,
    data: {
      codeEdition,
      flightCount: schedule.flights.length,
      flights: schedule.flights,
      guards: schedule.guards,
      totalMaterialCostUsd: schedule.totalMaterialCostUsd,
      markdown: schedule.markdown,
      csv: schedule.csv,
      schedule,
    },
  })
}

function handleExportBom(rawNodes: Readonly<Record<string, any>>, rawArgs: any): AgentOperationResult {
  const tool = 'stairs_export_bom'
  const nodes = normalizeSceneNodes(rawNodes)
  const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as Record<string, unknown>
  const codeEdition = pickEnum<StairCodeEdition>(args.codeEdition, STAIR_CODE_EDITIONS, 'IRC-2024')
  const format = pickEnum(args.format, ['all', 'csv', 'markdown', 'pascal-bom'] as const, 'all')
  const injectedParts = Array.isArray(args.injectedParts)
    ? (args.injectedParts as CallerInjectedPart[])
    : undefined

  const bom = generateStairsBom(nodes)
  const pascalBom = buildStairsPascalBom(nodes, injectedParts ? { injectedParts } : undefined)
  const escMd = (val: unknown): string =>
    String(val ?? '')
      .replace(/\|/g, '\\|')
      .replace(/\r?\n/g, ' ')
  const mdLines = [
    '| SKU | Description | CSI | Qty | Unit | Unit Cost | Ext. Cost | Code Ref |',
    '| --- | --- | --- | ---: | --- | ---: | ---: | --- |',
    ...bom.items.map(
      (it) =>
        `| ${escMd(it.sku)} | ${escMd(it.name)} | ${escMd(it.csiMasterFormat)} | ${it.quantity.toFixed(2)} | ${escMd(it.unit)} | $${it.unitCostUsd.toFixed(2)} | $${it.extendedCostUsd.toFixed(2)} | ${escMd(it.codeRef)} |`,
    ),
    `| **TOTAL** | | | | | | **$${round2(bom.totalMaterialCostUsd).toFixed(2)}** | |`,
  ]
  const markdown = mdLines.join('\n')

  const text =
    format === 'csv'
      ? bom.csv
      : format === 'markdown'
        ? markdown
        : `Exported Stairway CSI Div 03/05/06/09 BOM (${format}): ${pascalBom.lines.length} line item(s), total material $${round2(bom.totalMaterialCostUsd).toFixed(2)} USD.`

  return buildResult({
    ok: true,
    tool,
    text,
    data: {
      codeEdition,
      format,
      itemCount: bom.items.length,
      totalMaterialCostUsd: round2(bom.totalMaterialCostUsd),
      items: bom.items,
      csv: bom.csv,
      markdown,
      pascalBom,
    },
  })
}

export const stairsAgentOperations = {
  stairs_solve_and_place: handleSolveAndPlace,
  stairs_autopopulate_scene: handleAutopopulateScene,
  stairs_cut_headroom_opening: handleCutHeadroomOpening,
  stairs_place_balcony_guard: handlePlaceBalconyGuard,
  stairs_configure_assembly: handleConfigureAssembly,
  stairs_audit_irc: handleAuditIrc,
  stairs_generate_schedule: handleGenerateSchedule,
  stairs_export_bom: handleExportBom,
} as const satisfies Record<string, (nodes: Readonly<Record<string, any>>, args: any) => AgentOperationResult>
