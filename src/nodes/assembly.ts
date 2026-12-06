/**
 * `stairs:assembly` - Cutaway-aware multi-flight architectural stair millwork,
 * structural stringers/spines, graspable handrails, guards, and IRC R302.7 soffit node.
 *
 * Render-safe module (`INV-STR-01`): zero `@pascal-app/editor`, React, or Next.js imports.
 */

import {
  BaseNode,
  type FloorplanGeometry,
  type GeometryContext,
  type NodeDefinition,
  type NodePort,
  nodeType,
  objectId,
} from '@pascal-app/core'
import { Group } from 'three'
import { z } from 'zod'
import { buildArchitecturalStair3D } from '../cad/three-stair'
import {
  RAIL_SIDE_MODES,
  STAIR_ARCHETYPES,
  STAIR_CODE_EDITIONS,
  STAIR_CONSTRUCTION_STYLES,
  STAIR_GUARD_STYLES,
  STAIR_STRINGER_STOCKS,
  STAIR_TREAD_SPECIES,
  type SceneNodeLike,
  UNDER_STAIR_SOFFIT_KINDS,
  finiteOr,
} from '../irc/tables'

export const StairArchetypeEnum = z.enum(STAIR_ARCHETYPES)
export const StairConstructionStyleEnum = z.enum(STAIR_CONSTRUCTION_STYLES)
export const StairGuardStyleEnum = z.enum(STAIR_GUARD_STYLES)
export const StairTreadSpeciesEnum = z.enum(STAIR_TREAD_SPECIES)
export const StairStringerStockEnum = z.enum(STAIR_STRINGER_STOCKS)
export const UnderStairSoffitKindEnum = z.enum(UNDER_STAIR_SOFFIT_KINDS)
export const StairCodeEditionEnum = z.enum(STAIR_CODE_EDITIONS)
export const RailSideModeEnum = z.enum(RAIL_SIDE_MODES)

export const StairsAssemblyNode = BaseNode.extend({
  id: objectId('strasm'),
  type: nodeType('stairs:assembly'),
  targetStairId: z.string().default(''),
  stairId: z.string().optional(),
  position: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  rotation: z.number().default(0),
  archetype: StairArchetypeEnum.default('straight'),
  constructionStyle: StairConstructionStyleEnum.default('oak-stringer'),
  guardStyle: StairGuardStyleEnum.default('square-picket'),
  treadSpecies: StairTreadSpeciesEnum.default('white-oak'),
  stringerStock: StairStringerStockEnum.default('2x12'),
  openGuardSide: RailSideModeEnum.default('right'),
  wallHandrailSide: RailSideModeEnum.default('left'),
  guardHeightM: z.number().min(0.86).max(1.5).default(0.9144),
  handrailHeightM: z.number().min(0.8636).max(0.9652).default(0.9144),
  underStairSoffit: UnderStairSoffitKindEnum.default('half-inch-gypsum'),
  cutawayRailSplitY: z.number().default(2.1),
  codeEdition: StairCodeEditionEnum.default('IRC-2024'),
  renderDetailedMillwork: z.boolean().default(true),
})

export type StairsAssemblyNode = z.infer<typeof StairsAssemblyNode>

type ContextNodeLookup = {
  nodes?: Readonly<Record<string, SceneNodeLike>>
  getNode?: (id: string) => SceneNodeLike | undefined
}

function lookupContextNode(ctx: GeometryContext | undefined, id: string): SceneNodeLike | undefined {
  if (!ctx || !id) return undefined
  const raw = ctx as unknown as ContextNodeLookup
  if (typeof raw.getNode === 'function') {
    const found = raw.getNode(id)
    if (found) return found
  }
  if (raw.nodes && Object.prototype.hasOwnProperty.call(raw.nodes, id)) {
    return raw.nodes[id]
  }
  return undefined
}

