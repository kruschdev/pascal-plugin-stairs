/**
 * House-Agnostic Permit-Grade 3D Braced Timber Structural Framing Renderer
 *
 * Thin Three.js projection of the deterministic `compileStructuralFramingGraph()`
 * solver (synced 1:1 from `@kruschdev/pascal-plugin-structural/irc/framing-graph.ts`).
 * Derives 100% of wall, crawlspace/subfloor, standard/compound/shed roof, and vaulted
 * cathedral ceiling framing directly from the Structural Framing Graph — guaranteeing
 * ZERO drift between 3D framing geometry, IRC load-path audits, vaulted clearance
 * checks, and Atomic SKU BOMs.
 */

import * as THREE from 'three'
import {
  compileStructuralFramingGraph,
  type FramingCrawlspaceGirderSpec,
  type FramingSpatialGraphInput,
  type StructuralFramingGraph,
} from './framing-graph'

export type CrawlspaceGirderSpec = FramingCrawlspaceGirderSpec

export interface FramingBuildOptions {
  getLevelY: (node: any) => number
  crawlspaceGirders?: CrawlspaceGirderSpec[]
  holdDownCorners?: Array<[number, number]>
  /** Optional custom subfloor slab filter (defaults to slabs at y >= -0.05 excluding patio/walkway/driveway). */
  isFramedFloorSlab?: (slab: any) => boolean
  /** Optional stud/rafter/joist on-center spacing in meters (defaults to 0.4064 m / 16" OC). */
  ocSpacingM?: number
  /** Optional compiled spatial-graph inputs (footprint levels, valley segments, auto hold-down corners). */
  spatialGraph?: FramingSpatialGraphInput
  /** Optional pre-compiled StructuralFramingGraph to project without recompiling. */
  precompiledGraph?: StructuralFramingGraph
  /**
   * Optional flag to omit graph hardware meshes (`FramingHoldDowns` / `FramingSimpsonSlopedHangers`)
   * when an external dedicated connector renderer (`buildSimpsonConnectors3D`) owns all hardware rendering.
   * Defaults to `false` for backward compatibility.
   */
  skipHardwareMeshes?: boolean
}

export interface TimberFramingResult {
  group: THREE.Group
  counts: {
    studsAndRafters: number
    platesJoistsAndBracing: number
    headersAndBeams: number
    piersAndFootings: number
    holdDowns: number
  }
  graph: StructuralFramingGraph
}

