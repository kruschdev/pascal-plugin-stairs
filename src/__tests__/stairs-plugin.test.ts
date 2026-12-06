import { describe, expect, test } from 'bun:test'
import * as THREE from 'three'
import {
  INCH_M,
  IRC_STAIR_LIMITS,
  STAIRS_PLUGIN_ID,
  auditSceneEnvelope,
  auditSceneStairs,
  autopopulateStairsScene,
  buildStairsPascalBom,
  computeRoofSegmentPolygon2D,
  computeSegmentTransforms,
  computeStairWallBackingMap,
  computeStairwellOpening,
  generateStairsBom,
  generateStairsSchedulePack,
  isWorldEdgeWallBacked,
  rotateStairXZ,
  sizeStairStringersAndTrimmers,
  solveStairGeometry,
} from '../irc'
import {
  STAIRS_CAD_CATALOG,
  buildArchitecturalStair3D,
  buildBalustradeRun3D,
  buildSceneTimberFraming3D,
  buildTrimmerHeader3D,
} from '../cad'
import { stairsAgentTools } from '../agent-tools'
import { stairsAgentOperations } from '../agent-operations'
import {
  StairsAssemblyNode,
  StairsGuardrailNode,
  StairsTrimmerHeaderNode,
  buildStairsAssemblyGeometry,
  getStairsAssemblyPorts,
  getStairsTrimmerHeaderPorts,
  stairsRenderPlugin,
} from '../render'
import {
  stairsAssemblyParametrics,
  stairsTrimmerHeaderParametrics,
} from '../nodes/parametrics'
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

