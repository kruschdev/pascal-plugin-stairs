import { describe, expect, test } from 'bun:test'
import {
  INCH_M,
  IRC_STAIR_LIMITS,
  STAIRS_PLUGIN_ID,
  auditSceneEnvelope,
  auditSceneStairs,
  autopopulateStairsScene,
  buildStairsPascalBom,
  computeSegmentTransforms,
  computeStairwellOpening,
  generateStairsBom,
  generateStairsSchedulePack,
  sizeStairStringersAndTrimmers,
  solveStairGeometry,
} from '../irc'
import {
  STAIRS_CAD_CATALOG,
  buildArchitecturalStair3D,
  buildBalustradeRun3D,
  buildTrimmerHeader3D,
} from '../cad'
import { stairsAgentTools } from '../agent-tools'
import { stairsAgentOperations } from '../agent-operations'
import {
  StairsAssemblyNode,
  StairsGuardrailNode,
  StairsTrimmerHeaderNode,
  stairsRenderPlugin,
} from '../render'
import { stairsHostPanel, stairsPlugin, stairsScheduleView } from '../index'

function makeTwoStoryScene(includeStair = false) {
  const nodes: Record<string, any> = {
    site_1: {
      id: 'site_1',
      type: 'site',
      name: 'Parcel',
      children: ['bldg_1'],
      polygon: {
        points: [
          [-10, -10],
          [10, -10],
          [10, 10],
          [-10, 10],
        ],
      },
    },
    bldg_1: {
      id: 'bldg_1',
      type: 'building',
      name: 'Main Residence',
      parentId: 'site_1',
      position: [0, 0, 0],
      children: ['lvl_1', 'lvl_2'],
    },
    lvl_1: {
      id: 'lvl_1',
      type: 'level',
      name: 'First Floor',
      parentId: 'bldg_1',
      level: 0,
      height: 3.048,
      children: ['slab_1'],
    },
    lvl_2: {
      id: 'lvl_2',
      type: 'level',
      name: 'Second Floor',
      parentId: 'bldg_1',
      level: 1,
      height: 2.7432,
      children: ['slab_2'],
    },
    slab_1: {
      id: 'slab_1',
      type: 'slab',
      name: '1F Slab',
      parentId: 'lvl_1',
      elevation: 0,
      thickness: 0.2,
      polygon: [
        [-5, -5],
        [5, -5],
        [5, 5],
        [-5, 5],
      ],
      holes: [],
    },
    slab_2: {
      id: 'slab_2',
      type: 'slab',
      name: '2F Subfloor',
      parentId: 'lvl_2',
      elevation: 0,
      thickness: 0.28,
      polygon: [
        [-5, -5],
        [5, -5],
        [5, 5],
        [-5, 5],
      ],
      holes: [],
    },
  }

  if (includeStair) {
    const plan = solveStairGeometry({
      name: 'Main U-Turn Stair',
      layout: 'u-turn',
      turn: 'left',
      totalRiseM: 3.048,
      widthM: 1.0668,
      position: [-2.0, 0, -2.0],
      rotation: 0,
    })
    const segIds: string[] = []
    plan.segments.forEach((seg, idx) => {
      const id = `sseg_${idx + 1}`
      segIds.push(id)
      nodes[id] = {
        ...seg,
        id,
        type: 'stair-segment',
        parentId: 'stair_1',
      }
    })
    nodes.stair_1 = {
      ...plan.stair,
      id: 'stair_1',
      type: 'stair',
      parentId: 'lvl_1',
      children: segIds,
    }
    nodes.lvl_1.children.push('stair_1')
    const opening = computeStairwellOpening(plan, { upperLevelY: 3.048, slabThicknessM: 0.28 })
    if (opening) {
      nodes.slab_2.holes = [opening.polygon]
    }
  }
  return nodes
}

