/**
 * Priced Stair & Guardrail Bill of Materials (`generateStairsBom`), `pascal-bom/1.2`
 * fragment emitter (`toStairsPascalBom`, `buildStairsPascalBom` with `CallerInjectedPart`
 * per-node override support), and architectural Stair & Guardrail Schedule Pack.
 *
 * Framework-free (`INV-STR-01`): only imports `@kruschdev/pascal-mep-kernel/bom` plus sibling `./tables` & `./solver`.
 */

import {
  applyCallerInjectedPartsToFragment,
  createBomLine,
  type CallerInjectedPart,
  type PascalBomFragment,
  type PascalBomLine,
} from '@kruschdev/pascal-mep-kernel/bom'
import {
  GUARD_STYLE_CATALOG,
  INCH_M,
  METERS_TO_FEET,
  SQM_TO_SQFT,
  STAIR_HARDWARE_CATALOG,
  STRINGER_STOCK_CATALOG,
  TREAD_SPECIES_CATALOG,
  type RailSideMode,
  type SceneNodeLike,
  type StairCodeEdition,
  type StairConstructionStyle,
  type StairGuardStyle,
  type StairStringerStock,
  type StairTreadSpecies,
  type UnderStairSoffitKind,
  type Vec2,
  finiteOr,
  resolveNodeLevelId,
  round2,
  round4,
} from './tables'
import {
  buildSceneLevelElevations,
  collectOrderedStairSegments,
  computeStairWallBackingMap,
  computeWorldSegmentFootprints,
  sizeStairStringersAndTrimmers,
} from './solver'

export type StairsBomItem = {
  sku: string
  name: string
  category:
    | 'carriages-stringers'
    | 'treads-risers-landings'
    | 'guards-balustrades'
    | 'trimmer-headers-hangers'
    | 'fire-protection-soffit'
  csiMasterFormat: string
  unit: 'ea' | 'lf' | 'sqft'
  quantity: number
  unitCostUsd: number
  extendedCostUsd: number
  codeRef: string
  nodeIds: string[]
}

export type StairsBomReport = {
  pluginId: 'pascal-plugin-stairs'
  stairCount: number
  items: StairsBomItem[]
  totalMaterialCostUsd: number
  csv: string
}

export type StairScheduleFlightRow = {
  stairId: string
  mark: string
  name: string
  levelName: string
  codeEdition: StairCodeEdition
  constructionStyle: StairConstructionStyle
  treadSpecies: StairTreadSpecies
  stringerStock: StairStringerStock
  stringerCount: number
  effectiveThroatIn: number
  totalRisers: number
  riserHeightIn: number
  treadDepthIn: number
  clearWidthIn: number
  totalRiseFt: number
  underStairSoffit: UnderStairSoffitKind
}

export type StairScheduleGuardRow = {
  nodeId: string
  stairId: string
  name: string
  guardStyle: StairGuardStyle
  heightIn: number
  maxOpeningIn: number
  linearFeet: number
}

export type StairsSchedulePack = {
  flights: StairScheduleFlightRow[]
  guards: StairScheduleGuardRow[]
  totalMaterialCostUsd: number
  markdown: string
  csv: string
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

function polylineLengthFt(points: ReadonlyArray<Vec2>): number {
  let lenM = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    if (!a || !b) continue
    lenM += Math.hypot(finiteOr(b[0], 0) - finiteOr(a[0], 0), finiteOr(b[1], 0) - finiteOr(a[1], 0))
  }
  return lenM * METERS_TO_FEET
}

function polygonPerimeterFt(poly: ReadonlyArray<Vec2>): number {
  if (poly.length < 2) return 0
  let lenM = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    if (!a || !b) continue
    lenM += Math.hypot(finiteOr(b[0], 0) - finiteOr(a[0], 0), finiteOr(b[1], 0) - finiteOr(a[1], 0))
  }
  return lenM * METERS_TO_FEET
}

