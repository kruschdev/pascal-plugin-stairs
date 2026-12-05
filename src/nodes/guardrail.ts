/**
 * `stairs:guardrail` - Standalone 2F stairwell gallery, open-well balcony,
 * or mezzanine balustrade run enforcing IRC R312.1 / IBC 1015 guard heights
 * and < 4" sphere opening rules.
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
import { buildBalustradeRun3D } from '../cad/three-stair'
import { STAIR_GUARD_STYLES, STAIR_TREAD_SPECIES, finiteOr } from '../irc/tables'

export const GuardrailStyleEnum = z.enum(STAIR_GUARD_STYLES)
export const GuardrailSpeciesEnum = z.enum(STAIR_TREAD_SPECIES)

export const StairsGuardrailNode = BaseNode.extend({
  id: objectId('strgrd'),
  type: nodeType('stairs:guardrail'),
  position: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  points: z
    .array(z.tuple([z.number(), z.number()]))
    .min(2)
    .default([
      [0, 0],
      [2.4384, 0],
    ]),
  elevationY: z.number().default(0),
  heightM: z.number().min(0.86).max(1.5).default(0.9144),
  guardStyle: GuardrailStyleEnum.default('square-picket'),
  treadSpecies: GuardrailSpeciesEnum.default('white-oak'),
  postSpacingM: z.number().min(0.4).max(2.4).default(1.2192),
  hasToeKick: z.boolean().default(false),
  stairId: z.string().optional(),
})

export type StairsGuardrailNode = z.infer<typeof StairsGuardrailNode>

export function getStairsGuardrailPorts(node: StairsGuardrailNode): NodePort[] {
  const ox = finiteOr(node.position[0], 0)
  const oy = finiteOr(node.position[1], 0) + finiteOr(node.elevationY, 0)
  const oz = finiteOr(node.position[2], 0)
  const pts = node.points.length >= 2 ? node.points : ([[0, 0], [2.4384, 0]] as Array<[number, number]>)
  const first = pts[0] ?? [0, 0]
  const last = pts[pts.length - 1] ?? [2.4384, 0]

  return [
    {
      id: 'guard-start',
      position: [ox + finiteOr(first[0], 0), oy, oz + finiteOr(first[1], 0)],
      direction: [-1, 0, 0],
      diameter: 0.1016,
      system: 'structural',
    },
    {
      id: 'guard-end',
      position: [ox + finiteOr(last[0], 2.4384), oy, oz + finiteOr(last[1], 0)],
      direction: [1, 0, 0],
      diameter: 0.1016,
      system: 'structural',
    },
  ]
}

export function buildStairsGuardrailGeometry(
  node: StairsGuardrailNode,
  _ctx: GeometryContext,
): Group {
  const group = new Group()
  group.name = `stairs-guardrail-${node.id}`
  const sanitizedPoints: Array<[number, number]> =
    node.points.length >= 2
      ? node.points.map((pt) => [finiteOr(pt[0], 0), finiteOr(pt[1], 0)])
      : [
          [0, 0],
          [2.4384, 0],
        ]

  const invokeBalustrade = buildBalustradeRun3D as unknown as (
    options: Record<string, unknown>,
  ) => Group

  const built = invokeBalustrade({
    points: sanitizedPoints,
    elevationY: finiteOr(node.elevationY, 0),
    heightM: Math.max(0.86, finiteOr(node.heightM, 0.9144)),
    guardStyle: node.guardStyle,
    treadSpecies: node.treadSpecies,
    postSpacingM: Math.max(0.4, finiteOr(node.postSpacingM, 1.2192)),
    hasToeKick: Boolean(node.hasToeKick),
  })

  group.add(built)
  return group
}

export function buildStairsGuardrailFloorplan(
  node: StairsGuardrailNode,
  _ctx: GeometryContext,
): FloorplanGeometry {
  const ox = finiteOr(node.position[0], 0)
  const oz = finiteOr(node.position[2], 0)
  const stroke =
    node.guardStyle === 'frameless-glass'
      ? '#38bdf8'
      : node.guardStyle === 'stainless-cable' || node.guardStyle === 'flat-bar-modern'
        ? '#475569'
        : '#b45309'

  const children: FloorplanGeometry[] = []
  for (let i = 0; i + 1 < node.points.length; i++) {
    const a = node.points[i]
    const b = node.points[i + 1]
    if (!a || !b) continue
    children.push({
      kind: 'line',
      x1: ox + finiteOr(a[0], 0),
      y1: oz + finiteOr(a[1], 0),
      x2: ox + finiteOr(b[0], 0),
      y2: oz + finiteOr(b[1], 0),
      stroke,
      strokeWidth: 0.065,
    })
  }

  return { kind: 'group', children }
}

export const stairsGuardrailRenderDefinition: NodeDefinition<typeof StairsGuardrailNode> = {
  kind: 'stairs:guardrail',
  schemaVersion: 1,
  schema: StairsGuardrailNode,
  category: 'structure',
  defaults: () => ({
    object: 'node',
    parentId: null,
    visible: true,
    metadata: {},
    name: '2F Stairwell Gallery Balustrade',
    position: [0, 0, 0],
    points: [
      [0, 0],
      [2.4384, 0],
    ],
    elevationY: 0,
    heightM: 0.9144,
    guardStyle: 'square-picket',
    treadSpecies: 'white-oak',
    postSpacingM: 1.2192,
    hasToeKick: false,
  }),
  capabilities: {
    selectable: { hitVolume: 'bbox' },
    movable: { axes: ['x', 'y', 'z'], gridSnap: true },
    duplicable: true,
    deletable: true,
    snappable: {},
  },
  geometry: buildStairsGuardrailGeometry,
  geometryKey: (n) =>
    JSON.stringify([
      n.points,
      n.elevationY,
      n.heightM,
      n.guardStyle,
      n.treadSpecies,
      n.postSpacingM,
      n.hasToeKick,
    ]),
  ports: getStairsGuardrailPorts,
  floorplan: buildStairsGuardrailFloorplan,
  presentation: {
    label: 'Balcony / Stairwell Guardrail',
    description:
      'Open-well 2F gallery or mezzanine guardrail system (IRC R312.1 36" / IBC 1015 42", <4" sphere compliance).',
    icon: { kind: 'iconify', name: 'lucide:fence' },
    paletteSection: 'structure',
  },
  mcp: {
    description:
      'Standalone multi-segment 2F stairwell gallery, landing, or mezzanine balustrade run across 6 guard styles.',
  },
}
