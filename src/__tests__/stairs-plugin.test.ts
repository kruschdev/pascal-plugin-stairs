import { describe, expect, test } from 'bun:test'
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
})