function escapeCsvCell(val: string | number): string {
  const s = String(val)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * Generate an itemized, CSI MasterFormat-coded Bill of Materials across all visible
 * `stair`, `stairs:assembly`, `stairs:trimmer-header`, and `stairs:guardrail` nodes.
 */
export function generateStairsBom(
  sceneOrNodes: { nodes?: Readonly<Record<string, any>> } | Readonly<Record<string, any>>,
): StairsBomReport {
  const nodes = unwrapSceneNodes(sceneOrNodes)
  const all = Object.values(nodes)
  const stairs = all.filter((n) => n && n.type === 'stair' && n.visible !== false)
  const { levelWorldY } = buildSceneLevelElevations(nodes)

  const bucket = new Map<string, StairsBomItem>()
  const addLine = (entry: Omit<StairsBomItem, 'extendedCostUsd'>) => {
    if (!(entry.quantity > 0)) return
    const existing = bucket.get(entry.sku)
    if (existing) {
      existing.quantity = round2(existing.quantity + entry.quantity)
      for (const nid of entry.nodeIds) {
        if (!existing.nodeIds.includes(nid)) existing.nodeIds.push(nid)
      }
      existing.extendedCostUsd = round2(existing.quantity * existing.unitCostUsd)
    } else {
      const qty = round2(entry.quantity)
      bucket.set(entry.sku, {
        ...entry,
        quantity: qty,
        nodeIds: [...new Set(entry.nodeIds)],
        extendedCostUsd: round2(qty * entry.unitCostUsd),
      })
    }
  }

  for (const stair of stairs) {
    const stairId = String(stair.id)
    const levelId = resolveNodeLevelId(
      stair as SceneNodeLike,
      nodes as Readonly<Record<string, SceneNodeLike>>,
    )
    const baseY = levelId ? (levelWorldY.get(levelId) ?? 0) : 0
    const assembly = all.find(
      (n) =>
        n &&
        n.type === 'stairs:assembly' &&
        (n.targetStairId === stairId || n.stairId === stairId) &&
        n.visible !== false,
    )
    const stairNodeIds = assembly?.id ? [stairId, String(assembly.id)] : [stairId]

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
              height: finiteOr(stair.totalRise, 3.0),
              stepCount: Math.max(1, Math.round(finiteOr(stair.stepCount, 16))),
            },
          ]

    const worldSegs = computeWorldSegmentFootprints(stair, effectiveSegments, baseY)
    const flightSegs = worldSegs.filter((s) => s.segmentType !== 'landing')
    const landingSegs = worldSegs.filter((s) => s.segmentType === 'landing')

    const totalSteps = flightSegs.reduce((acc, s) => acc + s.stepCount, 0)
    const maxRiseM =
      flightSegs.length > 0 ? Math.max(...flightSegs.map((s) => s.stepRiseM)) : 7.25 * INCH_M
    const minRunM =
      flightSegs.length > 0 ? Math.min(...flightSegs.map((s) => s.stepRunM)) : 10.5 * INCH_M
    const widthM =
      worldSegs.length > 0 ? Math.min(...worldSegs.map((s) => s.width)) : finiteOr(stair.width, 1.0)
    const widthFt = widthM * METERS_TO_FEET

    const style: StairConstructionStyle =
      typeof assembly?.constructionStyle === 'string'
        ? (assembly.constructionStyle as StairConstructionStyle)
        : 'oak-stringer'
    const speciesKey: StairTreadSpecies =
      typeof assembly?.treadSpecies === 'string' &&
      Object.prototype.hasOwnProperty.call(TREAD_SPECIES_CATALOG, assembly.treadSpecies)
        ? (assembly.treadSpecies as StairTreadSpecies)
        : style === 'poured-concrete'
          ? 'concrete'
          : 'white-oak'
    const speciesSpec = TREAD_SPECIES_CATALOG[speciesKey]

    const stockPref =
      typeof assembly?.stringerStock === 'string' &&
      Object.prototype.hasOwnProperty.call(STRINGER_STOCK_CATALOG, assembly.stringerStock)
        ? (assembly.stringerStock as StairStringerStock)
        : undefined
    const sizing = sizeStairStringersAndTrimmers({
      stairId,
      widthM,
      stepRiseM: maxRiseM,
      treadDepthM: minRunM,
      flights: flightSegs.map((f) => ({ lengthM: f.length, heightM: f.height })),
      preferredStock: stockPref,
    })
    const stockSpec = STRINGER_STOCK_CATALOG[sizing.stringerStock]

    // 1. Stringers / Carriages + Connectors
    if (style !== 'poured-concrete') {
      addLine({
        sku: stockSpec.sku,
        name: stockSpec.label,
        category: 'carriages-stringers',
        csiMasterFormat: stockSpec.csiMasterFormat,
        unit: 'lf',
        quantity: sizing.totalStringerLinearFt,
        unitCostUsd: stockSpec.unitCostPerLfUsd,
        codeRef: 'IRC R502.10 / DCA 6',
        nodeIds: stairNodeIds,
      })
      const connSpec =
        sizing.stringerConnectorSku === STAIR_HARDWARE_CATALOG['HUS210-2'].sku ||
        sizing.stringerConnectorSku === 'HUS210-2'
          ? STAIR_HARDWARE_CATALOG['HUS210-2']
          : STAIR_HARDWARE_CATALOG.LSCZ
      addLine({
        sku: connSpec.sku,
        name: connSpec.name,
        category: 'trimmer-headers-hangers',
        csiMasterFormat: connSpec.csiMasterFormat,
        unit: 'ea',
        quantity: sizing.stringerCount * Math.max(1, flightSegs.length),
        unitCostUsd: connSpec.unitCostUsd,
        codeRef: connSpec.codeRef,
        nodeIds: stairNodeIds,
      })
    }

    // 2. Treads, Risers & Landings
    const treadLf = Math.max(1, totalSteps * widthFt)
    addLine({
      sku: `TRD-${speciesSpec.skuPrefix}-BN`,
      name: speciesSpec.label,
      category: 'treads-risers-landings',
      csiMasterFormat: speciesKey === 'concrete' ? '03 30 00' : '06 43 13',
      unit: 'lf',
      quantity: treadLf,
      unitCostUsd: speciesSpec.treadUnitCostPerLfUsd,
      codeRef: 'IRC R311.7.5.2',
      nodeIds: stairNodeIds,
    })

    const closedRisers =
      assembly?.closedRisers !== undefined
        ? Boolean(assembly.closedRisers)
        : style !== 'floating-cantilever' && style !== 'mono-steel'
    if (closedRisers && speciesSpec.riserUnitCostPerLfUsd > 0) {
      addLine({
        sku: `RSR-${speciesSpec.skuPrefix}-34`,
        name: `3/4" Solid/Veneered ${speciesKey.toUpperCase()} Closed Stair Riser Board`,
        category: 'treads-risers-landings',
        csiMasterFormat: '06 43 13',
        unit: 'lf',
        quantity: treadLf,
        unitCostUsd: speciesSpec.riserUnitCostPerLfUsd,
        codeRef: 'IRC R311.7.5.1',
        nodeIds: stairNodeIds,
      })
    }

    const landingSqft =
      landingSegs.reduce((acc, l) => acc + l.width * l.length, 0) * SQM_TO_SQFT
    if (landingSqft > 0.5) {
      addLine({
        sku: `LND-${speciesSpec.skuPrefix}-FLR`,
        name: `Matched ${speciesKey.toUpperCase()} Stair Landing Decking & Nosings`,
        category: 'treads-risers-landings',
        csiMasterFormat: speciesKey === 'concrete' ? '03 30 00' : '06 43 13',
        unit: 'sqft',
        quantity: landingSqft,
        unitCostUsd: speciesSpec.landingSqftCostUsd,
        codeRef: 'IRC R311.7.6',
        nodeIds: stairNodeIds,
      })
    }

    // 3. Sloped Stair Balustrade, Newel Posts & Wall Handrail (per-edge wall-aware across 90/180-deg turns)
    const guardStyleKey: StairGuardStyle =
      typeof assembly?.guardStyle === 'string' &&
      Object.prototype.hasOwnProperty.call(GUARD_STYLE_CATALOG, assembly.guardStyle)
        ? (assembly.guardStyle as StairGuardStyle)
        : 'square-picket'
    const guardSpec = GUARD_STYLE_CATALOG[guardStyleKey]
    const slopedLenFt =
      flightSegs.reduce((acc, f) => acc + Math.hypot(f.length, f.height), 0) * METERS_TO_FEET
    const railMode: RailSideMode =
      assembly?.openGuardSide === 'left' ||
      assembly?.openGuardSide === 'right' ||
      assembly?.openGuardSide === 'both' ||
      assembly?.openGuardSide === 'none'
        ? assembly.openGuardSide
        : stair.railingMode === 'left' ||
            stair.railingMode === 'right' ||
            stair.railingMode === 'both' ||
            stair.railingMode === 'none'
          ? stair.railingMode
          : 'both'
    const openSideFactor = railMode === 'both' ? 2 : railMode === 'none' ? 0 : 1
    const wallMap = computeStairWallBackingMap(stair, effectiveSegments, nodes, {
      fallbackBaseY: baseY,
      openGuardSide: railMode,
    })

    const openGuardTotalLf =
      wallMap.anyWallDetected
        ? railMode === 'none'
          ? 0
          : wallMap.openGuardLinearM * METERS_TO_FEET
        : slopedLenFt * openSideFactor
    const newelTotalQty = wallMap.anyWallDetected
      ? Math.max(2, wallMap.openGuardNewelCount)
      : Math.max(2, flightSegs.length * 2 * openSideFactor)

    if (openGuardTotalLf > 0.5) {
      addLine({
        sku: guardSpec.sku,
        name: guardSpec.label,
        category: 'guards-balustrades',
        csiMasterFormat: guardSpec.csiMasterFormat,
        unit: 'lf',
        quantity: openGuardTotalLf,
        unitCostUsd: guardSpec.unitCostPerLfUsd,
        codeRef: 'IRC R312.1 / R311.7.8',
        nodeIds: stairNodeIds,
      })
      addLine({
        sku: guardSpec.newelPostSku,
        name: `Structural Stair Newel Post (${guardStyleKey})`,
        category: 'guards-balustrades',
        csiMasterFormat: guardSpec.csiMasterFormat,
        unit: 'ea',
        quantity: newelTotalQty,
        unitCostUsd: guardSpec.newelUnitCostUsd,
        codeRef: 'IRC R312.1',
        nodeIds: stairNodeIds,
      })
    }

    const defaultWallSide =
      railMode === 'both' || railMode === 'none' ? 'none' : 'left'
    const effectiveWallSide =
      typeof assembly?.wallHandrailSide === 'string'
        ? assembly.wallHandrailSide
        : defaultWallSide
    const wallRailFactor =
      assembly?.hasWallHandrail === false || effectiveWallSide === 'none'
        ? 0
        : effectiveWallSide === 'both'
          ? 2
          : 1
    const wallHandrailTotalLf =
      wallMap.anyWallDetected
        ? assembly?.hasWallHandrail === false
          ? 0
          : wallMap.wallHandrailLinearM * METERS_TO_FEET
        : slopedLenFt * wallRailFactor

    if (wallHandrailTotalLf > 0.5) {
      addLine({
        sku: STAIR_HARDWARE_CATALOG.WALL_HANDRAIL_OAK.sku,
        name: STAIR_HARDWARE_CATALOG.WALL_HANDRAIL_OAK.name,
        category: 'guards-balustrades',
        csiMasterFormat: STAIR_HARDWARE_CATALOG.WALL_HANDRAIL_OAK.csiMasterFormat,
        unit: 'lf',
        quantity: wallHandrailTotalLf,
        unitCostUsd: STAIR_HARDWARE_CATALOG.WALL_HANDRAIL_OAK.unitCostPerLfUsd,
        codeRef: STAIR_HARDWARE_CATALOG.WALL_HANDRAIL_OAK.codeRef,
        nodeIds: stairNodeIds,
      })
      addLine({
        sku: STAIR_HARDWARE_CATALOG.WALL_HANDRAIL_BRACKET.sku,
        name: STAIR_HARDWARE_CATALOG.WALL_HANDRAIL_BRACKET.name,
        category: 'guards-balustrades',
        csiMasterFormat: STAIR_HARDWARE_CATALOG.WALL_HANDRAIL_BRACKET.csiMasterFormat,
        unit: 'ea',
        quantity: Math.max(2, Math.ceil(wallHandrailTotalLf / 4)),
        unitCostUsd: STAIR_HARDWARE_CATALOG.WALL_HANDRAIL_BRACKET.unitCostUsd,
        codeRef: STAIR_HARDWARE_CATALOG.WALL_HANDRAIL_BRACKET.codeRef,
        nodeIds: stairNodeIds,
      })
    }

    // 4. Under-Stair Fire-Protection Gypsum Soffit (`IRC R302.7`) & Fireblocking (`R302.11(3)`)
    const soffitKind: UnderStairSoffitKind =
      typeof assembly?.underStairSoffit === 'string'
        ? (assembly.underStairSoffit as UnderStairSoffitKind)
        : style === 'poured-concrete' || style === 'pt-exterior-deck'
          ? 'none'
          : 'half-inch-gypsum'
    const soffitSqft =
      (flightSegs.reduce((acc, f) => acc + Math.hypot(f.length, f.height) * f.width, 0) +
        landingSegs.reduce((acc, l) => acc + l.width * l.length, 0)) *
      SQM_TO_SQFT
    if (soffitKind === 'half-inch-gypsum' && soffitSqft > 1) {
      addLine({
        sku: STAIR_HARDWARE_CATALOG.GYPSUM_HALF_INCH.sku,
        name: STAIR_HARDWARE_CATALOG.GYPSUM_HALF_INCH.name,
        category: 'fire-protection-soffit',
        csiMasterFormat: STAIR_HARDWARE_CATALOG.GYPSUM_HALF_INCH.csiMasterFormat,
        unit: 'sqft',
        quantity: soffitSqft,
        unitCostUsd: STAIR_HARDWARE_CATALOG.GYPSUM_HALF_INCH.unitCostPerSqftUsd,
        codeRef: STAIR_HARDWARE_CATALOG.GYPSUM_HALF_INCH.codeRef,
        nodeIds: stairNodeIds,
      })
    } else if (soffitKind === 'type-x-gypsum' && soffitSqft > 1) {
      addLine({
        sku: STAIR_HARDWARE_CATALOG.GYPSUM_TYPE_X.sku,
        name: STAIR_HARDWARE_CATALOG.GYPSUM_TYPE_X.name,
        category: 'fire-protection-soffit',
        csiMasterFormat: STAIR_HARDWARE_CATALOG.GYPSUM_TYPE_X.csiMasterFormat,
        unit: 'sqft',
        quantity: soffitSqft,
        unitCostUsd: STAIR_HARDWARE_CATALOG.GYPSUM_TYPE_X.unitCostPerSqftUsd,
        codeRef: STAIR_HARDWARE_CATALOG.GYPSUM_TYPE_X.codeRef,
        nodeIds: stairNodeIds,
      })
    }

    if (
      assembly?.hasStringerFireblocking !== false &&
      stockSpec.materialFamily !== 'structural-steel' &&
      style !== 'poured-concrete'
    ) {
      addLine({
        sku: STAIR_HARDWARE_CATALOG.STRINGER_FIRESTOP.sku,
        name: STAIR_HARDWARE_CATALOG.STRINGER_FIRESTOP.name,
        category: 'fire-protection-soffit',
        csiMasterFormat: STAIR_HARDWARE_CATALOG.STRINGER_FIRESTOP.csiMasterFormat,
        unit: 'ea',
        quantity: Math.max(2, flightSegs.length * 2),
        unitCostUsd: STAIR_HARDWARE_CATALOG.STRINGER_FIRESTOP.unitCostEachUsd,
        codeRef: STAIR_HARDWARE_CATALOG.STRINGER_FIRESTOP.codeRef,
        nodeIds: stairNodeIds,
      })
    }
  }

  // 5. Stairwell Trimmer & Header Framing (`stairs:trimmer-header`)
  for (const hdr of all.filter(
    (n) => n && n.type === 'stairs:trimmer-header' && n.visible !== false,
  )) {
    const hdrId = String(hdr.id)
    const nodeIds = typeof hdr.stairId === 'string' ? [hdrId, hdr.stairId] : [hdrId]
    const perimFt = Array.isArray(hdr.openingPolygon)
      ? Math.max(12, polygonPerimeterFt(hdr.openingPolygon as Vec2[]))
      : 26
    addLine({
      sku: STAIR_HARDWARE_CATALOG.TRIMMER_LVL_2PLY.sku,
      name: STAIR_HARDWARE_CATALOG.TRIMMER_LVL_2PLY.name,
      category: 'trimmer-headers-hangers',
      csiMasterFormat: STAIR_HARDWARE_CATALOG.TRIMMER_LVL_2PLY.csiMasterFormat,
      unit: 'lf',
      quantity: perimFt,
      unitCostUsd: STAIR_HARDWARE_CATALOG.TRIMMER_LVL_2PLY.unitCostPerLfUsd,
      codeRef: STAIR_HARDWARE_CATALOG.TRIMMER_LVL_2PLY.codeRef,
      nodeIds,
    })
    const rawHangerSku = String(hdr.headerHangerSku ?? hdr.hangerSku ?? '')
    const useHeavy =
      rawHangerSku === STAIR_HARDWARE_CATALOG.HHUS410.sku || rawHangerSku === 'HHUS410'
    const hanger = useHeavy
      ? STAIR_HARDWARE_CATALOG.HHUS410
      : STAIR_HARDWARE_CATALOG['HUS210-2']
    addLine({
      sku: hanger.sku,
      name: hanger.name,
      category: 'trimmer-headers-hangers',
      csiMasterFormat: hanger.csiMasterFormat,
      unit: 'ea',
      quantity: 4,
      unitCostUsd: hanger.unitCostUsd,
      codeRef: hanger.codeRef,
      nodeIds,
    })
  }

  // 6. Gallery / Well Guardrails (`stairs:guardrail`)
  for (const grd of all.filter(
    (n) => n && n.type === 'stairs:guardrail' && n.visible !== false,
  )) {
    const grdId = String(grd.id)
    const nodeIds = typeof grd.stairId === 'string' ? [grdId, grd.stairId] : [grdId]
    const styleKey: StairGuardStyle =
      typeof grd.guardStyle === 'string' &&
      Object.prototype.hasOwnProperty.call(GUARD_STYLE_CATALOG, grd.guardStyle)
        ? (grd.guardStyle as StairGuardStyle)
        : 'square-picket'
    const spec = GUARD_STYLE_CATALOG[styleKey]
    const pts: Vec2[] = Array.isArray(grd.points) ? (grd.points as Vec2[]) : []
    const lenFt = Math.max(3, polylineLengthFt(pts))
    addLine({
      sku: spec.sku,
      name: spec.label,
      category: 'guards-balustrades',
      csiMasterFormat: spec.csiMasterFormat,
      unit: 'lf',
      quantity: lenFt,
      unitCostUsd: spec.unitCostPerLfUsd,
      codeRef: 'IRC R312.1 / IBC 1015',
      nodeIds,
    })
    addLine({
      sku: spec.newelPostSku,
      name: `Gallery Guardrail Structural Newel Post (${styleKey})`,
      category: 'guards-balustrades',
      csiMasterFormat: spec.csiMasterFormat,
      unit: 'ea',
      quantity: Math.max(2, pts.length),
      unitCostUsd: spec.newelUnitCostUsd,
      codeRef: 'IRC R312.1',
      nodeIds,
    })
  }

  const items = [...bucket.values()]
  const totalMaterialCostUsd = round2(
    items.reduce((acc, item) => acc + item.extendedCostUsd, 0),
  )

  const headerRow = [
    'SKU',
    'Description',
    'Category',
    'CSI MasterFormat',
    'Qty',
    'Unit',
    'Unit Cost (USD)',
    'Extended Cost (USD)',
    'Code Ref',
  ].join(',')
  const csvRows = items.map((it) =>
    [
      escapeCsvCell(it.sku),
      escapeCsvCell(it.name),
      escapeCsvCell(it.category),
      escapeCsvCell(it.csiMasterFormat),
      it.quantity.toFixed(2),
      it.unit,
      it.unitCostUsd.toFixed(2),
      it.extendedCostUsd.toFixed(2),
      escapeCsvCell(it.codeRef),
    ].join(','),
  )
  const csv = [headerRow, ...csvRows].join('\n')

  return {
    pluginId: 'pascal-plugin-stairs',
    stairCount: stairs.length,
    items,
    totalMaterialCostUsd,
    csv,
  }
}