describe('@kruschdev/pascal-plugin-stairs — Solver, Headroom & Stringer Sizing', () => {
  test('solves straight, l-turn, u-turn, and winder stairs within IRC R311.7 & IBC 1011 limits', () => {
    for (const layout of ['straight', 'l-turn', 'u-turn', 'winder'] as const) {
      const plan = solveStairGeometry({
        layout,
        turn: 'right',
        totalRiseM: 3.048,
        widthM: 1.0668,
      })
      expect(plan.layout).toBe(layout)
      expect(plan.stepRiseM).toBeLessThanOrEqual(IRC_STAIR_LIMITS.maxRiserM + 1e-5)
      expect(plan.stepRiseM).toBeGreaterThanOrEqual(IRC_STAIR_LIMITS.minRiserM - 1e-5)
      expect(plan.treadDepthM).toBeGreaterThanOrEqual(IRC_STAIR_LIMITS.minTreadM - 1e-5)
      const topY = plan.worldSegments.at(-1)?.yEnd ?? 0
      expect(Math.abs(topY - 3.048)).toBeLessThan(0.01)
    }

    const ibc = solveStairGeometry({
      layout: 'u-turn',
      totalRiseM: 3.6,
      codeEdition: 'IBC-2024',
    })
    expect(ibc.stepRiseIn).toBeLessThanOrEqual(7.001)
    expect(ibc.treadDepthIn).toBeGreaterThanOrEqual(10.999)
    expect(ibc.widthM).toBeGreaterThanOrEqual(44 * INCH_M - 1e-4)
  })

  test('computes segment transforms and 6ft-8in stairwell slab cutout preserving solid walk-off', () => {
    const plan = solveStairGeometry({
      layout: 'l-turn',
      turn: 'left',
      totalRiseM: 3.048,
      position: [0, 0, -2],
    })
    const tfs = computeSegmentTransforms(plan.segments)
    expect(tfs.length).toBe(plan.segments.length)
    const cutout = computeStairwellOpening(plan, { upperLevelY: 3.048, slabThicknessM: 0.28 })
    expect(cutout).not.toBeNull()
    expect(cutout!.polygon.length).toBe(4)
  })

  test('sizes notched wood stringer throat depth and auto-upgrades undersized 2x10 stock', () => {
    const autoSized = sizeStairStringersAndTrimmers({
      stairId: 'stair_1',
      widthM: 1.0668,
      stepRiseM: 7.5 * INCH_M,
      treadDepthM: 10.5 * INCH_M,
      flights: [{ lengthM: 3.8, heightM: 2.85 }],
    })
    expect(autoSized.throatPass).toBe(true)
    expect(autoSized.effectiveThroatIn).toBeGreaterThanOrEqual(5.0)
    expect(autoSized.stringerCount).toBeGreaterThanOrEqual(3)

    const forced2x10 = sizeStairStringersAndTrimmers({
      stairId: 'stair_bad',
      widthM: 1.0,
      stepRiseM: 7.7 * INCH_M,
      treadDepthM: 10.5 * INCH_M,
      flights: [{ lengthM: 3.5, heightM: 2.9 }],
      preferredStock: '2x10',
    })
    expect(forced2x10.throatPass).toBe(false)
  })
})

describe('@kruschdev/pascal-plugin-stairs — 12-Rule IRC/IBC Auditor & Autopopulate', () => {
  test('flags STR-IRC-00 on multi-storey building without a stair and passes 0 findings once populated', () => {
    const missingNodes = makeTwoStoryScene(false)
    const failAudit = auditSceneStairs({ nodes: missingNodes })
    expect(failAudit.findings.some((f) => f.code === 'STR-IRC-00')).toBe(true)

    const compliantNodes = makeTwoStoryScene(true)
    const cleanNativeAudit = auditSceneStairs({ nodes: compliantNodes })
    expect(cleanNativeAudit.findings.length).toBe(0)

    const pop = autopopulateStairsScene(compliantNodes, {
      constructionStyle: 'housed-box-oak',
      guardStyle: 'square-picket',
      treadSpecies: 'white-oak',
    })
    expect(pop.createdNodes.some((n) => n.type === 'stairs:assembly')).toBe(true)
    expect(pop.createdNodes.some((n) => n.type === 'stairs:trimmer-header')).toBe(true)
    for (const c of pop.createdNodes) compliantNodes[c.id] = c
    for (const u of pop.updatedNodes) compliantNodes[u.id] = { ...compliantNodes[u.id], ...u.patch }

    const postPopAudit = auditSceneStairs(compliantNodes)
    expect(postPopAudit.errorCount).toBe(0)
  })

  test('audits building envelope invariants via auditSceneEnvelope', () => {
    const nodes = makeTwoStoryScene(true)
    const env = auditSceneEnvelope({ nodes })
    expect(Array.isArray(env.findings)).toBe(true)
  })
})