function resolveStairAndSegments(
  node: StairsAssemblyNode,
  ctx: GeometryContext | undefined,
): { stair: SceneNodeLike; segments: SceneNodeLike[] } {
  const linkedStairId = node.targetStairId || node.stairId || ''
  const target = linkedStairId ? lookupContextNode(ctx, linkedStairId) : undefined
  if (target && target.type === 'stair') {
    const segments: SceneNodeLike[] = []
    const childIds = Array.isArray(target.children) ? target.children : []
    for (const cid of childIds) {
      if (typeof cid !== 'string') continue
      const seg = lookupContextNode(ctx, cid)
      if (seg && seg.type === 'stair-segment' && seg.visible !== false) {
        segments.push(seg)
      }
    }
    if (segments.length === 0 && ctx) {
      const raw = ctx as unknown as ContextNodeLookup
      if (raw.nodes) {
        for (const candidate of Object.values(raw.nodes)) {
          if (
            candidate &&
            candidate.type === 'stair-segment' &&
            candidate.parentId === target.id &&
            candidate.visible !== false
          ) {
            segments.push(candidate)
          }
        }
      }
    }
    if (segments.length > 0) {
      return {
        stair: {
          ...target,
          position: [0, 0, 0],
          rotation: 0,
        },
        segments,
      }
    }
  }

  // Deterministic standalone fallback geometry when targetStairId / stairId is unbound or outside context
  const defaultWidthM = node.codeEdition === 'IBC-2024' ? 1.1176 : 0.9652
  const fallbackStairId = linkedStairId || `${node.id}-fallback-stair`
  const fallbackSegments: SceneNodeLike[] =
    node.archetype === 'u-turn'
      ? [
          {
            id: `${fallbackStairId}-seg-1`,
            type: 'stair-segment',
            parentId: fallbackStairId,
            segmentType: 'stair',
            width: defaultWidthM,
            length: 2.032,
            height: 1.3716,
            stepCount: 8,
            riserCount: 8,
            riserHeight: 0.17145,
            treadDepth: 0.254,
            attachmentSide: 'front',
            fillToFloor: false,
          },
          {
            id: `${fallbackStairId}-landing-1`,
            type: 'stair-segment',
            parentId: fallbackStairId,
            segmentType: 'landing',
            width: defaultWidthM,
            length: defaultWidthM,
            height: 0,
            stepCount: 0,
            riserCount: 0,
            attachmentSide: 'front',
            fillToFloor: false,
          },
          {
            id: `${fallbackStairId}-landing-2`,
            type: 'stair-segment',
            parentId: fallbackStairId,
            segmentType: 'landing',
            width: defaultWidthM,
            length: defaultWidthM,
            height: 0,
            stepCount: 0,
            riserCount: 0,
            attachmentSide: 'right',
            fillToFloor: false,
          },
          {
            id: `${fallbackStairId}-seg-2`,
            type: 'stair-segment',
            parentId: fallbackStairId,
            segmentType: 'stair',
            width: defaultWidthM,
            length: 2.032,
            height: 1.3716,
            stepCount: 8,
            riserCount: 8,
            riserHeight: 0.17145,
            treadDepth: 0.254,
            attachmentSide: 'right',
            fillToFloor: false,
          },
        ]
      : node.archetype === 'l-turn'
        ? [
            {
              id: `${fallbackStairId}-seg-1`,
              type: 'stair-segment',
              parentId: fallbackStairId,
              segmentType: 'stair',
              width: defaultWidthM,
              length: 2.032,
              height: 1.3716,
              stepCount: 8,
              riserCount: 8,
              riserHeight: 0.17145,
              treadDepth: 0.254,
              attachmentSide: 'front',
              fillToFloor: false,
            },
            {
              id: `${fallbackStairId}-landing`,
              type: 'stair-segment',
              parentId: fallbackStairId,
              segmentType: 'landing',
              width: defaultWidthM,
              length: defaultWidthM,
              height: 0,
              stepCount: 0,
              riserCount: 0,
              attachmentSide: 'front',
              fillToFloor: false,
            },
            {
              id: `${fallbackStairId}-seg-2`,
              type: 'stair-segment',
              parentId: fallbackStairId,
              segmentType: 'stair',
              width: defaultWidthM,
              length: 2.032,
              height: 1.3716,
              stepCount: 8,
              riserCount: 8,
              riserHeight: 0.17145,
              treadDepth: 0.254,
              attachmentSide: 'right',
              fillToFloor: false,
            },
          ]
        : node.archetype === 'winder'
          ? [
              {
                id: `${fallbackStairId}-seg-1`,
                type: 'stair-segment',
                parentId: fallbackStairId,
                segmentType: 'stair',
                width: defaultWidthM,
                length: 1.524,
                height: 1.0973,
                stepCount: 6,
                riserCount: 6,
                riserHeight: 0.18288,
                treadDepth: 0.254,
                attachmentSide: 'front',
                fillToFloor: false,
              },
              {
                id: `${fallbackStairId}-winder`,
                type: 'stair-segment',
                parentId: fallbackStairId,
                segmentType: 'winder',
                width: defaultWidthM,
                length: defaultWidthM,
                height: 0.5486,
                stepCount: 3,
                riserCount: 3,
                riserHeight: 0.18288,
                treadDepth: 0.254,
                attachmentSide: 'front',
                fillToFloor: false,
              },
              {
                id: `${fallbackStairId}-seg-2`,
                type: 'stair-segment',
                parentId: fallbackStairId,
                segmentType: 'stair',
                width: defaultWidthM,
                length: 1.524,
                height: 1.0973,
                stepCount: 6,
                riserCount: 6,
                riserHeight: 0.18288,
                treadDepth: 0.254,
                attachmentSide: 'right',
                fillToFloor: false,
              },
            ]
          : [
              {
                id: `${fallbackStairId}-seg-1`,
                type: 'stair-segment',
                parentId: fallbackStairId,
                segmentType: 'stair',
                width: defaultWidthM,
                length: 3.81,
                height: 2.7432,
                stepCount: 15,
                riserCount: 15,
                riserHeight: 0.18288,
                treadDepth: 0.254,
                attachmentSide: 'front',
                fillToFloor: false,
              },
            ]

  const totalSteps = fallbackSegments.reduce((acc, s) => acc + Number(s.stepCount ?? 0), 0)
  return {
    stair: {
      id: fallbackStairId,
      type: 'stair',
      position: [0, 0, 0],
      rotation: 0,
      width: defaultWidthM,
      totalRise: 2.7432,
      stepCount: totalSteps,
      riserCount: totalSteps,
      stairType: 'straight',
      children: fallbackSegments.map((s) => s.id),
    },
    segments: fallbackSegments,
  }
}

