/**
 * `stairs:trimmer-header` - IRC R502.10 doubled LVL / dimensional stairwell opening
 * trimmers, headers, Simpson `LSCZ` / `LUS210-2` stringer connectors, `HUS210-2` / `HHUS410`
 * header hangers, and R302.11(3) top/bottom stringer fireblocking node.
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
import { buildTrimmerHeader3D } from '../cad/three-stair'
import { finiteOr } from '../irc/tables'

export const TrimmerHeaderDesignationEnum = z.enum([
  '(2) 2x10 DF-L #1',
  '(2) 2x12 DF-L #1',
  '(2) 1-3/4" x 11-7/8" 2.0E LVL',
  '(3) 1-3/4" x 11-7/8" 2.0E LVL',
  'W8x18 A992 Steel',
])

export const StringerConnectorSkuEnum = z.enum(['LSCZ', 'LUS210-2'])
export const HeaderHangerSkuEnum = z.enum(['HUS210-2', 'HHUS410'])

export const StairsTrimmerHeaderNode = BaseNode.extend({
  id: objectId('strhdr'),
  type: nodeType('stairs:trimmer-header'),
  position: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  stairId: z.string().default(''),
  openingPolygon: z
    .array(z.tuple([z.number(), z.number()]))
    .min(3)
    .default([
      [0, 0],
      [0.9652, 0],
      [0.9652, 3.048],
      [0, 3.048],
    ]),
  elevationY: z.number().default(2.7432),
  slabThicknessM: z.number().min(0.1).max(0.8).default(0.3048),
  trimmerDesignation: z.string().default('(2) 1-3/4" x 11-7/8" 2.0E LVL'),
  headerDesignation: z.string().default('(2) 1-3/4" x 11-7/8" 2.0E LVL'),
  stringerCount: z.number().int().min(1).max(8).default(3),
  stringerConnectorSku: z.string().default('LSCZ'),
  headerHangerSku: z.string().default('HUS210-2'),
  firestopTopBottom: z.boolean().default(true),
})

export type StairsTrimmerHeaderNode = z.infer<typeof StairsTrimmerHeaderNode>

function computePolygonBounds(poly: ReadonlyArray<readonly [number, number]>): {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
} {
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY
  for (const pt of poly) {
    const x = finiteOr(pt[0], 0)
    const z = finiteOr(pt[1], 0)
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, maxX: 0.9652, minZ: 0, maxZ: 3.048 }
  }
  return { minX, maxX, minZ, maxZ }
}

export function getStairsTrimmerHeaderPorts(node: StairsTrimmerHeaderNode): NodePort[] {
  const ox = finiteOr(node.position[0], 0)
  const oy = finiteOr(node.position[1], 0) + finiteOr(node.elevationY, 2.7432)
  const oz = finiteOr(node.position[2], 0)
  const soffitY = oy - Math.max(0.1, finiteOr(node.slabThicknessM, 0.3048))
  const bounds = computePolygonBounds(node.openingPolygon)
  const midZ = (bounds.minZ + bounds.maxZ) / 2

  return [
    {
      id: 'trimmer-bearing-left',
      position: [ox + bounds.minX, soffitY, oz + midZ],
      direction: [0, -1, 0],
      diameter: 0.0889,
      system: 'structural',
    },
    {
      id: 'trimmer-bearing-right',
      position: [ox + bounds.maxX, soffitY, oz + midZ],
      direction: [0, -1, 0],
      diameter: 0.0889,
      system: 'structural',
    },
  ]
}

export function buildStairsTrimmerHeaderGeometry(
  node: StairsTrimmerHeaderNode,
  _ctx: GeometryContext,
): Group {
  const group = new Group()
  group.name = `stairs-trimmer-header-${node.id}`
  const sanitizedPoly: Array<[number, number]> =
    node.openingPolygon.length >= 3
      ? node.openingPolygon.map((pt) => [finiteOr(pt[0], 0), finiteOr(pt[1], 0)])
      : [
          [0, 0],
          [0.9652, 0],
          [0.9652, 3.048],
          [0, 3.048],
        ]

  const invokeTrimmer = buildTrimmerHeader3D as unknown as (
    options: Record<string, unknown>,
  ) => Group

  const built = invokeTrimmer({
    openingPolygon: sanitizedPoly,
    elevationY: finiteOr(node.elevationY, 2.7432),
    slabThicknessM: Math.max(0.1, finiteOr(node.slabThicknessM, 0.3048)),
    trimmerDesignation: node.trimmerDesignation,
    headerDesignation: node.headerDesignation,
    stringerCount: Math.max(1, Math.round(finiteOr(node.stringerCount, 3))),
    stringerConnectorSku: node.stringerConnectorSku,
    headerHangerSku: node.headerHangerSku,
    firestopTopBottom: Boolean(node.firestopTopBottom),
  })

  group.add(built)
  return group
}

export function buildStairsTrimmerHeaderFloorplan(
  node: StairsTrimmerHeaderNode,
  _ctx: GeometryContext,
): FloorplanGeometry {
  const ox = finiteOr(node.position[0], 0)
  const oz = finiteOr(node.position[2], 0)
  const poly = node.openingPolygon
  const children: FloorplanGeometry[] = []

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    if (!a || !b) continue
    children.push({
      kind: 'line',
      x1: ox + finiteOr(a[0], 0),
      y1: oz + finiteOr(a[1], 0),
      x2: ox + finiteOr(b[0], 0),
      y2: oz + finiteOr(b[1], 0),
      stroke: '#d97706',
      strokeWidth: 0.0889,
    })
  }

  // Architectural open-to-below diagonal cross lines inside stairwell opening
  const bounds = computePolygonBounds(poly)
  children.push(
    {
      kind: 'line',
      x1: ox + bounds.minX,
      y1: oz + bounds.minZ,
      x2: ox + bounds.maxX,
      y2: oz + bounds.maxZ,
      stroke: '#94a3b8',
      strokeWidth: 0.015,
    },
    {
      kind: 'line',
      x1: ox + bounds.maxX,
      y1: oz + bounds.minZ,
      x2: ox + bounds.minX,
      y2: oz + bounds.maxZ,
      stroke: '#94a3b8',
      strokeWidth: 0.015,
    },
  )

  return { kind: 'group', children }
}

export const stairsTrimmerHeaderRenderDefinition: NodeDefinition<typeof StairsTrimmerHeaderNode> = {
  kind: 'stairs:trimmer-header',
  schemaVersion: 1,
  schema: StairsTrimmerHeaderNode,
  category: 'structure',
  defaults: () => ({
    object: 'node',
    parentId: null,
    visible: true,
    metadata: {},
    name: 'Doubled LVL Stairwell Trimmer & Header Framing',
    position: [0, 0, 0],
    stairId: '',
    openingPolygon: [
      [0, 0],
      [0.9652, 0],
      [0.9652, 3.048],
      [0, 3.048],
    ],
    elevationY: 2.7432,
    slabThicknessM: 0.3048,
    trimmerDesignation: '(2) 1-3/4" x 11-7/8" 2.0E LVL',
    headerDesignation: '(2) 1-3/4" x 11-7/8" 2.0E LVL',
    stringerCount: 3,
    stringerConnectorSku: 'LSCZ',
    headerHangerSku: 'HUS210-2',
    firestopTopBottom: true,
  }),
  capabilities: {
    selectable: { hitVolume: 'bbox' },
    movable: { axes: ['x', 'y', 'z'], gridSnap: true },
    duplicable: true,
    deletable: true,
    snappable: {},
  },
  geometry: buildStairsTrimmerHeaderGeometry,
  geometryKey: (n) =>
    JSON.stringify([
      n.openingPolygon,
      n.elevationY,
      n.slabThicknessM,
      n.trimmerDesignation,
      n.headerDesignation,
      n.stringerCount,
      n.stringerConnectorSku,
      n.headerHangerSku,
      n.firestopTopBottom,
    ]),
  ports: getStairsTrimmerHeaderPorts,
  floorplan: buildStairsTrimmerHeaderFloorplan,
  presentation: {
    label: 'Stairwell Trimmer & Header',
    description:
      'IRC R502.10 doubled LVL / dimensional stairwell trimmers, headers, Simpson LSCZ/HUS210-2 connectors, and R302.11(3) fireblocking.',
    icon: { kind: 'iconify', name: 'lucide:frame' },
    paletteSection: 'structure',
  },
  mcp: {
    description:
      'Priority structural stairwell opening perimeter framing (doubled LVL trimmers/headers, LSCZ stringer connectors, HUS210-2 hangers).',
  },
}