/**
 * Convert a `StairsBomReport` into a canonical `pascal-bom/1.2` `PascalBomFragment`
 * (`trade: 'structural'`), preserving `nodeIds` on every line for `CallerInjectedPart` matching.
 */
export function toStairsPascalBom(bom: StairsBomReport): PascalBomFragment {
  const lines: PascalBomLine[] = bom.items.map((item) =>
    createBomLine({
      sourcePlugin: 'custom',
      trade: 'structural',
      category: item.category,
      costScope: 'site-built',
      csiMasterFormat: item.csiMasterFormat,
      uniFormat: 'C2010',
      sku: item.sku,
      name: item.name,
      quantity: item.quantity,
      wastePct: 5,
      unit: item.unit === 'sqft' ? 'sf' : item.unit,
      unitMaterialUsd: item.unitCostUsd,
      extendedMaterialUsd: item.extendedCostUsd,
      laborHoursPerUnit: item.unit === 'ea' ? 0.35 : item.unit === 'lf' ? 0.14 : 0.06,
      laborRateUsd: 78,
      codeRef: item.codeRef,
      nodeIds: item.nodeIds,
    }),
  )

  return {
    plugin: 'custom',
    pluginVersion: '0.1.0',
    laborIncluded: true,
    lines,
  }
}