describe('@kruschdev/pascal-plugin-stairs — Priced BOM & CallerInjectedPart (pascal-bom/1.2)', () => {
  test('generates itemized stair BOM, schedule pack, and supports CallerInjectedPart per-node overrides', () => {
    const nodes = makeTwoStoryScene(true)
    const pop = autopopulateStairsScene(nodes)
    for (const c of pop.createdNodes) nodes[c.id] = c

    const bom = generateStairsBom(nodes)
    expect(bom.items.length).toBeGreaterThanOrEqual(4)
    expect(bom.totalMaterialCostUsd).toBeGreaterThan(500)
    expect(bom.csv).toContain('SKU')

    const baseFrag = buildStairsPascalBom(nodes)
    expect(baseFrag.plugin).toBe('custom')
    expect(baseFrag.lines.length).toBeGreaterThan(0)
    const targetLine = baseFrag.lines.find((l) => (l.provenance.nodeIds?.length ?? 0) > 0)!
    expect(targetLine).toBeDefined()

    const injectedFrag = buildStairsPascalBom(nodes, {
      injectedParts: [
        {
          partId: 'part:custom:walnut-tread-pro',
          match: {
            trade: 'structural',
            sku: targetLine.identity.sku,
            nodeIds: [targetLine.provenance.nodeIds[0]!],
          },
          product: {
            sku: 'CUST-WALNUT-TREAD-PRO',
            name: 'Custom Hand-Scraped Black Walnut Stair Package',
            manufacturer: 'Architectural Millwork Co.',
            unitMaterialUsd: targetLine.cost.unitMaterialUsd + 15,
          },
        },
      ],
    })
    expect(injectedFrag.lines.some((l) => l.identity.sku === 'CUST-WALNUT-TREAD-PRO')).toBe(true)

    const sched = generateStairsSchedulePack(nodes)
    expect(sched.flights.length).toBe(1)
    expect(sched.markdown).toContain('Stair')
  })
})

describe('@kruschdev/pascal-plugin-stairs — 3D CAD Builders, Plugin Manifest & Agent Tools', () => {
  test('builds all 24 clean-room MIT 3D CAD models with finite non-NaN vertices', () => {
    expect(STAIRS_CAD_CATALOG.length).toBe(24)
    for (const item of STAIRS_CAD_CATALOG) {
      const group = item.build()
      let meshCount = 0
      group.traverse((obj: any) => {
        if (obj.isMesh && obj.geometry) {
          meshCount += 1
          const pos = obj.geometry.attributes.position
          expect(pos).toBeDefined()
          for (let i = 0; i < pos.array.length; i++) {
            expect(Number.isFinite(pos.array[i])).toBe(true)
          }
        }
      })
      expect(meshCount).toBeGreaterThan(0)
    }
  })

  test('builds cutaway-aware multi-flight 3D stairs, balustrades, and trimmer headers across styles', () => {
    const nodes = makeTwoStoryScene(true)
    for (const style of ['oak-stringer', 'mono-steel', 'floating-cantilever', 'poured-concrete'] as const) {
      const built = buildArchitecturalStair3D(nodes.stair_1, nodes, {
        style,
        guardStyle: 'stainless-cable',
        cutawayRailSplitY: 1.5,
      })
      expect(built.totalSteps).toBeGreaterThan(10)
      expect(built.upperRailGroups.length).toBeGreaterThan(0)
    }
    const guard = buildBalustradeRun3D({
      points: [
        [0, 0],
        [2.4, 0],
        [2.4, 1.8],
      ],
      guardStyle: 'frameless-glass',
      hasToeKick: true,
    })
    expect(guard.children.length).toBeGreaterThan(0)

    const hdr = buildTrimmerHeader3D({
      openingPolygon: [
        [-0.6, 0],
        [0.6, 0],
        [0.6, 3.0],
        [-0.6, 3.0],
      ],
    })
    expect(hdr.children.length).toBeGreaterThan(0)
  })

  test('exposes valid Plugin API v1 manifests, Zod schemas, and all 8 E-016 agent operations', () => {
    expect(stairsPlugin.id).toBe(STAIRS_PLUGIN_ID)
    expect(stairsRenderPlugin.id).toBe(STAIRS_PLUGIN_ID)
    expect(stairsHostPanel.pluginId).toBe(STAIRS_PLUGIN_ID)
    expect(stairsScheduleView.pluginId).toBe(STAIRS_PLUGIN_ID)
    expect(StairsAssemblyNode.parse({}).type).toBe('stairs:assembly')
    expect(StairsGuardrailNode.parse({}).type).toBe('stairs:guardrail')
    expect(StairsTrimmerHeaderNode.parse({}).type).toBe('stairs:trimmer-header')

    const toolNames = stairsAgentTools.tools.map((t) => t.name)
    expect(toolNames.length).toBe(8)
    for (const name of toolNames) {
      expect(typeof (stairsAgentOperations as Record<string, unknown>)[name]).toBe('function')
    }

    const nodes = makeTwoStoryScene(false)
    const placed = stairsAgentOperations.stairs_solve_and_place(nodes, {
      levelId: 'lvl_1',
      upperLevelId: 'lvl_2',
      layout: 'u-turn',
      totalRiseM: 3.048,
      widthM: 1.0668,
      position: [0, 0, 0],
      cutHeadroomOpening: true,
    })
    expect(placed.ok).toBe(true)
    expect((placed.createdNodes?.length ?? 0)).toBeGreaterThanOrEqual(4)
  })
})