function rotatePlanPoint(lx: number, lz: number, yaw: number): [number, number] {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  return [lx * c + lz * s, -lx * s + lz * c]
}

export function getStairsAssemblyPorts(node: StairsAssemblyNode): NodePort[] {
  const ox = finiteOr(node.position[0], 0)
  const oy = finiteOr(node.position[1], 0)
  const oz = finiteOr(node.position[2], 0)
  const yaw = finiteOr(node.rotation, 0)
  const widthM = node.codeEdition === 'IBC-2024' ? 1.1176 : 0.9652
  const riseM = 2.7432

  let localTopX = 0
  let localTopZ = 3.81
  let localExitDirX = 0
  let localExitDirZ = 1
  if (node.archetype === 'l-turn') {
    localTopX = -(widthM * 0.5 + 2.032)
    localTopZ = 2.032 + widthM * 0.5
    localExitDirX = -1
    localExitDirZ = 0
  } else if (node.archetype === 'winder') {
    localTopX = -(widthM * 0.5 + 1.524)
    localTopZ = 1.524 + widthM * 0.5
    localExitDirX = -1
    localExitDirZ = 0
  } else if (node.archetype === 'u-turn') {
    localTopX = -widthM
    localTopZ = 0
    localExitDirX = 0
    localExitDirZ = -1
  }

  const [tx, tz] = rotatePlanPoint(localTopX, localTopZ, yaw)
  const [entryDirX, entryDirZ] = rotatePlanPoint(0, -1, yaw)
  const [exitDirX, exitDirZ] = rotatePlanPoint(localExitDirX, localExitDirZ, yaw)

  return [
    {
      id: 'bottom-landing',
      position: [ox, oy, oz],
      direction: [entryDirX, 0, entryDirZ],
      diameter: widthM,
      system: 'structural',
    },
    {
      id: 'top-landing',
      position: [ox + tx, oy + riseM, oz + tz],
      direction: [exitDirX, 0, exitDirZ],
      diameter: widthM,
      system: 'structural',
    },
  ]
}