/**
 * Build a `pascal-bom/1.2` fragment directly from scene nodes and apply any caller-supplied
 * `CallerInjectedPart` SKU/pricing overrides (`mode: 'override' | 'append'`).
 */
export function buildStairsPascalBom(
  sceneOrNodes: { nodes?: Readonly<Record<string, any>> } | Readonly<Record<string, any>>,
  options?: { injectedParts?: readonly CallerInjectedPart[] },
): PascalBomFragment {
  const bom = generateStairsBom(sceneOrNodes)
  const fragment = toStairsPascalBom(bom)
  if (options?.injectedParts && options.injectedParts.length > 0) {
    return applyCallerInjectedPartsToFragment(fragment, options.injectedParts)
  }
  return fragment
}

/**
 * Generate a complete Architectural Stair & Guardrail Schedule Pack (structured rows,
 * Markdown submittal table, and CSV export).
 */
export function generateStairsSchedulePack(
  sceneOrNodes: { nodes?: Readonly<Record<string, any>> } | Readonly<Record<string, any>>,
  opts: { codeEdition?: StairCodeEdition } = {},
): StairsSchedulePack {
  const nodes = unwrapSceneNodes(sceneOrNodes)
  const all = Object.values(nodes)
  const stairs = all.filter((n) => n && n.type === 'stair' && n.visible !== false)
  const { levelWorldY } = buildSceneLevelElevations(nodes)

  const flights: StairScheduleFlightRow[] = stairs.map((stair, idx) => {
    const stairId = String(stair.id)
    const levelId = resolveNodeLevelId(
      stair as SceneNodeLike,
      nodes as Readonly<Record<string, SceneNodeLike>>,
    )
    const levelNode =
      levelId && Object.prototype.hasOwnProperty.call(nodes, levelId) ? nodes[levelId] : undefined
    const baseY = levelId ? (levelWorldY.get(levelId) ?? 0) : 0
    const assembly = all.find(
      (n) =>
        n &&
        n.type === 'stairs:assembly' &&
        (n.targetStairId === stairId || n.stairId === stairId) &&
        n.visible !== false,
    )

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
              height: finiteOr(stair.totalRise, 3.0),
              stepCount: Math.max(1, Math.round(finiteOr(stair.stepCount, 16))),
            },
          ]
    const worldSegs = computeWorldSegmentFootprints(stair, effectiveSegments, baseY)
    const flightSegs = worldSegs.filter((s) => s.segmentType !== 'landing')
    const totalRisers = flightSegs.reduce((acc, s) => acc + s.stepCount, 0)
    const totalRiseM = flightSegs.reduce((acc, s) => acc + s.height, 0)
    const maxRiserM =
      flightSegs.length > 0 ? Math.max(...flightSegs.map((s) => s.stepRiseM)) : 7.25 * INCH_M
    const minTreadM =
      flightSegs.length > 0 ? Math.min(...flightSegs.map((s) => s.stepRunM)) : 10.5 * INCH_M
    const minWidthM =
      worldSegs.length > 0 ? Math.min(...worldSegs.map((s) => s.width)) : finiteOr(stair.width, 1.0)

    const stockPref =
      typeof assembly?.stringerStock === 'string' &&
      Object.prototype.hasOwnProperty.call(STRINGER_STOCK_CATALOG, assembly.stringerStock)
        ? (assembly.stringerStock as StairStringerStock)
        : undefined
    const sizing = sizeStairStringersAndTrimmers({
      stairId,
      widthM: minWidthM,
      stepRiseM: maxRiserM,
      treadDepthM: minTreadM,
      flights: flightSegs.map((f) => ({ lengthM: f.length, heightM: f.height })),
      preferredStock: stockPref,
    })

    const codeEdition: StairCodeEdition =
      opts.codeEdition ??
      (assembly?.codeEdition === 'IBC-2024' || stair.codeEdition === 'IBC-2024'
        ? 'IBC-2024'
        : 'IRC-2024')

    const constructionStyle: StairConstructionStyle =
      (assembly?.constructionStyle as StairConstructionStyle | undefined) ?? 'oak-stringer'
    const treadSpecies: StairTreadSpecies =
      (assembly?.treadSpecies as StairTreadSpecies | undefined) ??
      (constructionStyle === 'poured-concrete' ? 'concrete' : 'white-oak')
    const underStairSoffit: UnderStairSoffitKind =
      (assembly?.underStairSoffit as UnderStairSoffitKind | undefined) ??
      (constructionStyle === 'poured-concrete' || constructionStyle === 'pt-exterior-deck'
        ? 'none'
        : 'half-inch-gypsum')

    return {
      stairId,
      mark: `ST-${idx + 1}`,
      name: String(stair.name ?? stairId),
      levelName: String(levelNode?.name ?? levelId ?? 'Level 1'),
      codeEdition,
      constructionStyle,
      treadSpecies,
      stringerStock: sizing.stringerStock,
      stringerCount: constructionStyle === 'poured-concrete' ? 0 : sizing.stringerCount,
      effectiveThroatIn: sizing.effectiveThroatIn,
      totalRisers,
      riserHeightIn: round2(maxRiserM / INCH_M),
      treadDepthIn: round2(minTreadM / INCH_M),
      clearWidthIn: round2(minWidthM / INCH_M),
      totalRiseFt: round4(totalRiseM * METERS_TO_FEET),
      underStairSoffit,
    }
  })

  const guards: StairScheduleGuardRow[] = all
    .filter((n) => n && n.type === 'stairs:guardrail' && n.visible !== false)
    .map((grd) => {
      const pts: Vec2[] = Array.isArray(grd.points) ? (grd.points as Vec2[]) : []
      return {
        nodeId: String(grd.id),
        stairId: String(grd.stairId ?? ''),
        name: String(grd.name ?? grd.id),
        guardStyle: (grd.guardStyle as StairGuardStyle | undefined) ?? 'square-picket',
        heightIn: round2(finiteOr(grd.heightM, 36 * INCH_M) / INCH_M),
        maxOpeningIn: round2(finiteOr(grd.maxOpeningM, 3.75 * INCH_M) / INCH_M),
        linearFeet: round2(polylineLengthFt(pts)),
      }
    })

  const bom = generateStairsBom(nodes)

  const mdLines: string[] = [
    '# Architectural Stair & Guardrail Schedule',
    '',
    '| Mark | Stair Name | Level | Code | Risers | Riser (in) | Tread (in) | Width (in) | Stringers | Throat (in) | Soffit |',
    '| --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- |',
    ...flights.map(
      (f) =>
        `| ${f.mark} | ${f.name} | ${f.levelName} | ${f.codeEdition} | ${f.totalRisers} | ${f.riserHeightIn.toFixed(2)}" | ${f.treadDepthIn.toFixed(2)}" | ${f.clearWidthIn.toFixed(1)}" | (${f.stringerCount}) ${f.stringerStock} | ${f.effectiveThroatIn.toFixed(2)}" | ${f.underStairSoffit} |`,
    ),
  ]

  if (guards.length > 0) {
    mdLines.push(
      '',
      '## Gallery & Well Guardrail Schedule',
      '',
      '| Guard Name | Style | Height (in) | Max Sphere (in) | Length (LF) |',
      '| --- | --- | ---: | ---: | ---: |',
      ...guards.map(
        (g) =>
          `| ${g.name} | ${g.guardStyle} | ${g.heightIn.toFixed(1)}" | ${g.maxOpeningIn.toFixed(2)}" | ${g.linearFeet.toFixed(2)} |`,
      ),
    )
  }

  const csvHeader = [
    'Mark',
    'Stair Name',
    'Level',
    'Code Edition',
    'Construction Style',
    'Tread Species',
    'Stringer Stock',
    'Stringer Count',
    'Effective Throat (in)',
    'Total Risers',
    'Riser Height (in)',
    'Tread Depth (in)',
    'Clear Width (in)',
    'Under-Stair Soffit',
  ].join(',')
  const csvBody = flights.map((f) =>
    [
      escapeCsvCell(f.mark),
      escapeCsvCell(f.name),
      escapeCsvCell(f.levelName),
      f.codeEdition,
      f.constructionStyle,
      f.treadSpecies,
      f.stringerStock,
      f.stringerCount,
      f.effectiveThroatIn.toFixed(2),
      f.totalRisers,
      f.riserHeightIn.toFixed(2),
      f.treadDepthIn.toFixed(2),
      f.clearWidthIn.toFixed(1),
      f.underStairSoffit,
    ].join(','),
  )

  return {
    flights,
    guards,
    totalMaterialCostUsd: bom.totalMaterialCostUsd,
    markdown: mdLines.join('\n'),
    csv: [csvHeader, ...csvBody].join('\n'),
  }
}