export function buildSceneTimberFraming3D(
  nodes: Record<string, any>,
  opts: FramingBuildOptions,
): TimberFramingResult {
  const graph =
    opts.precompiledGraph ??
    compileStructuralFramingGraph(nodes, {
      getLevelY: opts.getLevelY,
      crawlspaceGirders: opts.crawlspaceGirders,
      holdDownCorners: opts.holdDownCorners,
      isFramedFloorSlab: opts.isFramedFloorSlab,
      ocSpacingM: opts.ocSpacingM,
      spatialGraph: opts.spatialGraph,
    })

  const frameGrp = new THREE.Group()
  frameGrp.name = 'StructuralTimberFraming'

  const lumberMat = new THREE.MeshStandardMaterial({ color: '#D6A468', roughness: 0.76, metalness: 0.02 })
  const braceMat = new THREE.MeshStandardMaterial({ color: '#C18647', roughness: 0.78, metalness: 0.02 })
  const headerMat = new THREE.MeshStandardMaterial({ color: '#B47232', roughness: 0.72, metalness: 0.04 })
  const pierMat = new THREE.MeshStandardMaterial({ color: '#99958C', roughness: 0.90, metalness: 0.02 })
  const hduMat = new THREE.MeshStandardMaterial({ color: '#0284C7', roughness: 0.35, metalness: 0.72 })
  const hangerMat = new THREE.MeshStandardMaterial({ color: '#64748B', roughness: 0.32, metalness: 0.78 })

  const unitBox = new THREE.BoxGeometry(1, 1, 1)
  const studMatrices: THREE.Matrix4[] = []
  const braceMatrices: THREE.Matrix4[] = []
  const headerMatrices: THREE.Matrix4[] = []
  const pierMatrices: THREE.Matrix4[] = []
  const hduMatrices: THREE.Matrix4[] = []
  const hangerMatrices: THREE.Matrix4[] = []

  const dummy = new THREE.Object3D()
  const upVec = new THREE.Vector3(0, 1, 0)
  const fallbackUp = new THREE.Vector3(1, 0, 0)

  const bucketFor = (bucket: string): THREE.Matrix4[] => {
    if (bucket === 'stud-rafter') return studMatrices
    if (bucket === 'plate-joist-brace') return braceMatrices
    if (bucket === 'header-beam') return headerMatrices
    return pierMatrices
  }

  for (const m of graph.members) {
    const arr = bucketFor(m.visualBucket)
    if (m.geomKind === 'box' && m.center && m.size) {
      dummy.position.set(m.center[0], m.center[1], m.center[2])
      dummy.rotation.set(m.rotX ?? 0, m.rotY ?? 0, m.rotZ ?? 0)
      dummy.scale.set(m.size[0], m.size[1], m.size[2])
      dummy.updateMatrix()
      arr.push(dummy.matrix.clone())
    } else if (m.geomKind === 'segment' && m.start && m.end) {
      const a = new THREE.Vector3(m.start[0], m.start[1], m.start[2])
      const b = new THREE.Vector3(m.end[0], m.end[1], m.end[2])
      const dir = new THREE.Vector3().subVectors(b, a)
      const len = dir.length()
      if (!(len > 1e-4)) continue
      const zAxis = dir.normalize()
      const refUp = Math.abs(zAxis.y) > 0.96 ? fallbackUp : upVec
      const xAxis = new THREE.Vector3().crossVectors(refUp, zAxis).normalize()
      const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize()
      const rotM = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis)
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5)
      const mat = new THREE.Matrix4()
        .makeTranslation(mid.x, mid.y, mid.z)
        .multiply(rotM)
        .multiply(new THREE.Matrix4().makeScale(m.widthM ?? 0.038, m.depthM ?? 0.14, len))
      arr.push(mat)
    }
  }

  const skipHardwareMeshes = opts.skipHardwareMeshes === true
  let holdDownCount = 0
  for (const hw of graph.hardware) {
    if (!(hw.quantity > 0)) continue
    if (hw.kind === 'hold-down') {
      holdDownCount += hw.quantity
      if (!skipHardwareMeshes) {
        dummy.position.set(hw.position[0], hw.position[1], hw.position[2])
        dummy.rotation.set(0, 0, 0)
        dummy.scale.set(0.085, 0.36, 0.085)
        dummy.updateMatrix()
        hduMatrices.push(dummy.matrix.clone())
      }
    } else if (hw.kind === 'sloped-hanger' && !skipHardwareMeshes) {
      dummy.position.set(hw.position[0], hw.position[1], hw.position[2])
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(0.065, 0.17, 0.08)
      dummy.updateMatrix()
      hangerMatrices.push(dummy.matrix.clone())
    }
  }

  const addInst = (arr: THREE.Matrix4[], mat: THREE.Material, name: string) => {
    if (arr.length === 0) return
    const inst = new THREE.InstancedMesh(unitBox, mat, arr.length)
    inst.name = name
    for (let i = 0; i < arr.length; i++) inst.setMatrixAt(i, arr[i]!)
    inst.instanceMatrix.needsUpdate = true
    frameGrp.add(inst)
  }

  addInst(studMatrices, lumberMat, 'FramingStudsAndRafters')
  addInst(braceMatrices, braceMat, 'FramingPlatesJoistsAndCollarTies')
  addInst(headerMatrices, headerMat, 'FramingHeadersRidgeBeamsAndGirders')
  addInst(pierMatrices, pierMat, 'FramingCmuPiersAndFootings')
  addInst(hduMatrices, hduMat, 'FramingHoldDowns')
  addInst(hangerMatrices, hangerMat, 'FramingSimpsonSlopedHangers')

  return {
    group: frameGrp,
    counts: {
      studsAndRafters: studMatrices.length,
      platesJoistsAndBracing: braceMatrices.length,
      headersAndBeams: headerMatrices.length,
      piersAndFootings: pierMatrices.length,
      holdDowns: holdDownCount,
    },
    graph,
  }
}