export function buildStairsAssemblyGeometry(
  node: StairsAssemblyNode,
  ctx: GeometryContext,
): Group {
  const group = new Group()
  group.name = `stairs-assembly-${node.id}`
  if (!node.renderDetailedMillwork) {
    return group
  }

  const { stair, segments } = resolveStairAndSegments(node, ctx)
  const nodesMap: Record<string, Record<string, unknown>> = {
    [stair.id]: stair,
  }
  for (const seg of segments) {
    nodesMap[seg.id] = seg
  }

  const built = buildArchitecturalStair3D(stair, nodesMap, {
    constructionStyle: node.constructionStyle,
    guardStyle: node.guardStyle,
    treadSpecies: node.treadSpecies,
    openGuardSide: node.openGuardSide,
    wallHandrailSide: node.wallHandrailSide,
    guardHeightM: finiteOr(node.guardHeightM, 0.9144),
    handrailHeightM: finiteOr(node.handrailHeightM, 0.9144),
    underStairSoffit: node.underStairSoffit,
    cutawayRailSplitY: finiteOr(node.cutawayRailSplitY, 2.1),
    renderDetailedMillwork: node.renderDetailedMillwork,
  })

  group.add(built.root)
  return group
}

export function buildStairsAssemblyFloorplan(
  node: StairsAssemblyNode,
  ctx: GeometryContext,
): FloorplanGeometry {
  const ox = finiteOr(node.position[0], 0)
  const oz = finiteOr(node.position[2], 0)
  const yaw = finiteOr(node.rotation, 0)
  const { stair, segments } = resolveStairAndSegments(node, ctx)

  const firstSeg = segments[0]
  const widthM = Math.max(0.76, finiteOr(firstSeg?.width ?? stair.width, 0.9652))
  const totalRunM = Math.max(
    1.2,
    segments.reduce((acc, seg) => acc + Math.max(0.5, finiteOr(seg.length, 1.5)), 0) *
      (node.archetype === 'u-turn' ? 0.55 : node.archetype === 'l-turn' ? 0.72 : 1.0),
  )
  const halfW = widthM / 2
  const treadDepthM = Math.max(0.22, finiteOr(firstSeg?.treadDepth, 0.254))
  const cutRunZ = totalRunM * 0.58

  const toWorld = (lx: number, lz: number): [number, number] => {
    const [rx, rz] = rotatePlanPoint(lx, lz, yaw)
    return [ox + rx, oz + rz]
  }

  const strokePrimary =
    node.constructionStyle === 'mono-steel' || node.constructionStyle === 'floating-cantilever'
      ? '#475569'
      : node.constructionStyle === 'poured-concrete'
        ? '#64748b'
        : '#92400e'
  const strokeCut = '#0284c7'
  const children: FloorplanGeometry[] = []

  // Outer stringer boundaries up to diagonal break line
  const [blX, blZ] = toWorld(-halfW, 0)
  const [brX, brZ] = toWorld(halfW, 0)
  const [clX, clZ] = toWorld(-halfW, cutRunZ - 0.18)
  const [crX, crZ] = toWorld(halfW, cutRunZ + 0.18)
  const [tlX, tlZ] = toWorld(-halfW, totalRunM)
  const [trX, trZ] = toWorld(halfW, totalRunM)

  children.push(
    { kind: 'line', x1: blX, y1: blZ, x2: brX, y2: brZ, stroke: strokePrimary, strokeWidth: 0.03 },
    { kind: 'line', x1: blX, y1: blZ, x2: clX, y2: clZ, stroke: strokePrimary, strokeWidth: 0.035 },
    { kind: 'line', x1: brX, y1: brZ, x2: crX, y2: crZ, stroke: strokePrimary, strokeWidth: 0.035 },
    // Upper ghosted continuation above cut-line
    { kind: 'line', x1: clX, y1: clZ, x2: tlX, y2: tlZ, stroke: '#94a3b8', strokeWidth: 0.018 },
    { kind: 'line', x1: crX, y1: crZ, x2: trX, y2: trZ, stroke: '#94a3b8', strokeWidth: 0.018 },
    { kind: 'line', x1: tlX, y1: tlZ, x2: trX, y2: trZ, stroke: '#94a3b8', strokeWidth: 0.018 },
  )

  // Visible tread lines below diagonal architectural cut-line
  const visibleTreads = Math.min(20, Math.max(2, Math.floor(cutRunZ / treadDepthM)))
  for (let i = 1; i <= visibleTreads; i++) {
    const zPos = i * treadDepthM
    if (zPos >= cutRunZ + 0.15) break
    const [tx1, tz1] = toWorld(-halfW, zPos)
    const [tx2, tz2] = toWorld(halfW, zPos)
    children.push({
      kind: 'line',
      x1: tx1,
      y1: tz1,
      x2: tx2,
      y2: tz2,
      stroke: strokePrimary,
      strokeWidth: 0.016,
    })
  }

  // Diagonal architectural break cut-line ("UP NR ->" cut symbol)
  children.push({
    kind: 'line',
    x1: clX,
    y1: clZ,
    x2: crX,
    y2: crZ,
    stroke: strokeCut,
    strokeWidth: 0.028,
  })

  // Walk-line arrow ("UP ->") along stair centerline
  const arrowStartZ = Math.min(0.18, cutRunZ * 0.15)
  const arrowTipZ = Math.max(arrowStartZ + 0.25, cutRunZ - 0.06)
  const [asX, asZ] = toWorld(0, arrowStartZ)
  const [atX, atZ] = toWorld(0, arrowTipZ)
  const [ahLX, ahLZ] = toWorld(-0.14, arrowTipZ - 0.18)
  const [ahRX, ahRZ] = toWorld(0.14, arrowTipZ - 0.18)
  children.push(
    { kind: 'line', x1: asX, y1: asZ, x2: atX, y2: atZ, stroke: strokeCut, strokeWidth: 0.024 },
    { kind: 'line', x1: ahLX, y1: ahLZ, x2: atX, y2: atZ, stroke: strokeCut, strokeWidth: 0.024 },
    { kind: 'line', x1: ahRX, y1: ahRZ, x2: atX, y2: atZ, stroke: strokeCut, strokeWidth: 0.024 },
  )

  return { kind: 'group', children }
}