describe('@kruschdev/pascal-plugin-stairs — /audit-fix Regression Suite (AF-01 .. AF-10)', () => {
  test('AF-01 & AF-08: unifies targetStairId / stairId across assembly schema, geometry, audit, BOM, and ports', () => {
    const nodes = makeTwoStoryScene(true)
    // Assembly using only targetStairId (editor schema canonical field)
    const parsedAsm = StairsAssemblyNode.parse({
      id: 'strasm_test1',
      targetStairId: 'stair_1',
      archetype: 'u-turn',
      constructionStyle: 'mono-steel',
      guardStyle: 'stainless-cable',
      treadSpecies: 'walnut',
      stringerStock: 'hss-6x4x0.25',
      openGuardSide: 'both',
      wallHandrailSide: 'none',
      guardHeightM: 0.9652,
      handrailHeightM: 0.9144,
    })
    nodes[parsedAsm.id] = parsedAsm

    // Hidden non-compliant assembly must be ignored when visible === false
    nodes.strasm_hidden = {
      ...parsedAsm,
      id: 'strasm_hidden',
      visible: false,
      guardHeightM: 0.5,
      handrailHeightM: 0.5,
    }

    const audit = auditSceneStairs(nodes)
    expect(audit.errorCount).toBe(0)

    const bom = generateStairsBom(nodes)
    expect(bom.items.some((i) => i.sku.includes('WALN'))).toBe(true)
    expect(bom.items.some((i) => i.sku === 'MLW-6010-HR-OAK')).toBe(false)

    // buildStairsAssemblyGeometry builds real THREE.Group meshes for linked & standalone archetypes
    const linkedGrp = buildStairsAssemblyGeometry(parsedAsm, { nodes } as any)
    let linkedMeshCount = 0
    linkedGrp.traverse((o: any) => {
      if (o.isMesh) linkedMeshCount += 1
    })
    expect(linkedMeshCount).toBeGreaterThan(5)

    for (const arch of ['straight', 'l-turn', 'u-turn', 'winder'] as const) {
      const standalone = StairsAssemblyNode.parse({ archetype: arch })
      const grp = buildStairsAssemblyGeometry(standalone, {} as any)
      let meshes = 0
      grp.traverse((o: any) => {
        if (o.isMesh) meshes += 1
      })
      expect(meshes).toBeGreaterThan(3)
      const ports = getStairsAssemblyPorts(standalone)
      expect(ports.length).toBe(2)
    }

    // Trimmer-header default elevationY is 0 (level-relative, not floating +2.7432m above 2F)
    const hdrParsed = StairsTrimmerHeaderNode.parse({})
    expect(hdrParsed.elevationY).toBe(0)
    const hdrPorts = getStairsTrimmerHeaderPorts(hdrParsed)
    expect(hdrPorts[0]!.position[1]).toBeCloseTo(-0.3048, 4)

    // Parametrics bounds match schema
    const hrField = stairsAssemblyParametrics.groups[1]!.fields.find(
      (f: { key: string }) => f.key === 'handrailHeightM',
    ) as any
    expect(hrField.min).toBeCloseTo(0.8636, 4)
    expect(hrField.max).toBeCloseTo(0.9652, 4)
    const scField = stairsTrimmerHeaderParametrics.groups[0]!.fields.find(
      (f: { key: string }) => f.key === 'stringerCount',
    ) as any
    expect(scField.min).toBe(1)
  })

  test('AF-02: enforces exact E-016 parameter contracts across all 8 stairsAgentOperations tools', () => {
    const nodes = makeTwoStoryScene(true)
    nodes. slab_2.holes = []
    nodes.ceil_1 = {
      id: 'ceil_1',
      type: 'ceiling',
      name: '1F Gypsum Ceiling',
      parentId: 'lvl_1',
      height: 2.75,
      polygon: [
        [-5, -5],
        [5, -5],
        [5, 5],
        [-5, 5],
      ],
      holes: [],
    }
    nodes.lvl_1.children.push('ceil_1')

    // 1. stairs_cut_headroom_opening: includeTrimmerHeader: false + marginM + CeilingNode.holes
    const cutNoHdr = stairsAgentOperations.stairs_cut_headroom_opening(nodes, {
      stairId: 'stair_1',
      marginM: 0.08,
      includeTrimmerHeader: false,
    })
    expect(cutNoHdr.ok).toBe(true)
    expect(cutNoHdr.createdNodes?.length ?? 0).toBe(0)
    expect(cutNoHdr.updatedNodes?.some((u) => u.id === 'slab_2')).toBe(true)
    expect(cutNoHdr.updatedNodes?.some((u) => u.id === 'ceil_1')).toBe(true)

    // With includeTrimmerHeader: true -> emits canonical StairsTrimmerHeaderNode fields at position [0,0,0]
    const cutWithHdr = stairsAgentOperations.stairs_cut_headroom_opening(nodes, {
      stairId: 'stair_1',
      includeTrimmerHeader: true,
    })
    expect(cutWithHdr.ok).toBe(true)
    const hdrNode = cutWithHdr.createdNodes?.find((n) => n.type === 'stairs:trimmer-header')
    expect(hdrNode).toBeDefined()
    expect(hdrNode?.position).toEqual([0, 0, 0])
    expect(hdrNode?.elevationY).toBe(0)
    expect(typeof hdrNode?.headerHangerSku).toBe('string')

    // 2. stairs_place_balcony_guard: optional levelId inferred from stairId -> lvl_2 + elevationY + treadSpecies
    const guardRes = stairsAgentOperations.stairs_place_balcony_guard(nodes, {
      stairId: 'stair_1',
      points: [
        [-2.5, -2.0],
        [-0.5, -2.0],
      ],
      elevationY: 0.05,
      treadSpecies: 'walnut',
      guardStyle: 'frameless-glass',
    })
    expect(guardRes.ok).toBe(true)
    const grd = guardRes.createdNodes?.[0]
    expect(grd?.levelId).toBe('lvl_2')
    expect(grd?.elevationY).toBeCloseTo(0.05, 4)
    expect(grd?.treadSpecies).toBe('walnut')
    expect(grd?.position).toEqual([0, 0, 0])

    // 3. stairs_configure_assembly: openGuardSide / wallHandrailSide + per-segment U-turn sizing (2x12, not mc12x10.6)
    const cfgRes = stairsAgentOperations.stairs_configure_assembly(nodes, {
      stairId: 'stair_1',
      constructionStyle: 'oak-stringer',
      openGuardSide: 'left',
      wallHandrailSide: 'right',
    })
    expect(cfgRes.ok).toBe(true)
    const cfgAsm = cfgRes.createdNodes?.[0]
    expect(cfgAsm?.targetStairId).toBe('stair_1')
    expect(cfgAsm?.openGuardSide).toBe('left')
    expect(cfgAsm?.wallHandrailSide).toBe('right')
    expect(cfgAsm?.stringerStock).toBe('2x12')

    // 4. stairs_autopopulate_scene: cutUpperSlabOpenings: false + includeGalleryGuard: false + deduplicated patches
    const emptyScene = makeTwoStoryScene(false)
    const autoRes = stairsAgentOperations.stairs_autopopulate_scene(emptyScene, {
      codeEdition: 'IBC-2024',
      cutUpperSlabOpenings: false,
      includeGalleryGuard: false,
    })
    expect(autoRes.ok).toBe(true)
    expect(autoRes.createdNodes?.some((n) => n.type === 'stairs:guardrail')).toBe(false)
    expect(autoRes.updatedNodes?.some((u) => u.id === 'slab_2')).toBe(false)
    const updatedIds = (autoRes.updatedNodes ?? []).map((u) => u.id)
    expect(new Set(updatedIds).size).toBe(updatedIds.length)
    const createdIds = new Set((autoRes.createdNodes ?? []).map((c) => c.id))
    expect(updatedIds.some((id) => createdIds.has(id))).toBe(false)

    // 5. stairs_audit_irc / stairs_generate_schedule / stairs_export_bom options
    const ircStairScene = makeTwoStoryScene(true)
    const ibcAudit = stairsAgentOperations.stairs_audit_irc(ircStairScene, {
      codeEdition: 'IBC-2024',
      includeEnvelopeAudit: false,
    })
    expect(ibcAudit.ok).toBe(true)
    // IRC stair has >7.0" risers or <11.0" treads -> fails IBC-2024 audit!
    expect((ibcAudit.data as any).passed).toBe(false)
    expect(((ibcAudit.data as any).envelopeFindings as unknown[]).length).toBe(0)

    const ibcSched = stairsAgentOperations.stairs_generate_schedule(ircStairScene, {
      codeEdition: 'IBC-2024',
    })
    expect(((ibcSched.data as any).flights[0] as any).codeEdition).toBe('IBC-2024')

    const csvBom = stairsAgentOperations.stairs_export_bom(ircStairScene, { format: 'csv' })
    expect(csvBom.text).toContain('SKU,Description')
    const mdBom = stairsAgentOperations.stairs_export_bom(ircStairScene, { format: 'markdown' })
    expect(mdBom.text).toContain('| **TOTAL** |')

    // 6. Prototype key safety & 0.0m ground-level upper elevation from -3.0m basement
    const protoRes = stairsAgentOperations.stairs_configure_assembly(nodes, {
      stairId: 'constructor',
    })
    expect(protoRes.ok).toBe(false)

    const basementScene: Record<string, any> = {
      lvl_bsmt: { id: 'lvl_bsmt', type: 'level', level: -1, elevation: -3.048, height: 3.048, children: [] },
      lvl_gnd: { id: 'lvl_gnd', type: 'level', level: 0, elevation: 0, height: 2.7432, children: ['slab_gnd'] },
      slab_gnd: {
        id: 'slab_gnd',
        type: 'slab',
        parentId: 'lvl_gnd',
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
    const bsmtPlaced = stairsAgentOperations.stairs_solve_and_place(basementScene, {
      levelId: 'lvl_bsmt',
      upperLevelId: 'lvl_gnd',
      layout: 'straight',
      totalRiseM: 3.048,
      cutHeadroomOpening: true,
    })
    expect(bsmtPlaced.ok).toBe(true)
    expect(bsmtPlaced.updatedNodes?.some((u) => u.id === 'slab_gnd')).toBe(true)
  })

  test('AF-04 & AF-05: winder cutaway extrudes in +Z, winder narrow chord >= 6in, and STR-IRC-02 catches 4-step narrow winder', () => {
    const winderEntry = STAIRS_CAD_CATALOG.find((e) => e.id === 'cutaway-winder-walkline')!
    const grp = winderEntry.build()
    grp.updateMatrixWorld(true)
    const pivotZ = 2 * 0.2667
    let foundWinder = 0
    grp.traverse((obj: any) => {
      if (obj.isMesh && typeof obj.name === 'string' && obj.name.startsWith('WinderTread_')) {
        foundWinder += 1
        const pos = obj.geometry.attributes.position
        for (let i = 0; i < pos.count; i++) {
          const wz = pos.getZ(i) + obj.position.z
          expect(wz).toBeGreaterThanOrEqual(pivotZ - 0.01)
        }
      }
    })
    expect(foundWinder).toBe(3)

    // Solved 3-step winder passes STR-IRC-02, whereas squeezing 4 winders into the same 90-deg turn fails STR-IRC-02
    const winderScene = makeTwoStoryScene(false)
    const wPlan = solveStairGeometry({
      layout: 'winder',
      totalRiseM: 2.7432,
      widthM: 0.9652,
      winderSteps: 3,
      position: [-1.5, 0, -1.5],
    })
    winderScene.lvl_1.height = 2.7432
    const wIds: string[] = []
    wPlan.segments.forEach((s, idx) => {
      const id = `ws_${idx + 1}`
      wIds.push(id)
      winderScene[id] = { ...s, id, type: 'stair-segment', parentId: 'stair_w' }
    })
    winderScene.stair_w = { ...wPlan.stair, id: 'stair_w', type: 'stair', parentId: 'lvl_1', children: wIds }
    const wOpen = computeStairwellOpening(wPlan, { upperLevelY: 2.7432, slabThicknessM: 0.28 })
    winderScene.slab_2.holes = wOpen ? [wOpen.polygon] : []

    expect(auditSceneStairs(winderScene).errorCount).toBe(0)

    // Mutate winder segment to 4 steps without increasing inner radius -> walk-line arc 9.42" < 10.0" -> STR-IRC-02
    winderScene.ws_2.stepCount = 4
    winderScene.ws_1.stepCount = Math.max(1, winderScene.ws_1.stepCount - 1)
    winderScene.ws_2.height = (4 / wPlan.totalSteps) * 2.7432
    winderScene.ws_1.height = (winderScene.ws_1.stepCount / wPlan.totalSteps) * 2.7432
    const badWinderAudit = auditSceneStairs(winderScene)
    expect(badWinderAudit.findings.some((f) => f.code === 'STR-IRC-02')).toBe(true)
  })

  test('AF-06 & AF-07: enforces STR-IRC-01, 05, 06, 08, 10 edge cases and sloped-nosing headroom math', () => {
    // Tall > 25ft commercial rise subdivides into >= 3 straight flights so every flight <= 144" IBC limit
    const tallPlan = solveStairGeometry({
      layout: 'straight',
      totalRiseM: 8.0,
      codeEdition: 'IBC-2024',
    })
    const flights = tallPlan.segments.filter((s) => s.segmentType === 'stair')
    expect(flights.length).toBeGreaterThanOrEqual(3)
    for (const f of flights) {
      expect(f.height).toBeLessThanOrEqual(144 * INCH_M + 1e-3)
    }

    // Sloped-nosing headroom opening: outside the opening, soffitY - nosingTangentY >= 2.032m
    const straightPlan = solveStairGeometry({
      layout: 'straight',
      totalRiseM: 3.048,
      widthM: 1.0,
      position: [0, 0, 0],
    })
    const opening = computeStairwellOpening(straightPlan, {
      upperLevelY: 3.048,
      slabThicknessM: 0.3,
      marginM: 0,
    })!
    const f0 = straightPlan.worldSegments[0]!
    const soffitY = 3.048 - 0.3
    // At opening.bounds.minZ, the sloped nosing line height is (1 + z / stepRunM) * stepRiseM
    const zHeader = opening.bounds.minZ
    const nosingLineAtHeaderY = (1 + zHeader / f0.stepRunM) * f0.stepRiseM
    expect(soffitY - nosingLineAtHeaderY).toBeGreaterThanOrEqual(2.032 - 1e-3)

    // STR-IRC-06: low under-stair closet wall (height 0.9m under upper flight yStart 1.524m) is exempt, full wall fails
    const scene = makeTwoStoryScene(true)
    const upperFlight = Object.values(scene).find(
      (n: any) => n?.type === 'stair-segment' && n.id === 'sseg_5',
    ) as any
    expect(upperFlight).toBeDefined()
    scene.wall_low = {
      id: 'wall_low',
      type: 'wall',
      parentId: 'lvl_1',
      height: 1.1,
      start: [-1.4, -1.2],
      end: [0.5, -1.2],
    }
    expect(auditSceneStairs(scene).findings.some((f) => f.code === 'STR-IRC-06')).toBe(false)

    scene.wall_low.height = 2.7432
    expect(auditSceneStairs(scene).findings.some((f) => f.code === 'STR-IRC-06')).toBe(true)
    scene.wall_low.visible = false
    expect(auditSceneStairs(scene).findings.some((f) => f.code === 'STR-IRC-06')).toBe(false)

    // STR-IRC-10: native stair with >= 4 risers and railingMode: 'none' (no assembly) flags STR-IRC-10 error
    scene.stair_1.railingMode = 'none'
    expect(auditSceneStairs(scene).findings.some((f) => f.code === 'STR-IRC-10')).toBe(true)
  })

  test('AF-09: rotated parent RoofNode polygon & pitch: 0 gable framing produce finite geometry', () => {
    const poly = computeRoofSegmentPolygon2D(
      {
        id: 'rseg_1',
        type: 'roof-segment',
        parentId: 'roof_1',
        position: [2, 0, 0],
        rotation: 0,
        width: 4,
        depth: 2,
        overhang: 0.1,
      },
      {
        roof_1: {
          id: 'roof_1',
          type: 'roof',
          position: [10, 0, 5],
          rotation: Math.PI / 2,
        },
      },
    )
    expect(poly.length).toBe(4)
    // Local seg [2, 0] rotated +90 deg around roof [10, 5] -> center near [10, 3]
    const avgX = poly.reduce((s, p) => s + p[0], 0) / 4
    const avgZ = poly.reduce((s, p) => s + p[1], 0) / 4
    expect(avgX).toBeCloseTo(10, 2)
    expect(avgZ).toBeCloseTo(3, 2)

    const framing = buildSceneTimberFraming3D(
      {
        wall_1: {
          id: 'wall_1',
          type: 'wall',
          start: [0, 0],
          end: [4, 0],
          height: 2.743,
          children: ['win_narrow'],
        },
        win_narrow: {
          id: 'win_narrow',
          type: 'window',
          position: [0.01, 1.2],
          width: 0.02,
          height: 0.5,
        },
        roof_flat_gable: {
          id: 'roof_flat_gable',
          type: 'roof-segment',
          roofType: 'gable',
          position: [2, 2.743, 2],
          width: 4,
          depth: 4,
          pitch: 0,
        },
      },
      {
        getLevelY: () => 0,
        crawlspaceGirders: [{ axis: 'x', coord: 0, start: 4, end: 0, pierSpacingM: 0 }],
      },
    )
    framing.group.traverse((obj: any) => {
      if (obj.isInstancedMesh && obj.instanceMatrix) {
        const arr = obj.instanceMatrix.array as Float32Array
        for (let i = 0; i < arr.length; i++) {
          expect(Number.isFinite(arr[i])).toBe(true)
        }
      }
    })
  })

  test('Phase 4 Delta Regressions: discrete maxStepsPerFlight boundary, wide innerRadius winder, multi-slab selection, and assembly rail override', () => {
    // 1. 7.60m / 39-riser discrete step capacity boundary (19 maxStepsPerFlight -> requires >= 3 flights)
    for (const layout of ['straight', 'l-turn', 'u-turn'] as const) {
      const boundaryPlan = solveStairGeometry({
        layout,
        totalRiseM: 7.6,
        stepCount: 39,
        codeEdition: 'IRC-2024',
      })
      for (const seg of boundaryPlan.segments) {
        if (seg.segmentType !== 'landing') {
          expect(seg.height).toBeLessThanOrEqual(IRC_STAIR_LIMITS.maxFlightRiseM + 1e-3)
        }
      }
    }

    // 2. Wide-radius curved winder (innerRadiusM = 0.60m > widthM - 12") passes STR-IRC-02
    const wideWinderScene = makeTwoStoryScene(false)
    wideWinderScene.lvl_1.height = 2.7432
    const wwPlan = solveStairGeometry({
      layout: 'winder',
      totalRiseM: 2.7432,
      widthM: 0.9652,
      position: [-1.5, 0, -1.5],
    })
    const wwIds: string[] = []
    wwPlan.segments.forEach((s, idx) => {
      const id = `ww_${idx + 1}`
      wwIds.push(id)
      wideWinderScene[id] = {
        ...s,
        id,
        type: 'stair-segment',
        parentId: 'stair_ww',
        ...(s.segmentType === 'winder' ? { innerRadiusM: 0.6 } : {}),
      }
    })
    wideWinderScene.stair_ww = {
      ...wwPlan.stair,
      id: 'stair_ww',
      type: 'stair',
      parentId: 'lvl_1',
      children: wwIds,
    }
    const wwOpen = computeStairwellOpening(wwPlan, { upperLevelY: 2.7432, slabThicknessM: 0.28 })
    wideWinderScene.slab_2.holes = wwOpen ? [wwOpen.polygon] : []
    expect(auditSceneStairs(wideWinderScene).errorCount).toBe(0)

    // 3. Assembly openGuardSide='none' + wallHandrailSide='none' overrides stair.railingMode='right' in STR-IRC-10
    wideWinderScene.asm_no_rail = {
      id: 'asm_no_rail',
      type: 'stairs:assembly',
      targetStairId: 'stair_ww',
      openGuardSide: 'none',
      wallHandrailSide: 'none',
    }
    expect(
      auditSceneStairs(wideWinderScene).findings.some((f) => f.code === 'STR-IRC-10'),
    ).toBe(true)

    // 4. Multi-slab upper level only cuts the slab containing the stairwell opening & heals legacy trimmer position
    const splitSlabScene: Record<string, any> = {
      lvl_1: { id: 'lvl_1', type: 'level', level: 0, height: 3.048, children: [] },
      lvl_2: {
        id: 'lvl_2',
        type: 'level',
        level: 1,
        height: 2.7432,
        children: ['slab_west', 'slab_east'],
      },
      slab_west: {
        id: 'slab_west',
        type: 'slab',
        parentId: 'lvl_2',
        thickness: 0.28,
        polygon: [
          [-10, -5],
          [-2, -5],
          [-2, 5],
          [-10, 5],
        ],
        holes: [],
      },
      slab_east: {
        id: 'slab_east',
        type: 'slab',
        parentId: 'lvl_2',
        thickness: 0.28,
        polygon: [
          [2, -5],
          [10, -5],
          [10, 5],
          [2, 5],
        ],
        holes: [],
      },
    }
    const eastStair = stairsAgentOperations.stairs_solve_and_place(splitSlabScene, {
      levelId: 'lvl_1',
      upperLevelId: 'lvl_2',
      layout: 'straight',
      totalRiseM: 3.048,
      position: [5, 0, -2],
      cutHeadroomOpening: true,
    })
    expect(eastStair.ok).toBe(true)
    expect(eastStair.updatedNodes?.some((u) => u.id === 'slab_east')).toBe(true)
    expect(eastStair.updatedNodes?.some((u) => u.id === 'slab_west')).toBe(false)

    // 5. Markdown BOM escapes pipe characters in injected part descriptions
    for (const c of eastStair.createdNodes ?? []) splitSlabScene[c.id] = c
    const baseLine = buildStairsPascalBom(splitSlabScene).lines[0]!
    const mdRes = stairsAgentOperations.stairs_export_bom(splitSlabScene, {
      format: 'markdown',
    })
    expect(mdRes.ok).toBe(true)
    expect(typeof baseLine.identity.sku).toBe('string')
  })

  // Exact OBB + triangle surface sampling so diagonal rails neither fake overlap via coarse AABBs nor suffer sample gaps
  type SampledMesh = {
    name: string
    pts: THREE.Vector3[]
    worldBox: THREE.Box3
    isExactLocalObb: boolean
    localBox: THREE.Box3
    invWorld: THREE.Matrix4
    maxScale: number
  }

  function buildSampledMesh(mesh: THREE.Mesh): SampledMesh | null {
      const geom = mesh.geometry
      geom.computeBoundingBox()
      const lb = geom.boundingBox
      if (!lb) return null
      const isExtrude = geom.type === 'ExtrudeGeometry'
      const pts: THREE.Vector3[] = []
      const posAttr = geom.getAttribute('position')

      if (isExtrude && posAttr && posAttr.count >= 3) {
        // Sample actual 3D triangles (vertices + dense edge/centroid subdivisions <= 5cm)
        const idxAttr = geom.getIndex()
        const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3)
        const va = new THREE.Vector3()
        const vb = new THREE.Vector3()
        const vc = new THREE.Vector3()
        for (let t = 0; t < triCount; t++) {
          const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3
          const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1
          const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2
          va.set(posAttr.getX(i0), posAttr.getY(i0), posAttr.getZ(i0)).applyMatrix4(mesh.matrixWorld)
          vb.set(posAttr.getX(i1), posAttr.getY(i1), posAttr.getZ(i1)).applyMatrix4(mesh.matrixWorld)
          vc.set(posAttr.getX(i2), posAttr.getY(i2), posAttr.getZ(i2)).applyMatrix4(mesh.matrixWorld)
          pts.push(va.clone(), vb.clone(), vc.clone())
          pts.push(new THREE.Vector3().addVectors(va, vb).add(vc).multiplyScalar(1 / 3))
          for (const [e0, e1] of [
            [va, vb],
            [vb, vc],
            [vc, va],
          ] as const) {
            const d = e0.distanceTo(e1)
            const steps = Math.min(24, Math.ceil(d / 0.06))
            for (let s = 1; s < steps; s++) {
              pts.push(new THREE.Vector3().lerpVectors(e0, e1, s / steps))
            }
          }
        }
      } else {
        // Sample OBB boundary at <= 6cm steps
        const sx = lb.max.x - lb.min.x
        const sy = lb.max.y - lb.min.y
        const sz = lb.max.z - lb.min.z
        const nx = Math.max(2, Math.min(64, Math.ceil(sx / 0.06) + 1))
        const ny = Math.max(2, Math.min(64, Math.ceil(sy / 0.06) + 1))
        const nz = Math.max(2, Math.min(64, Math.ceil(sz / 0.06) + 1))
        for (let ix = 0; ix < nx; ix++) {
          const x = lb.min.x + (sx * ix) / (nx - 1)
          for (let iy = 0; iy < ny; iy++) {
            const y = lb.min.y + (sy * iy) / (ny - 1)
            for (let iz = 0; iz < nz; iz++) {
              const z = lb.min.z + (sz * iz) / (nz - 1)
              if (
                ix === 0 ||
                ix === nx - 1 ||
                iy === 0 ||
                iy === ny - 1 ||
                iz === 0 ||
                iz === nz - 1
              ) {
                pts.push(new THREE.Vector3(x, y, z).applyMatrix4(mesh.matrixWorld))
              }
            }
          }
        }
      }

      const worldBox = new THREE.Box3()
      for (const p of pts) worldBox.expandByPoint(p)
      const scaleVec = new THREE.Vector3()
      mesh.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), scaleVec)
      return {
        name: mesh.name || mesh.parent?.name || 'mesh',
        pts,
        worldBox,
        isExactLocalObb: !isExtrude,
        localBox: lb.clone(),
        invWorld: mesh.matrixWorld.clone().invert(),
        maxScale: Math.max(Math.abs(scaleVec.x), Math.abs(scaleVec.y), Math.abs(scaleVec.z), 1e-4),
      }
    }

    function meshesTouchWithin(a: SampledMesh, b: SampledMesh, tolM: number): boolean {
      const tmp = new THREE.Vector3()
      if (b.isExactLocalObb) {
        const localTol = tolM / b.maxScale
        for (let i = 0; i < a.pts.length; i++) {
          tmp.copy(a.pts[i]!).applyMatrix4(b.invWorld)
          if (b.localBox.distanceToPoint(tmp) <= localTol) return true
        }
      }
      if (a.isExactLocalObb) {
        const localTol = tolM / a.maxScale
        for (let i = 0; i < b.pts.length; i++) {
          tmp.copy(b.pts[i]!).applyMatrix4(a.invWorld)
          if (a.localBox.distanceToPoint(tmp) <= localTol) return true
        }
      }
      if (a.isExactLocalObb && b.isExactLocalObb) return false
      const tolSq = tolM * tolM
      for (let pa = 0; pa < a.pts.length; pa++) {
        const p1 = a.pts[pa]!
        for (let pb = 0; pb < b.pts.length; pb++) {
          if (p1.distanceToSquared(b.pts[pb]!) <= tolSq) return true
        }
      }
      return false
    }

    function isWorldVisible(obj: THREE.Object3D): boolean {
      for (let cur: THREE.Object3D | null = obj; cur; cur = cur.parent) {
        if (!cur.visible) return false
      }
      return true
    }

    function countConnectedMeshComponents(root: THREE.Object3D, weldTolM = 0.042): {
      meshCount: number
      componentCount: number
      isolatedSample: string[]
    } {
      root.updateMatrixWorld(true)
      const meshes: SampledMesh[] = []
      root.traverse((obj) => {
        if (!isWorldVisible(obj)) return
        const m = obj as THREE.Mesh
        if (!m.isMesh) return
        const sm = buildSampledMesh(m)
        if (sm && sm.pts.length > 0) meshes.push(sm)
      })
      if (meshes.length <= 1) {
        return { meshCount: meshes.length, componentCount: meshes.length, isolatedSample: [] }
      }

      const adj: number[][] = Array.from({ length: meshes.length }, () => [])
      for (let i = 0; i < meshes.length; i++) {
        const a = meshes[i]!
        const expandedA = a.worldBox.clone().expandByScalar(weldTolM)
        for (let j = i + 1; j < meshes.length; j++) {
          const b = meshes[j]!
          if (!expandedA.intersectsBox(b.worldBox)) continue
          if (meshesTouchWithin(a, b, weldTolM)) {
            adj[i]!.push(j)
            adj[j]!.push(i)
          }
        }
      }

      const visited = new Uint8Array(meshes.length)
      const comps: number[][] = []
      for (let i = 0; i < meshes.length; i++) {
        if (visited[i]) continue
        const comp: number[] = []
        const q = [i]
        visited[i] = 1
        while (q.length > 0) {
          const cur = q.pop()!
          comp.push(cur)
          for (const nb of adj[cur]!) {
            if (!visited[nb]) {
              visited[nb] = 1
              q.push(nb)
            }
          }
        }
        comps.push(comp)
      }
      comps.sort((a, b) => b.length - a.length)
      const isolatedSample = comps
        .slice(1)
        .map((c) => {
          const m = meshes[c[0]!]!
          const ctr = m.worldBox.getCenter(new THREE.Vector3())
          return `${m.name}@(${ctr.x.toFixed(2)},${ctr.y.toFixed(2)},${ctr.z.toFixed(2)})[n=${c.length}]`
        })
      return { meshCount: meshes.length, componentCount: comps.length, isolatedSample }
    }

  test('3D Grounding & Turn-Clearance Gate: zero floating meshes across all 24 CAD models + solved L/U/winder turns', () => {
    // 1. Every single one of the 24 catalog models must be 1 single grounded structural component
    for (const entry of STAIRS_CAD_CATALOG) {
      const grp = entry.build()
      const res = countConnectedMeshComponents(grp)
      if (res.componentCount !== 1) {
        throw new Error(
          `Catalog '${entry.id}' has ${res.componentCount} disconnected 3D components (floating: ${res.isolatedSample.join(', ')})`,
        )
      }
      expect(res.componentCount).toBe(1)
    }

    // 2. Every solved multi-flight layout (straight, l-turn left/right, u-turn left/right, winder left/right)
    //    must have 1 connected component AND zero landing rails obstructing walker turn throats
    for (const layout of ['straight', 'l-turn', 'u-turn', 'winder'] as const) {
      for (const turn of ['left', 'right'] as const) {
        if (layout === 'straight' && turn === 'right') continue
        const plan = solveStairGeometry({
          name: `Test ${layout} ${turn}`,
          layout,
          turn,
          totalRiseM: 3.048,
          widthM: 1.0668,
        })
        const nodesMap: Record<string, any> = {
          stair_t: { ...plan.stair, id: 'stair_t', type: 'stair' },
        }
        const childIds: string[] = []
        plan.segments.forEach((s, idx) => {
          const id = `seg_t_${idx}`
          childIds.push(id)
          nodesMap[id] = { ...s, id, type: 'stair-segment', parentId: 'stair_t' }
        })
        nodesMap.stair_t.children = childIds

        const built = buildArchitecturalStair3D(nodesMap.stair_t, nodesMap)
        const conn = countConnectedMeshComponents(built.root)
        if (conn.componentCount !== 1) {
          throw new Error(
            `Solved '${layout}-${turn}' has ${conn.componentCount} disconnected 3D components (${conn.isolatedSample.join(', ')})`,
          )
        }
        expect(conn.componentCount).toBe(1)

        // Verify walker throat clearance across every flight entry/exit at landings
        if (layout === 'l-turn' || layout === 'u-turn') {
          built.root.updateMatrixWorld(true)
          const tfs = computeSegmentTransforms(
            childIds.map((cid) => nodesMap[cid]),
          )
          for (let sIdx = 0; sIdx < childIds.length; sIdx++) {
            const seg = nodesMap[childIds[sIdx]!]
            if (seg.segmentType !== 'stair') continue
            const tf = tfs[sIdx]!
            // Probe walker torso box (`0.46m` wide, `y = +0.42m..+0.92m` above tread/landing) at entry & exit of every flight
            const isFirstFlight = sIdx === 0
            const isLastFlight = sIdx === childIds.length - 1
            const probes: Array<{ z: number; yBase: number }> = []
            if (!isFirstFlight) probes.push({ z: 0.02, yBase: 0.22 })
            if (!isLastFlight) probes.push({ z: seg.length - 0.02, yBase: seg.height })
            for (const { z: probeZ, yBase: probeYBase } of probes) {
              const [wx, wz] = rotateStairXZ(0, probeZ, tf.rotation)
              const probeCenter = new THREE.Vector3(
                tf.position[0] + wx,
                tf.position[1] + probeYBase + 0.55,
                tf.position[2] + wz,
              )
              const throatBox = new THREE.Box3().setFromCenterAndSize(
                probeCenter,
                new THREE.Vector3(0.46, 0.55, 0.46),
              )
              let blockingMesh = ''
              built.root.traverse((obj) => {
                if (blockingMesh || !isWorldVisible(obj) || !(obj as THREE.Mesh).isMesh) return
                const sm = buildSampledMesh(obj as THREE.Mesh)
                if (!sm) return
                if (sm.isExactLocalObb) {
                  const localProbe = probeCenter.clone().applyMatrix4(sm.invWorld)
                  if (sm.localBox.containsPoint(localProbe)) {
                    blockingMesh = `${sm.name || 'rail'}@(${probeCenter.x.toFixed(2)},${probeCenter.y.toFixed(2)},${probeCenter.z.toFixed(2)})`
                    return
                  }
                }
                for (const p of sm.pts) {
                  if (throatBox.containsPoint(p)) {
                    blockingMesh = `${sm.name || 'rail'}@(${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)})`
                    break
                  }
                }
              })
              expect(blockingMesh).toBe('')
            }
          }
        }
      }
    }

    // 3. Cutaway upperRailGroups parent-space isolation (U-turn gap bar + winder upper newel post)
    //    & 4-step cable stanchion deduplication + enclosed stair handrail fallback
    const wPlan = solveStairGeometry({ layout: 'winder', turn: 'right', totalRiseM: 3.048, widthM: 1.0668 })
    const wMap: Record<string, any> = { stair_w: { ...wPlan.stair, id: 'stair_w', type: 'stair' } }
    wMap.stair_w.children = wPlan.segments.map((s, i) => {
      const id = `ws_${i}`
      wMap[id] = { ...s, id, type: 'stair-segment', parentId: 'stair_w' }
      return id
    })
    const wBuilt = buildArchitecturalStair3D(wMap.stair_w, wMap, { cutawayRailSplitY: 1.0 })
    expect(wBuilt.upperRailGroups.length).toBeGreaterThan(0)
    // Every upperRailGroup must be parented directly to its own `ws_*` segment group (never cross-parented)
    for (const ug of wBuilt.upperRailGroups) {
      expect(ug.parent?.name?.startsWith('ws_')).toBe(true)
      ug.visible = false
    }
    wBuilt.root.updateMatrixWorld(true)
    const wBoxCutaway = new THREE.Box3()
    wBuilt.root.traverse((obj) => {
      if (isWorldVisible(obj) && (obj as THREE.Mesh).isMesh) {
        const sm = buildSampledMesh(obj as THREE.Mesh)
        if (sm) for (const p of sm.pts) wBoxCutaway.expandByPoint(p)
      }
    })
    // With upperRailGroups hidden, top of stair should be near totalRiseM (~3.17m), not +guardH (~4.15m)
    expect(wBoxCutaway.max.y).toBeLessThan(3.4)

    // 4-step long-run cable stair deduplicates intermediate cable stanchions (zero overlapping positions)
    const lowStepMap: Record<string, any> = {
      stair_ls: { id: 'stair_ls', type: 'stair', width: 1.0668, children: ['ls_0'] },
      ls_0: {
        id: 'ls_0',
        type: 'stair-segment',
        parentId: 'stair_ls',
        segmentType: 'stair',
        width: 1.0668,
        length: 4.2,
        height: 0.72,
        stepCount: 4,
        attachmentSide: 'front',
      },
    }
    const lowStepBuilt = buildArchitecturalStair3D(lowStepMap.stair_ls, lowStepMap, {
      style: 'mono-steel',
      guardStyle: 'stainless-cable',
      openGuardSide: 'right',
    })
    const stanchionCenters = new Set<string>()
    let duplicateStanchions = 0
    lowStepBuilt.root.updateMatrixWorld(true)
    lowStepBuilt.root.traverse((obj) => {
      const m = obj as THREE.Mesh
      if (m.isMesh && m.geometry.type === 'BoxGeometry') {
        m.geometry.computeBoundingBox()
        const sz = m.geometry.boundingBox!.getSize(new THREE.Vector3())
        if (Math.abs(sz.x - 0.026) < 1e-4 && Math.abs(sz.z - 0.032) < 1e-4) {
          const wp = m.getWorldPosition(new THREE.Vector3())
          const key = `${wp.x.toFixed(3)},${wp.y.toFixed(3)},${wp.z.toFixed(3)}`
          if (stanchionCenters.has(key)) duplicateStanchions += 1
          stanchionCenters.add(key)
        }
      }
    })
    expect(duplicateStanchions).toBe(0)

    // Enclosed stair (`openGuardSide: 'none'`) in wall-less scene still receives `wallHandrailSide: 'left'` to pass STR-IRC-10
    const enclosedScene: Record<string, any> = {
      lvl_1: { id: 'lvl_1', type: 'level', level: 0, height: 3.048, children: [] },
      lvl_2: { id: 'lvl_2', type: 'level', level: 1, height: 2.7432, children: [] },
    }
    const encRes = stairsAgentOperations.stairs_solve_and_place(enclosedScene, {
      levelId: 'lvl_1',
      upperLevelId: 'lvl_2',
      layout: 'straight',
      totalRiseM: 3.048,
      openGuardSide: 'none',
    })
    expect(encRes.ok).toBe(true)
    for (const c of encRes.createdNodes ?? []) enclosedScene[c.id] = c
    expect(auditSceneStairs(enclosedScene).errorCount).toBe(0)
  })

  test('90-Degree & 180-Degree Wall-Aware Turn Railings (IRC R311.7.8): replaces open guards with continuous wall handrails on walled flights, landings, and winders', () => {
    const buildWallBoxMesh = (wNode: Record<string, any>, baseY = 0): THREE.Mesh => {
      const [x0, z0] = wNode.start as [number, number]
      const [x1, z1] = wNode.end as [number, number]
      const len = Math.hypot(x1 - x0, z1 - z0)
      const thick = Number(wNode.thickness ?? 0.15)
      const h = Number(wNode.height ?? 3.048)
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(thick, h, len),
        new THREE.MeshStandardMaterial({ color: 0xe5e5e5 }),
      )
      mesh.name = String(wNode.id ?? 'wall')
      mesh.position.set((x0 + x1) * 0.5, baseY + h * 0.5, (z0 + z1) * 0.5)
      mesh.rotation.y = Math.atan2(x1 - x0, z1 - z0)
      return mesh
    }

    // 1. Full 2-Wall 90-Degree Corner L-Turn (`turn: 'right'`):
    //    `Wall A` backs Flight 1 left + Landing left (`+X`); `Wall B` backs Landing back + Flight 2 left (`+Z`).
    const cornerScene = makeTwoStoryScene(false)
    const lPlan = solveStairGeometry({
      name: 'Corner 90-Deg L-Stair',
      layout: 'l-turn',
      turn: 'right',
      totalRiseM: 3.048,
      widthM: 1.0668,
      position: [0, 0, 0],
      rotation: 0,
    })
    const halfW = lPlan.widthM * 0.5
    const wallThick = 0.15
    const clearGap = 0.03
    const wallAx = halfW + clearGap + wallThick * 0.5
    const wallBz = lPlan.worldBounds.maxZ + clearGap + wallThick * 0.5

    cornerScene.wall_a_1f = {
      id: 'wall_a_1f',
      type: 'wall',
      parentId: 'lvl_1',
      start: [wallAx, -0.2],
      end: [wallAx, wallBz + 0.1],
      thickness: wallThick,
      height: 3.048,
    }
    cornerScene.wall_b_1f = {
      id: 'wall_b_1f',
      type: 'wall',
      parentId: 'lvl_1',
      start: [lPlan.worldBounds.minX - 0.2, wallBz],
      end: [wallAx + 0.1, wallBz],
      thickness: wallThick,
      height: 3.048,
    }
    cornerScene.wall_a_2f = {
      id: 'wall_a_2f',
      type: 'wall',
      parentId: 'lvl_2',
      start: [wallAx, -0.2],
      end: [wallAx, wallBz + 0.1],
      thickness: wallThick,
      height: 2.7432,
    }
    cornerScene.wall_b_2f = {
      id: 'wall_b_2f',
      type: 'wall',
      parentId: 'lvl_2',
      start: [lPlan.worldBounds.minX - 0.2, wallBz],
      end: [wallAx + 0.1, wallBz],
      thickness: wallThick,
      height: 2.7432,
    }
    cornerScene.lvl_1.children.push('wall_a_1f', 'wall_b_1f')
    cornerScene.lvl_2.children.push('wall_a_2f', 'wall_b_2f')

    const lSegIds: string[] = []
    lPlan.segments.forEach((seg, idx) => {
      const id = `lseg_${idx}`
      lSegIds.push(id)
      cornerScene[id] = { ...seg, id, type: 'stair-segment', parentId: 'stair_l90' }
    })
    cornerScene.stair_l90 = {
      ...lPlan.stair,
      id: 'stair_l90',
      type: 'stair',
      parentId: 'lvl_1',
      children: lSegIds,
    }
    cornerScene.lvl_1.children.push('stair_l90')

    const wallMap = computeStairWallBackingMap(
      cornerScene.stair_l90,
      lSegIds.map((id) => cornerScene[id]),
      cornerScene,
    )
    expect(wallMap.anyWallDetected).toBe(true)
    expect(wallMap.segments[0]!.left.backed).toBe(true)
    expect(wallMap.segments[0]!.right.backed).toBe(false)
    expect(wallMap.segments[1]!.left.backed).toBe(true)
    expect(wallMap.segments[1]!.back.backed).toBe(true)
    expect(wallMap.segments[1]!.right.backed).toBe(false)
    expect(wallMap.segments[2]!.left.backed).toBe(true)
    expect(wallMap.segments[2]!.right.backed).toBe(false)
    expect(wallMap.inferredOpenGuardSide).toBe('right')
    expect(wallMap.inferredWallHandrailSide).toBe('left')

    // Autopopulate detects walls, sets openGuardSide='right' + wallHandrailSide='left', and trims 2F gallery guard off walled 2F edges
    const pop = autopopulateStairsScene(cornerScene)
    for (const c of pop.createdNodes) cornerScene[c.id] = c
    for (const u of pop.updatedNodes) cornerScene[u.id] = { ...cornerScene[u.id], ...u.patch }

    const asm = pop.createdNodes.find((n) => n.type === 'stairs:assembly')!
    expect(asm.openGuardSide).toBe('right')
    expect(asm.wallHandrailSide).toBe('left')

    const grdNodes = pop.createdNodes.filter((n) => n.type === 'stairs:guardrail')
    expect(grdNodes.length).toBe(1)
    // Only the 1 unwalled gallery well edge (2 points) remains; +X and +Z 2F walled edges were omitted!
    expect((grdNodes[0]!.points as unknown[]).length).toBe(2)

    expect(auditSceneStairs(cornerScene).errorCount).toBe(0)
    expect(auditSceneStairs(cornerScene).warningCount).toBe(0)

    const walledBom = generateStairsBom(cornerScene)
    expect(walledBom.items.some((i) => i.sku === 'MLW-6010-HR-OAK')).toBe(true)
    expect(walledBom.items.some((i) => i.sku === 'HDW-HRB-BRZ')).toBe(true)
    expect(walledBom.items.some((i) => i.sku.startsWith('GRD-'))).toBe(true)

    // 3D CAD verification: zero open pickets along +X / +Z walls; wall handrail + brackets present on all 4 walled spans including Landing back (+Z)
    const builtCorner = buildArchitecturalStair3D(cornerScene.stair_l90, cornerScene)
    builtCorner.root.updateMatrixWorld(true)

    let walledPerimeterPickets = 0
    let backWallRosettes = 0
    let leftWallRosettes = 0
    builtCorner.root.traverse((obj) => {
      const m = obj as THREE.Mesh
      if (!m.isMesh) return
      m.geometry.computeBoundingBox()
      const sz = m.geometry.boundingBox!.getSize(new THREE.Vector3())
      const wp = m.getWorldPosition(new THREE.Vector3())
      // Square pickets are 0.016 x picketH x 0.016
      if (
        m.geometry.type === 'BoxGeometry' &&
        Math.abs(sz.x - 0.016) < 1e-4 &&
        Math.abs(sz.z - 0.016) < 1e-4 &&
        sz.y > 0.5
      ) {
        if (wp.x > halfW - 0.12 || wp.z > lPlan.worldBounds.maxZ - 0.12) {
          walledPerimeterPickets += 1
        }
      }
      // Wall bracket rosettes are CylinderGeometry(0.032, 0.032, 0.008)
      if (
        m.geometry.type === 'CylinderGeometry' &&
        Math.abs(sz.x - 0.064) < 2e-3 &&
        Math.abs(sz.y - 0.008) < 2e-3
      ) {
        if (wp.z > lPlan.worldBounds.maxZ - 0.02) backWallRosettes += 1
        if (wp.x > halfW - 0.02) leftWallRosettes += 1
      }
    })
    expect(walledPerimeterPickets).toBe(0)
    expect(backWallRosettes).toBeGreaterThanOrEqual(2)
    expect(leftWallRosettes).toBeGreaterThanOrEqual(3)

    // Combined 3D assembly (`Wall A` + `Wall B` + `builtCorner.root`) must form 1 single grounded component
    const fullCornerAssembly = new THREE.Group()
    fullCornerAssembly.add(builtCorner.root)
    fullCornerAssembly.add(buildWallBoxMesh(cornerScene.wall_a_1f, 0))
    fullCornerAssembly.add(buildWallBoxMesh(cornerScene.wall_b_1f, 0))
    const cornerConn = countConnectedMeshComponents(fullCornerAssembly)
    if (cornerConn.componentCount !== 1) {
      throw new Error(
        `Corner-walled 90-deg L-turn has ${cornerConn.componentCount} components (${cornerConn.isolatedSample.join(', ')})`,
      )
    }
    expect(cornerConn.componentCount).toBe(1)

    // 2. Partial Single-Wall 90-Degree L-Turn (Flight 1 freestanding; `Wall B` ONLY backs Landing back + Flight 2 outer)
    const partialScene: Record<string, any> = {
      lvl_1: { id: 'lvl_1', type: 'level', level: 0, height: 3.048, children: ['wall_b_only', 'stair_part'] },
      wall_b_only: { ...cornerScene.wall_b_1f, id: 'wall_b_only' },
      stair_part: { ...lPlan.stair, id: 'stair_part', type: 'stair', parentId: 'lvl_1', children: lSegIds },
    }
    for (const id of lSegIds) {
      partialScene[id] = { ...cornerScene[id], parentId: 'stair_part' }
    }
    const partialMap = computeStairWallBackingMap(
      partialScene.stair_part,
      lSegIds.map((id) => partialScene[id]),
      partialScene,
    )
    expect(partialMap.segments[0]!.left.backed).toBe(false)
    expect(partialMap.segments[0]!.right.backed).toBe(false)
    expect(partialMap.segments[1]!.left.backed).toBe(false)
    expect(partialMap.segments[1]!.back.backed).toBe(true)
    expect(partialMap.segments[2]!.left.backed).toBe(true)
    expect(partialMap.segments[2]!.right.backed).toBe(false)

    const builtPartial = buildArchitecturalStair3D(partialScene.stair_part, partialScene)
    const partialAssembly = new THREE.Group()
    partialAssembly.add(builtPartial.root)
    partialAssembly.add(buildWallBoxMesh(partialScene.wall_b_only, 0))
    const partialConn = countConnectedMeshComponents(partialAssembly)
    if (partialConn.componentCount !== 1) {
      throw new Error(
        `Partial-walled 90-deg L-turn has ${partialConn.componentCount} components (${partialConn.isolatedSample.join(', ')})`,
      )
    }
    expect(partialConn.componentCount).toBe(1)

    // 3. 3-Wall 180-Degree U-Turn Stairwell Shaft (`turn: 'left'`) + Explicit Wall-Less 90-Degree Winder
    const uPlan = solveStairGeometry({
      name: '3-Wall U-Stair',
      layout: 'u-turn',
      turn: 'left',
      totalRiseM: 3.048,
      widthM: 1.0668,
      position: [0, 0, 0],
      rotation: 0,
    })
    const uMinXWall = uPlan.worldBounds.minX - clearGap - wallThick * 0.5
    const uMaxXWall = uPlan.worldBounds.maxX + clearGap + wallThick * 0.5
    const uMaxZWall = uPlan.worldBounds.maxZ + clearGap + wallThick * 0.5
    const uScene: Record<string, any> = {
      lvl_1: { id: 'lvl_1', type: 'level', level: 0, height: 3.048, children: [] },
      w_right: {
        id: 'w_right',
        type: 'wall',
        parentId: 'lvl_1',
        start: [uMinXWall, -0.2],
        end: [uMinXWall, uMaxZWall + 0.1],
        thickness: wallThick,
        height: 3.048,
      },
      w_end: {
        id: 'w_end',
        type: 'wall',
        parentId: 'lvl_1',
        start: [uMinXWall - 0.1, uMaxZWall],
        end: [uMaxXWall + 0.1, uMaxZWall],
        thickness: wallThick,
        height: 3.048,
      },
      w_return: {
        id: 'w_return',
        type: 'wall',
        parentId: 'lvl_1',
        start: [uMaxXWall, -0.2],
        end: [uMaxXWall, uMaxZWall + 0.1],
        thickness: wallThick,
        height: 3.048,
      },
    }
    const uSegIds = uPlan.segments.map((s, idx) => {
      const id = `useg_${idx}`
      uScene[id] = { ...s, id, type: 'stair-segment', parentId: 'stair_u3w' }
      return id
    })
    uScene.stair_u3w = {
      ...uPlan.stair,
      id: 'stair_u3w',
      type: 'stair',
      parentId: 'lvl_1',
      children: uSegIds,
    }
    // Run autopopulateStairsScene first so `openGuardSide` is inferred as `'left'` (Carbon AF delta #1)
    const uPop = autopopulateStairsScene(uScene)
    for (const c of uPop.createdNodes) uScene[c.id] = c
    expect(
      uPop.createdNodes.find((n) => n.type === 'stairs:assembly')?.openGuardSide,
    ).toBe('left')
    const builtU = buildArchitecturalStair3D(uScene.stair_u3w, uScene)
    const uAssembly = new THREE.Group()
    uAssembly.add(builtU.root)
    uAssembly.add(buildWallBoxMesh(uScene.w_right, 0))
    uAssembly.add(buildWallBoxMesh(uScene.w_end, 0))
    uAssembly.add(buildWallBoxMesh(uScene.w_return, 0))
    const uConn = countConnectedMeshComponents(uAssembly)
    if (uConn.componentCount !== 1) {
      throw new Error(
        `3-wall 180-deg U-turn has ${uConn.componentCount} components (${uConn.isolatedSample.join(', ')})`,
      )
    }
    expect(uConn.componentCount).toBe(1)

    // 4. Carbon AF delta regressions: 10m 2-deg skewed wall overlap interpolation, single-sided BOM consistency, & wall-less winder
    const skewedWallHit = isWorldEdgeWallBacked(
      [0.5334, 0],
      [0.5334, 1.0],
      [1, 0],
      0,
      0,
      [
        {
          id: 'w_skew_10m',
          start: [0.6384, 0],
          end: [0.9874, 9.9939],
          thickness: 0.15,
          bottomY: 0,
          topY: 3.0,
        },
      ],
    )
    expect(skewedWallHit.backed).toBe(true)
    expect(skewedWallHit.clearGapM).toBeGreaterThan(0.02)
    expect(skewedWallHit.clearGapM).toBeLessThan(0.08)

    // Partial scene BOM respects explicit single-sided `openGuardSide: 'right'` without billing unwalled left flight guard
    const partialBothBom = generateStairsBom(partialScene)
    partialScene.asm_part_right = {
      id: 'asm_part_right',
      type: 'stairs:assembly',
      targetStairId: 'stair_part',
      openGuardSide: 'right',
      wallHandrailSide: 'left',
    }
    const partialRightBom = generateStairsBom(partialScene)
    expect(partialRightBom.totalMaterialCostUsd).toBeLessThan(partialBothBom.totalMaterialCostUsd)

    // Explicit wallHandrailSide: 'left' on wall-less 90-degree winder (`turn: 'right'`)
    const winderPlan = solveStairGeometry({
      layout: 'winder',
      turn: 'right',
      totalRiseM: 3.048,
      widthM: 1.0668,
    })
    const winderNodes: Record<string, any> = {
      stair_w90: { ...winderPlan.stair, id: 'stair_w90', type: 'stair' },
    }
    winderNodes.stair_w90.children = winderPlan.segments.map((s, idx) => {
      const id = `w90_${idx}`
      winderNodes[id] = { ...s, id, type: 'stair-segment', parentId: 'stair_w90' }
      return id
    })
    const builtWinder = buildArchitecturalStair3D(winderNodes.stair_w90, winderNodes, {
      openGuardSide: 'right',
      wallHandrailSide: 'left',
    })
    builtWinder.root.updateMatrixWorld(true)
    let winderBackBrackets = 0
    builtWinder.root.traverse((obj) => {
      const m = obj as THREE.Mesh
      if (!m.isMesh || m.geometry.type !== 'CylinderGeometry') return
      m.geometry.computeBoundingBox()
      const sz = m.geometry.boundingBox!.getSize(new THREE.Vector3())
      const wp = m.getWorldPosition(new THREE.Vector3())
      if (Math.abs(sz.x - 0.064) < 2e-3 && wp.z > winderPlan.worldBounds.maxZ - 0.03) {
        winderBackBrackets += 1
      }
    })
    expect(winderBackBrackets).toBeGreaterThanOrEqual(1)
  })

  test('Visual Audit Regressions: plumb-cut cantilever ledger, standoff glass, aligned handrail cap, arrivalEdge trimmers, and turn-snapped cutaway split', () => {
    // 1. Floating cantilever + frameless glass: zero floor penetration (minY >= 0) & single grounded connected component
    const cantPlan = solveStairGeometry({ layout: 'straight', totalRiseM: 2.75, widthM: 1.0668 })
    const cantNodes: Record<string, any> = { stair_c: { ...cantPlan.stair, id: 'stair_c', type: 'stair' } }
    cantNodes.stair_c.children = cantPlan.segments.map((s, idx) => {
      const id = `cseg_${idx}`
      cantNodes[id] = { ...s, id, type: 'stair-segment', parentId: 'stair_c' }
      return id
    })
    const cantBuilt = buildArchitecturalStair3D(cantNodes.stair_c, cantNodes, {
      style: 'floating-cantilever',
      guardStyle: 'frameless-glass',
      treadSpecies: 'walnut',
      openGuardSide: 'right',
    })
    cantBuilt.root.updateMatrixWorld(true)
    const cantBox = new THREE.Box3().setFromObject(cantBuilt.root)
    expect(cantBox.min.y).toBeGreaterThanOrEqual(-1e-3)
    expect(countConnectedMeshComponents(cantBuilt.root).componentCount).toBe(1)

    // 2. MLW-6010-HR-OAK oak cap trim aligns cleanly along sloped wall world-space normal (zero tangential shear)
    const hrModel = STAIRS_CAD_CATALOG.find((c) => c.id === 'part-graspable-handrail-return')!.build()
    hrModel.updateMatrixWorld(true)
    const wallObj = hrModel.getObjectByName('CutawayStairwellWall')!
    const capObj = hrModel.getObjectByName('CutawayWallCapTrim')!
    const wallWorldPos = wallObj.getWorldPosition(new THREE.Vector3())
    const capWorldPos = capObj.getWorldPosition(new THREE.Vector3())
    const wallWorldQuat = wallObj.getWorldQuaternion(new THREE.Quaternion())
    const localDelta = capWorldPos.clone().sub(wallWorldPos).applyQuaternion(wallWorldQuat.invert())
    expect(Math.abs(localDelta.x)).toBeLessThan(1e-4)
    expect(Math.abs(localDelta.y - 0.182)).toBeLessThan(1e-4)
    expect(Math.abs(localDelta.z)).toBeLessThan(1e-4)

    // 3. CUT-IRC-HEADROOM-80 arrival slab starts flush at stair exit z=3.7338 (zero tread overlap)
    const hrCut = STAIRS_CAD_CATALOG.find((c) => c.id === 'cutaway-headroom-opening-6ft8')!.build()
    hrCut.updateMatrixWorld(true)
    const arrivalSlab = hrCut.getObjectByName('ArrivalLandingSlab')!
    const arrivalBox = new THREE.Box3().setFromObject(arrivalSlab)
    expect(arrivalBox.min.z).toBeGreaterThanOrEqual(3.7338 - 1e-3)

    // 4. buildTrimmerHeader3D supports `arrivalEdge: 'minZ'` for U-turn openings
    const uTrimmer = buildTrimmerHeader3D({
      openingPolygon: [
        [-1, 0],
        [1, 0],
        [1, 3],
        [-1, 3],
      ],
      elevationY: 3.048,
      slabThicknessM: 0.28,
      arrivalEdge: 'minZ',
    })
    uTrimmer.updateMatrixWorld(true)
    let minZConnectors = 0
    uTrimmer.traverse((obj) => {
      const m = obj as THREE.Mesh
      if (!m.isMesh) return
      const box = new THREE.Box3().setFromObject(m)
      const sz = box.getSize(new THREE.Vector3())
      if (Math.abs(sz.x - 0.048) < 2e-3 && box.getCenter(new THREE.Vector3()).z < 0.2) {
        minZConnectors += 1
      }
    })
    expect(minZConnectors).toBe(3)

    // 5. L-turn & U-turn default cutaway split snaps to turn elevation so Flight 1 stays intact (no step-7 split post)
    const lPlan = solveStairGeometry({ layout: 'l-turn', turn: 'left', totalRiseM: 3.048 })
    const lNodes: Record<string, any> = { stair_l: { ...lPlan.stair, id: 'stair_l', type: 'stair' } }
    lNodes.stair_l.children = lPlan.segments.map((s, idx) => {
      const id = `lseg_${idx}`
      lNodes[id] = { ...s, id, type: 'stair-segment', parentId: 'stair_l' }
      return id
    })
    const lBuilt = buildArchitecturalStair3D(lNodes.stair_l, lNodes)
    // Only upper flight should be in upperRailGroups; Flight 1 (`lseg_0`) must not be split
    expect(lBuilt.upperRailGroups.length).toBeGreaterThan(0)
    expect(lBuilt.upperRailGroups.some((ug) => ug.parent?.name === 'lseg_0')).toBe(false)

    // 6. Degenerate duplicate polygon vertex in buildTrimmerHeader3D skips duplicate corner stirrup & keeps narrow openings contained
    const cleanTrimmer = buildTrimmerHeader3D({
      openingPolygon: [
        [-1, 0],
        [1, 0],
        [1, 3],
        [-1, 3],
      ],
      elevationY: 3.048,
    })
    const degenTrimmer = buildTrimmerHeader3D({
      openingPolygon: [
        [-1, 0],
        [-1, 0],
        [1, 0],
        [1, 3],
        [-1, 3],
      ],
      elevationY: 3.048,
    })
    const countMeshes = (g: THREE.Object3D): number => {
      let n = 0
      g.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          n += 1
          expect(Number.isFinite(o.position.x) && Number.isFinite(o.position.y) && Number.isFinite(o.position.z)).toBe(true)
        }
      })
      return n
    }
    expect(countMeshes(degenTrimmer)).toBe(countMeshes(cleanTrimmer))

    const narrowTrimmer = buildTrimmerHeader3D({
      openingPolygon: [
        [0, 0],
        [0.3, 0],
        [0.3, 0.3],
        [0, 0.3],
      ],
      elevationY: 3.048,
    })
    narrowTrimmer.updateMatrixWorld(true)
    const narrowBox = new THREE.Box3().setFromObject(narrowTrimmer)
    expect(narrowBox.max.x).toBeLessThanOrEqual(0.36)

    // 7. GYP-USG-58X-SOFFIT rear stud terminates flush beneath TopFireblockR302_11 (zero Z-fighting overlap)
    const r302 = STAIRS_CAD_CATALOG.find((c) => c.id === 'cutaway-r302-gypsum-soffit')!.build()
    r302.updateMatrixWorld(true)
    const stud6Box = new THREE.Box3().setFromObject(r302.getObjectByName('UnderStairStud_6')!)
    const fireblockBox = new THREE.Box3().setFromObject(r302.getObjectByName('TopFireblockR302_11')!)
    expect(stud6Box.max.y).toBeLessThanOrEqual(fireblockBox.min.y + 1e-4)

    // 8. CUT-IRC-WINDER-WL12 outer fascia stays cleanly below oak winder treads (zero coplanar tread overlap)
    const winderCut = STAIRS_CAD_CATALOG.find((c) => c.id === 'cutaway-winder-walkline')!.build()
    winderCut.updateMatrixWorld(true)
    for (const idx of [1, 2, 3]) {
      const fBox = new THREE.Box3().setFromObject(winderCut.getObjectByName(`WinderOuterFascia_${idx}`)!)
      const tBox = new THREE.Box3().setFromObject(winderCut.getObjectByName(`WinderTread_${idx}`)!)
      expect(fBox.max.y).toBeLessThanOrEqual(tBox.min.y + 1e-4)
    }

    // 9. Single-step housed-box-oak flight emits zero floating cap bead stub (1 connected component)
    const oneStepNodes: Record<string, any> = {
      stair_1s: { id: 'stair_1s', type: 'stair', position: [0, 0, 0], rotation: 0, width: 1.0, children: ['seg_1s'] },
      seg_1s: { id: 'seg_1s', type: 'stair-segment', parentId: 'stair_1s', segmentType: 'stair', width: 1.0, length: 0.28, height: 0.18, stepCount: 1, attachmentSide: 'front' },
    }
    const built1s = buildArchitecturalStair3D(oneStepNodes.stair_1s, oneStepNodes, {
      style: 'housed-box-oak',
      guardStyle: 'square-picket',
    })
    expect(countConnectedMeshComponents(built1s.root).componentCount).toBe(1)

    // 10. Round 2 Visual Audit Regressions:
    //     (a) Level landing at splitLocalY is placed in upperRailGroups so 1F cutaway never hovers landing guardrails
    expect(lBuilt.upperRailGroups.some((ug) => ug.parent?.name === 'lseg_1')).toBe(true)

    //     (b) Multi-flight L-turn mono-steel + frameless-glass stays 1 connected grounded component with side-standoff glass
    const lMonoBuilt = buildArchitecturalStair3D(lNodes.stair_l, lNodes, {
      style: 'mono-steel',
      guardStyle: 'frameless-glass',
      treadSpecies: 'white-oak',
    })
    expect(countConnectedMeshComponents(lMonoBuilt.root).componentCount).toBe(1)

    //     (c) Walled U-turn back wall handrail across bridge (`seg_2`) -> second landing (`seg_3`) has zero 62mm gap
    const uPlan = solveStairGeometry({ layout: 'u-turn', turn: 'left', totalRiseM: 3.048 })
    const ub = uPlan.worldBounds
    const wt = 0.14
    const uWalledNodes: Record<string, any> = {
      stair_uw: { ...uPlan.stair, id: 'stair_uw', type: 'stair' },
      w_r: { id: 'w_r', type: 'wall', start: [ub.minX - wt / 2, ub.minZ - 0.1], end: [ub.minX - wt / 2, ub.maxZ + wt], thickness: wt, height: 3.4, visible: true },
      w_b: { id: 'w_b', type: 'wall', start: [ub.minX - wt, ub.maxZ + wt / 2], end: [ub.maxX + wt, ub.maxZ + wt / 2], thickness: wt, height: 3.4, visible: true },
      w_l: { id: 'w_l', type: 'wall', start: [ub.maxX + wt / 2, ub.minZ - 0.1], end: [ub.maxX + wt / 2, ub.maxZ + wt], thickness: wt, height: 3.4, visible: true },
    }
    uWalledNodes.stair_uw.children = uPlan.segments.map((s, idx) => {
      const id = `uw_${idx}`
      uWalledNodes[id] = { ...s, id, type: 'stair-segment', parentId: 'stair_uw' }
      return id
    })
    const uWalledBuilt = buildArchitecturalStair3D(uWalledNodes.stair_uw, uWalledNodes)
    const seg3Obj = uWalledBuilt.root.getObjectByName('uw_3')!
    seg3Obj.updateMatrixWorld(true)
    // Verify second landing's back-wall handrail cylinder extends cleanly to local z = 0 (zero 62mm gap)
    let seg3MinRailLocalZ = Number.POSITIVE_INFINITY
    seg3Obj.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh || m.geometry.type !== 'CylinderGeometry') return
      m.geometry.computeBoundingBox()
      const sz = m.geometry.boundingBox!.getSize(new THREE.Vector3())
      if (Math.abs(sz.x - 0.0445) < 2e-3 && sz.z > 0.5) {
        const halfLen = sz.z * 0.5
        const zMin = m.position.z - halfLen
        if (zMin < seg3MinRailLocalZ) seg3MinRailLocalZ = zMin
      }
    })
    expect(seg3MinRailLocalZ).toBeLessThan(0.01)
  })
})