export const stairsAssemblyRenderDefinition: NodeDefinition<typeof StairsAssemblyNode> = {
  kind: 'stairs:assembly',
  schemaVersion: 1,
  schema: StairsAssemblyNode,
  category: 'structure',
  defaults: () => ({
    object: 'node',
    parentId: null,
    visible: true,
    metadata: {},
    name: 'White Oak Architectural Stair Assembly',
    targetStairId: '',
    position: [0, 0, 0],
    rotation: 0,
    archetype: 'straight',
    constructionStyle: 'oak-stringer',
    guardStyle: 'square-picket',
    treadSpecies: 'white-oak',
    stringerStock: '2x12',
    openGuardSide: 'right',
    wallHandrailSide: 'left',
    guardHeightM: 0.9144,
    handrailHeightM: 0.9144,
    underStairSoffit: 'half-inch-gypsum',
    cutawayRailSplitY: 2.1,
    codeEdition: 'IRC-2024',
    renderDetailedMillwork: true,
  }),
  capabilities: {
    selectable: { hitVolume: 'bbox' },
    movable: { axes: ['x', 'y', 'z'], gridSnap: true },
    rotatable: { axes: ['y'] },
    duplicable: true,
    deletable: true,
    snappable: {},
  },
  geometry: buildStairsAssemblyGeometry,
  geometryKey: (n) => {
    const ext = n as Record<string, unknown>
    return JSON.stringify([
      n.targetStairId || n.stairId || '',
      n.archetype,
      n.constructionStyle,
      n.guardStyle,
      n.treadSpecies,
      n.stringerStock,
      n.openGuardSide,
      n.wallHandrailSide,
      n.guardHeightM,
      n.handrailHeightM,
      n.underStairSoffit,
      n.cutawayRailSplitY,
      n.codeEdition,
      n.renderDetailedMillwork,
      ext.widthM ?? null,
      ext.stepRiseM ?? null,
      ext.treadDepthM ?? null,
    ])
  },
  ports: getStairsAssemblyPorts,
  floorplan: buildStairsAssemblyFloorplan,
  presentation: {
    label: 'Stair Millwork & Guard Assembly',
    description:
      'Multi-flight IRC/IBC stair stringers, hardwood treads, cutaway-aware balustrades, graspable handrails, and R302.7 soffit.',
    icon: { kind: 'iconify', name: 'lucide:footprints' },
    paletteSection: 'structure',
  },
  mcp: {
    description:
      'Architectural & structural stair assembly attached to a StairNode (6 construction styles, 6 guard styles, R302.7 gypsum soffit).',
  },
}
