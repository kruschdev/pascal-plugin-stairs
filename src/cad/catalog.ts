/**
 * 24-Item Clean-Room MIT 3D CAD Reference Catalog (`@kruschdev/pascal-plugin-stairs`).
 *
 * Covers Complete Stair Assemblies, IRC/IBC Guardrail & Balustrade Systems,
 * Structural Stringers & Hardware Millwork, and Stairwell Framing & Code Cutaways.
 *
 * Pure Three.js (`INV-STR-04`): zero DOM, React, `node:*`, `bun:*`, or `@pascal-app/*` imports.
 */

import * as THREE from 'three'
import { getTreadMaterialForSpecies } from './materials'
import {
  buildArchitecturalStair3D,
  buildBalustradeRun3D,
  buildConnectorHardwareCad,
  buildTrimmerHeader3D,
} from './three-stair'

export type StairsCadCategory =
  | 'Complete Stair Assemblies'
  | 'Guardrail & Balustrade Systems'
  | 'Stringers, Hardware & Millwork'
  | 'Stairwell Framing & Code Cutaways'

export type StairsCadCatalogEntry = {
  readonly id: string
  readonly name: string
  readonly category: StairsCadCategory
  readonly sku: string
  readonly csiMasterFormat: string
  readonly ircCodeRef: string
  readonly description: string
  readonly dimensionsM: readonly [number, number, number]
  readonly build: () => THREE.Group
}

type RawSegmentInput = {
  segmentType: 'stair' | 'landing'
  width: number
  length: number
  height: number
  stepCount: number
  attachmentSide: 'front' | 'left' | 'right'
  fillToFloor?: boolean
}

/**
 * Builds a clean-room synthetic scene node map containing `stair_1` and its
 * ordered `sseg_1..N` `stair-segment` children for multi-flight `buildArchitecturalStair3D`.
 *
 * [VERIFY_LOCALLY] Exact `stair-segment` property keys against `src/cad/three-stair.ts`.
 */
function makeSyntheticStairNodes(
  stairProps: Record<string, unknown>,
  rawSegments: readonly RawSegmentInput[],
): {
  stairNode: Record<string, unknown> & { id: string; type: string; children: string[] }
  nodesMap: Record<string, Record<string, unknown> & { id: string; type: string }>
} {
  const nodesMap: Record<string, Record<string, unknown> & { id: string; type: string }> = {}
  const childIds: string[] = []

  rawSegments.forEach((seg, idx) => {
    const segId = `sseg_${idx + 1}`
    childIds.push(segId)
    nodesMap[segId] = {
      id: segId,
      type: 'stair-segment',
      name: seg.segmentType === 'landing' ? `Landing ${idx + 1}` : `Flight ${idx + 1}`,
      parentId: 'stair_1',
      segmentType: seg.segmentType,
      width: seg.width,
      length: seg.length,
      height: seg.height,
      stepCount: seg.stepCount,
      attachmentSide: seg.attachmentSide,
      fillToFloor: seg.fillToFloor ?? false,
    }
  })

  const stairNode = {
    id: 'stair_1',
    type: 'stair',
    name: 'Catalog Stair Assembly',
    position: [0, 0, 0],
    rotation: 0,
    width: rawSegments[0]?.width ?? 1.0668,
    railSideMode: 'both',
    ...stairProps,
    children: childIds,
  }
  nodesMap.stair_1 = stairNode
  return { stairNode, nodesMap }
}

function addBoxPart(
  parent: THREE.Group,
  size: readonly [number, number, number],
  pos: readonly [number, number, number],
  material: THREE.Material,
  rot: readonly [number, number, number] = [0, 0, 0],
  name?: string,
): THREE.Mesh {
  const geom = new THREE.BoxGeometry(
    Math.max(0.002, size[0]),
    Math.max(0.002, size[1]),
    Math.max(0.002, size[2]),
  )
  const mesh = new THREE.Mesh(geom, material)
  mesh.position.set(pos[0], pos[1], pos[2])
  mesh.rotation.set(rot[0], rot[1], rot[2])
  if (name) mesh.name = name
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function buildNotched2x12CarriageGroup(): THREE.Group {
  const group = new THREE.Group()
  group.name = 'part-notched-2x12-carriage'
  const woodMat = getTreadMaterialForSpecies('douglas-fir')

  const stepCount = 7
  const riseM = 0.1905 // 7.5"
  const runM = 0.2667 // 10.5"
  const widthM = 0.0381 // 1.5" nominal 2x
  const throatDepthM = 0.1397 // 5.5" >= 5.0" IRC / DCA 6 min

  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  for (let i = 0; i < stepCount; i++) {
    const x0 = i * runM
    const y0 = i * riseM
    shape.lineTo(x0, y0 + riseM)
    shape.lineTo(x0 + runM, y0 + riseM)
  }
  const totalRun = stepCount * runM
  const totalRise = stepCount * riseM
  const pitchAngle = Math.atan2(totalRise, totalRun)
  const verticalDrop = throatDepthM / Math.cos(pitchAngle)

  shape.lineTo(totalRun, Math.max(0.05, totalRise - verticalDrop))
  shape.lineTo(Math.min(totalRun * 0.5, verticalDrop / Math.tan(pitchAngle)), 0)
  shape.closePath()

  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: widthM,
    bevelEnabled: false,
  })
  extrude.translate(-totalRun * 0.5, 0, -widthM * 0.5)
  const carriageMesh = new THREE.Mesh(extrude, woodMat)
  carriageMesh.name = 'Notched2x12Carriage'
  carriageMesh.castShadow = true
  carriageMesh.receiveShadow = true
  group.add(carriageMesh)

  // Bottom firestop / kicker plate
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    metalness: 0.75,
    roughness: 0.35,
  })
  addBoxPart(group, [0.14, 0.0381, 0.18], [-totalRun * 0.5 + 0.08, 0.019, 0], woodMat, [0, 0, 0], 'KickerPlate')
  addBoxPart(
    group,
    [0.004, 0.16, 0.09],
    [totalRun * 0.5 - 0.002, totalRise - 0.11, 0],
    metalMat,
    [0, 0, 0],
     'TopLSCZPlate',
  )

  return group
}

function buildLvlEngineeredStringerGroup(): THREE.Group {
  const group = new THREE.Group()
  group.name = 'part-lvl-engineered-stringer'
  const lvlMat = getTreadMaterialForSpecies('hard-maple')
  const bracketMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.65,
    roughness: 0.4,
  })

  const totalRun = 2.4
  const totalRise = 1.65
  const slopeLen = Math.hypot(totalRun, totalRise)
  const pitch = Math.atan2(totalRise, totalRun)

  // Uncut 1-3/4" x 11-7/8" LVL beam (0.0445m x 0.3016m)
  addBoxPart(
    group,
    [slopeLen, 0.3016, 0.0445],
    [0, totalRise * 0.5, 0],
    lvlMat,
    [0, 0, pitch],
    'UncutLVLStringerBeam',
  )

  // Steel tread ledger cleats along interior face
  const stepCount = 8
  for (let i = 1; i <= stepCount; i++) {
    const t = i / (stepCount + 1)
    const cx = -totalRun * 0.5 + t * totalRun
    const cy = t * totalRise + 0.08
    addBoxPart(
      group,
      [0.21, 0.038, 0.038],
      [cx, cy, 0.041],
      bracketMat,
      [0, 0, 0],
      `TreadCleat_${i}`,
    )
  }

  return group
}

function buildMc12SteelChannelGroup(): THREE.Group {
  const group = new THREE.Group()
  group.name = 'part-mc12-steel-channel'
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.8,
    roughness: 0.3,
  })
  const saddleMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.75,
    roughness: 0.35,
  })

  const runM = 2.5
  const riseM = 1.72
  const slopeLen = Math.hypot(runM, riseM)
  const pitch = Math.atan2(riseM, runM)

  const channelAssembly = new THREE.Group()
  channelAssembly.position.set(0, riseM * 0.5, 0)
  channelAssembly.rotation.set(0, 0, pitch)

  // MC12x10.6 web + top/bottom flanges (12" = 0.3048m deep, 1.5" = 0.0381m flange)
  addBoxPart(channelAssembly, [slopeLen, 0.3048, 0.008], [0, 0, -0.015], steelMat, [0, 0, 0], 'MC12Web')
  addBoxPart(channelAssembly, [slopeLen, 0.012, 0.0381], [0, 0.1464, 0], steelMat, [0, 0, 0], 'MC12TopFlange')
  addBoxPart(channelAssembly, [slopeLen, 0.012, 0.0381], [0, -0.1464, 0], steelMat, [0, 0, 0], 'MC12BotFlange')
  group.add(channelAssembly)

  // Welded horizontal tread pan/saddle angles
  const steps = 8
  for (let i = 1; i <= steps; i++) {
    const frac = i / (steps + 1)
    const sx = -runM * 0.5 + frac * runM
    const sy = frac * riseM + 0.12
    addBoxPart(group, [0.24, 0.008, 0.09], [sx, sy, 0.045], saddleMat, [0, 0, 0], `WeldedSaddle_${i}`)
  }

  // Base & header end plates
  addBoxPart(group, [0.18, 0.014, 0.14], [-runM * 0.5 + 0.05, 0.007, 0], steelMat, [0, 0, 0], 'BaseAnchorPlate')
  addBoxPart(group, [0.014, 0.32, 0.14], [runM * 0.5, riseM, 0], steelMat, [0, 0, 0], 'HeaderShearPlate')

  return group
}

function buildConnectorWithFallback(kind: 'LSCZ' | 'HUS210-2'): THREE.Group {
  const root = new THREE.Group()
  root.name = `connector-${kind.toLowerCase()}`
  const built = buildConnectorHardwareCad(kind.toLowerCase() as 'lscz' | 'hus210-2')
  let meshCount = 0
  built.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) meshCount += 1
  })
  if (meshCount > 0) {
    root.add(built)
    return root
  }

  // Deterministic galvanized steel fallback if helper returns an empty group
  const zmaxMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.82,
    roughness: 0.28,
  })
  if (kind === 'LSCZ') {
    addBoxPart(root, [0.003, 0.21, 0.085], [0, 0.105, 0], zmaxMat, [0, 0, 0], 'LSCZHeaderFlange')
    addBoxPart(root, [0.14, 0.11, 0.003], [0.07, 0.065, 0.042], zmaxMat, [0, 0, -0.52], 'LSCZStringerTab')
  } else {
    addBoxPart(root, [0.082, 0.004, 0.095], [0, 0.002, 0], zmaxMat, [0, 0, 0], 'HUSSeat')
    addBoxPart(root, [0.004, 0.235, 0.095], [-0.041, 0.119, 0], zmaxMat, [0, 0, 0], 'HUSLeftStirrup')
    addBoxPart(root, [0.004, 0.235, 0.095], [0.041, 0.119, 0], zmaxMat, [0, 0, 0], 'HUSRightStirrup')
    addBoxPart(root, [0.05, 0.235, 0.004], [-0.066, 0.119, -0.046], zmaxMat, [0, 0, 0], 'HUSLeftFlange')
    addBoxPart(root, [0.05, 0.235, 0.004], [0.066, 0.119, -0.046], zmaxMat, [0, 0, 0], 'HUSRightFlange')
  }
  return root
}

function buildGraspableHandrailReturnGroup(): THREE.Group {
  const group = new THREE.Group()
  group.name = 'part-graspable-handrail-return'
  const oakMat = getTreadMaterialForSpecies('white-oak')
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: 0x57412d,
    metalness: 0.78,
    roughness: 0.32,
  })
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.86,
    metalness: 0.04,
  })

  // Type I 1-3/4" (44.5mm) round graspable handrail @ 34 deg stair slope
  const lengthM = 1.85
  const pitch = 0.56
  const railRadius = 0.0222
  const clearanceOffsetZ = 0.0603 // 1-1/2" clear wall offset + half rail

  // Sloped cutaway stairwell drywall backing board + aligned oak cap trim inside shared pitch-rotated group
  const wallGroup = new THREE.Group()
  wallGroup.name = 'CutawayStairwellWallGroup'
  wallGroup.position.set(0, 0.53, -0.016)
  wallGroup.rotation.set(0, 0, pitch)
  addBoxPart(wallGroup, [lengthM + 0.28, 0.34, 0.032], [0, 0, 0], wallMat, [0, 0, 0], 'CutawayStairwellWall')
  addBoxPart(
    wallGroup,
    [lengthM + 0.29, 0.024, 0.042],
    [0, 0.17 + 0.012, 0],
    oakMat,
    [0, 0, 0],
    'CutawayWallCapTrim',
  )
  group.add(wallGroup)

  const railCyl = new THREE.CylinderGeometry(railRadius, railRadius, lengthM, 18)
  railCyl.rotateZ(Math.PI / 2)
  const mainRail = new THREE.Mesh(railCyl, oakMat)
  mainRail.position.set(0, 0.55, clearanceOffsetZ)
  mainRail.rotation.set(0, 0, pitch)
  mainRail.name = 'TypeIGraspableRail'
  group.add(mainRail)

  // IRC R311.7.8.5 Top & Bottom 90-degree mitered wall returns
  const dx = Math.cos(pitch) * (lengthM * 0.5)
  const dy = Math.sin(pitch) * (lengthM * 0.5)
  for (const sign of [-1, 1] as const) {
    const retGeom = new THREE.CylinderGeometry(railRadius, railRadius, clearanceOffsetZ, 16)
    retGeom.rotateX(Math.PI / 2)
    const retMesh = new THREE.Mesh(retGeom, oakMat)
    retMesh.position.set(sign * dx, 0.55 + sign * dy, clearanceOffsetZ * 0.5)
    retMesh.name = sign < 0 ? 'BottomWallReturn' : 'TopWallReturn'
    group.add(retMesh)

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(railRadius * 1.04, 14, 14), oakMat)
    elbow.position.set(sign * dx, 0.55 + sign * dy, clearanceOffsetZ)
    group.add(elbow)
  }

  // Heavy-duty architectural wall brackets (1-1/2" clear offset)
  for (const frac of [-0.34, 0, 0.34]) {
    const bx = frac * lengthM * Math.cos(pitch)
    const by = 0.55 + frac * lengthM * Math.sin(pitch) - 0.045
    const rosette = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.008, 16), bronzeMat)
    rosette.rotation.x = Math.PI / 2
    rosette.position.set(bx, by, 0.004)
    group.add(rosette)

    addBoxPart(group, [0.014, 0.014, clearanceOffsetZ], [bx, by, clearanceOffsetZ * 0.5], bronzeMat)
    addBoxPart(group, [0.014, 0.038, 0.014], [bx, by + 0.019, clearanceOffsetZ], bronzeMat)
  }

  return group
}

function buildHeadroomCutawayGroup(): THREE.Group {
  const group = new THREE.Group()
  group.name = 'cutaway-headroom-opening-6ft8'
  const slabMat = getTreadMaterialForSpecies('concrete')
  const lvlMat = getTreadMaterialForSpecies('hard-maple')
  const gaugeMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    roughness: 0.4,
    metalness: 0.2,
    transparent: true,
    opacity: 0.65,
  })

  const { stairNode, nodesMap } = makeSyntheticStairNodes(
    { name: 'Headroom Cutaway Stair', width: 1.016 },
    [
      {
        segmentType: 'stair',
        width: 1.016,
        length: 3.7338,
        height: 2.85,
        stepCount: 15,
        attachmentSide: 'front',
      },
    ],
  )
  const built = buildArchitecturalStair3D(stairNode, nodesMap, {
    style: 'oak-stringer',
    guardStyle: 'square-picket',
    treadSpecies: 'white-oak',
    openGuardSide: 'both',
    wallHandrailSide: 'none',
  })
  group.add(built.root)

  // Grounded 1F floor slab strip + 4 cutaway structural columns supporting the 2F stairwell frame (0mm arrival clipping)
  const slabThickness = 0.248
  const upperY = 2.85
  addBoxPart(group, [1.44, 0.14, 4.66], [0, -0.07, 2.28], slabMat, [0, 0, 0], 'LowerFloorSlab')
  addBoxPart(group, [1.44, slabThickness, 0.72], [0, upperY - slabThickness * 0.5, 0.36], slabMat, [0, 0, 0], 'UpperSubfloorHeader')
  addBoxPart(group, [1.44, slabThickness, 0.82], [0, upperY - slabThickness * 0.5, 3.7338 + 0.41], slabMat, [0, 0, 0], 'ArrivalLandingSlab')

  // Continuous 2-ply LVL side stairwell trimmers framing the 6'-8" opening + 4 bearing posts to 1F slab
  for (const sx of [-0.66, 0.66] as const) {
    addBoxPart(group, [0.089, slabThickness, 4.56], [sx, upperY - slabThickness * 0.5, 2.28], lvlMat, [0, 0, 0], 'SideStairwellTrimmer')
    for (const sz of [0.08, 4.46] as const) {
      addBoxPart(group, [0.09, upperY - slabThickness, 0.09], [sx, (upperY - slabThickness) * 0.5, sz], lvlMat, [0, 0, 0], 'FrameBearingPost')
    }
  }

  // Vertical 6'-8" (2.032m) IRC R311.7.2 clearance gauge prism flush from Tread 3 nosing (`y=0.57m`) to header soffit (`y=2.602m`)
  const tread3Y = 3 * (2.85 / 15)
  addBoxPart(
    group,
    [0.09, 2.032, 0.09],
    [0, tread3Y + 1.016, 0.68],
    gaugeMat,
    [0, 0, 0],
    'IRC6ft8HeadroomGauge',
  )

  return group
}

function buildR302GypsumSoffitCutawayGroup(): THREE.Group {
  const group = new THREE.Group()
  group.name = 'cutaway-r302-gypsum-soffit'
  const studMat = getTreadMaterialForSpecies('douglas-fir')
  const floorMat = getTreadMaterialForSpecies('concrete')
  const gypsumMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.88,
    metalness: 0.02,
  })
  const fireblockMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    roughness: 0.7,
    metalness: 0.05,
  })

  const { stairNode, nodesMap } = makeSyntheticStairNodes(
    { name: 'R302.7 Enclosed Stair', width: 0.9652 },
    [
      {
        segmentType: 'stair',
        width: 0.9652,
        length: 3.2,
        height: 2.45,
        stepCount: 13,
        attachmentSide: 'front',
      },
    ],
  )
  const built = buildArchitecturalStair3D(stairNode, nodesMap, {
    style: 'housed-box-oak',
    guardStyle: 'turned-baluster',
    treadSpecies: 'red-oak',
    underStairSoffit: 'none',
    openGuardSide: 'both',
    wallHandrailSide: 'none',
  })
  group.add(built.root)

  // Grounded 1F floor base strip uniting stair heel & under-stair closet framing
  addBoxPart(group, [1.12, 0.08, 3.4], [0, -0.04, 1.62], floorMat, [0, 0, 0], 'ClosetSubfloorSlab')

  // Sloped 5/8" Type X gypsum soffit sheet flush under carriage (sole soffit layer — zero Z-fighting)
  const slopeLen = Math.hypot(3.2, 2.45)
  const pitch = Math.atan2(2.45, 3.2)
  addBoxPart(
    group,
    [0.94, 0.0159, slopeLen],
    [0, 2.45 * 0.5 - 0.16, 1.6],
    gypsumMat,
    [-pitch, 0, 0],
    'R302GypsumSoffitBoard',
  )

  // Grounded 2x4 bottom sole plate + cutaway under-stair closet framing studs (incl. rear anchor stud) + R302.11(3) fireblocking
  addBoxPart(group, [0.0889, 0.0381, 3.04], [-0.44, 0.019, 1.72], studMat, [0, 0, 0], 'ClosetSolePlate')
  const topFireblockBotY = 2.08
  const topFireblockH = 0.16
  for (const [i, z] of [0.88, 1.36, 1.84, 2.32, 2.8, 3.16].entries()) {
    const soffitAtZ = (z / 3.2) * 2.45 - 0.165
    const topCapY = z >= 3.1 ? Math.min(soffitAtZ, topFireblockBotY) : soffitAtZ
    const h = Math.max(0.18, topCapY - 0.0381)
    addBoxPart(group, [0.0889, h, 0.0381], [-0.44, 0.0381 + h * 0.5, z], studMat, [0, 0, 0], `UnderStairStud_${i + 1}`)
  }
  addBoxPart(group, [0.94, 0.0381, 0.18], [0, 0.019, 0.12], fireblockMat, [0, 0, 0], 'BottomFireblockR302_11')
  addBoxPart(
    group,
    [0.94, topFireblockH, 0.0381],
    [0, topFireblockBotY + topFireblockH * 0.5, 3.16],
    fireblockMat,
    [0, 0, 0],
    'TopFireblockR302_11',
  )

  return group
}

function buildWinderWalklineCutawayGroup(): THREE.Group {
  const outerRoot = new THREE.Group()
  outerRoot.name = 'cutaway-winder-walkline'
  const group = new THREE.Group()
  // Orient open approach risers toward +Z/+X studio camera so all 3 winder treads & walk-line markers face viewer
  group.rotation.y = Math.PI
  outerRoot.add(group)

  const oakMat = getTreadMaterialForSpecies('white-oak')
  const riserMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.75 })
  const walkLineMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35, metalness: 0.3 })

  const widthM = 1.016 // 40"
  const stepRise = 0.188 // 7.4"
  const straightTread = 0.2667 // 10.5"
  const rInner = 0.3048 // 12" inner radius => 6.21" narrow chord (>= 6" IRC R311.7.5.2.1)
  const rOuter = rInner + widthM

  // 2 approach straight steps advancing in +Z on solid grounded carriage + side skirts (inset riser prevents skirt bleed)
  for (let i = 0; i < 2; i++) {
    const y = (i + 1) * stepRise
    const z = i * straightTread
    addBoxPart(group, [widthM, 0.028, straightTread + 0.025], [0, y - 0.014, z + straightTread * 0.5], oakMat)
    addBoxPart(group, [widthM - 0.084, y - 0.028, straightTread], [0, (y - 0.028) * 0.5, z + straightTread * 0.5], riserMat)
  }
  addBoxPart(group, [0.04, 2 * stepRise, 2 * straightTread], [-widthM * 0.5 + 0.02, stepRise, straightTread], oakMat, [0, 0, 0], 'ApproachLeftSkirt')
  addBoxPart(group, [0.04, 2 * stepRise, 2 * straightTread], [widthM * 0.5 - 0.02, stepRise, straightTread], oakMat, [0, 0, 0], 'ApproachRightSkirt')

  // 3-step 90-degree winder kite assembly grounded on solid extruded riser bases + inner corner newel post
  const pivotX = widthM * 0.5 + rInner
  const pivotZ = 2 * straightTread
  const cornerPostH = 6 * stepRise + 0.14
  addBoxPart(
    group,
    [rInner + 0.08, cornerPostH, rInner + 0.08],
    [pivotX - (rInner - 0.04) * 0.5, cornerPostH * 0.5, pivotZ + (rInner - 0.04) * 0.5],
    oakMat,
    [0, 0, 0],
    'WinderCornerNewelDrum',
  )

  for (let w = 0; w < 3; w++) {
    const a0 = (w * Math.PI) / 6
    const a1 = ((w + 1) * Math.PI) / 6

    // Negate shape Y because rotateX(-PI/2) maps (sx, sy, sz) -> (sx, sz, -sy)
    const kite = new THREE.Shape()
    kite.moveTo(-rInner * Math.cos(a0), -rInner * Math.sin(a0))
    kite.lineTo(-rOuter * Math.cos(a0), -rOuter * Math.sin(a0))
    kite.lineTo(-rOuter * Math.cos(a1), -rOuter * Math.sin(a1))
    kite.lineTo(-rInner * Math.cos(a1), -rInner * Math.sin(a1))
    kite.closePath()

    const geom = new THREE.ExtrudeGeometry(kite, { depth: 0.03, bevelEnabled: false })
    geom.rotateX(-Math.PI / 2)
    geom.computeVertexNormals()
    const mesh = new THREE.Mesh(geom, oakMat)
    mesh.position.set(pivotX, (3 + w) * stepRise - 0.03, pivotZ)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.name = `WinderTread_${w + 1}`
    group.add(mesh)

    // Solid support block beneath each winder step so nothing overhangs hollow space
    const baseDepth = (3 + w) * stepRise - 0.03
    const baseGeom = new THREE.ExtrudeGeometry(kite, { depth: baseDepth, bevelEnabled: false })
    baseGeom.rotateX(-Math.PI / 2)
    baseGeom.computeVertexNormals()
    const baseMesh = new THREE.Mesh(baseGeom, riserMat)
    baseMesh.position.set(pivotX, 0, pivotZ)
    baseMesh.receiveShadow = true
    group.add(baseMesh)

    // Oak outer curved-chord fascia board inset flush inside outer chord & capped cleanly beneath 0.03m tread
    const o0x = pivotX - rOuter * Math.cos(a0)
    const o0z = pivotZ + rOuter * Math.sin(a0)
    const o1x = pivotX - rOuter * Math.cos(a1)
    const o1z = pivotZ + rOuter * Math.sin(a1)
    const midX = (o0x + o1x) * 0.5
    const midZ = (o0z + o1z) * 0.5
    const chordLen = Math.hypot(o1x - o0x, o1z - o0z)
    const toPivotLen = Math.max(1e-5, Math.hypot(pivotX - midX, pivotZ - midZ))
    const inNx = (pivotX - midX) / toPivotLen
    const inNz = (pivotZ - midZ) / toPivotLen
    const fasciaT = 0.032
    const fasciaH = Math.max(0.04, (3 + w) * stepRise - 0.03)
    addBoxPart(
      group,
      [chordLen, fasciaH, fasciaT],
      [midX + inNx * (fasciaT * 0.5), fasciaH * 0.5, midZ + inNz * (fasciaT * 0.5)],
      oakMat,
      [0, -Math.atan2(o1z - o0z, o1x - o0x), 0],
      `WinderOuterFascia_${w + 1}`,
    )

    // Radiating riser along leading edge a0 (widthM - 0.088 matches straight skirt/drum clearance)
    const ix = pivotX - rInner * Math.cos(a0)
    const iz = pivotZ + rInner * Math.sin(a0)
    const ox = pivotX - rOuter * Math.cos(a0)
    const oz = pivotZ + rOuter * Math.sin(a0)
    addBoxPart(
      group,
      [widthM - 0.088, stepRise, 0.02],
      [(ix + ox) * 0.5, (2.5 + w) * stepRise, (iz + oz) * 0.5],
      riserMat,
      [0, -Math.atan2(oz - iz, ox - ix), 0],
      `WinderRiser_${w + 1}`,
    )
  }

  // 2 exit straight steps rotated 90 deg advancing in +X supported on solid box carriage + skirts (inset to prevent newel drum bleed)
  const zCenter = pivotZ + rInner + widthM * 0.5
  const exitLen = 2 * straightTread
  addBoxPart(
    group,
    [exitLen - 0.04, 5 * stepRise, widthM - 0.088],
    [pivotX + exitLen * 0.5 + 0.02, 2.5 * stepRise, zCenter],
    riserMat,
    [0, 0, 0],
    'ExitSolidCarriage',
  )
  for (let j = 0; j < 2; j++) {
    const y = (6 + j) * stepRise
    const x = pivotX + (j + 0.5) * straightTread
    addBoxPart(group, [straightTread + 0.025, 0.028, widthM], [x, y - 0.014, zCenter], oakMat)
    addBoxPart(
      group,
      [straightTread - 0.01, stepRise, widthM - 0.088],
      [x + 0.005, y - stepRise * 0.5 - 0.014, zCenter],
      riserMat,
    )
  }
  const exitMaxH = 7 * stepRise
  addBoxPart(group, [exitLen, exitMaxH, 0.042], [pivotX + exitLen * 0.5, exitMaxH * 0.5, pivotZ + rInner + 0.021], oakMat, [0, 0, 0], 'ExitInnerSkirt')
  addBoxPart(group, [exitLen, exitMaxH, 0.042], [pivotX + exitLen * 0.5, exitMaxH * 0.5, pivotZ + rOuter - 0.021], oakMat, [0, 0, 0], 'ExitOuterSkirt')

  // 12" (0.3048m) IRC Walk-Line locus markers seated directly onto each discrete winder tread surface
  const walkRadius = rInner + 0.3048
  for (let w = 0; w < 3; w++) {
    const treadTopY = (3 + w) * stepRise
    for (const sub of [0.22, 0.5, 0.78]) {
      const ang = ((w + sub) * Math.PI) / 6
      const wx = pivotX - walkRadius * Math.cos(ang)
      const wz = pivotZ + walkRadius * Math.sin(ang)
      const marker = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.02, 16), walkLineMat)
      marker.position.set(wx, treadTopY + 0.01, wz)
      marker.name = `WalkLineMarker_${w}_${Math.round(sub * 100)}`
      group.add(marker)
    }
  }

  return outerRoot
}

function build2FGalleryWellCutawayGroup(): THREE.Group {
  const group = new THREE.Group()
  group.name = 'cutaway-2f-gallery-well'
  const oakFloorMat = getTreadMaterialForSpecies('white-oak')

  const openingPoly: [number, number][] = [
    [-1.1, -1.6],
    [1.1, -1.6],
    [1.1, 1.6],
    [-1.1, 1.6],
  ]

  // Doubled LVL stairwell perimeter header & trimmers flush beneath gallery subfloor (`y = -0.3016..0`)
  const headerGroup = buildTrimmerHeader3D({
    openingPolygon: openingPoly,
    slabThicknessM: 0.3016,
  })
  headerGroup.position.y = 0
  group.add(headerGroup)

  // Finished 2F gallery flooring nose strips around 3 sides of stairwell
  addBoxPart(group, [0.45, 0.025, 3.65], [-1.325, 0.0125, 0], oakFloorMat, [0, 0, 0], 'LeftGalleryFloor')
  addBoxPart(group, [0.45, 0.025, 3.65], [1.325, 0.0125, 0], oakFloorMat, [0, 0, 0], 'RightGalleryFloor')
  addBoxPart(group, [3.1, 0.025, 0.45], [0, 0.0125, -1.825], oakFloorMat, [0, 0, 0], 'BackGalleryFloor')

  // U-shaped 2F overlook balustrade with 4" sphere-compliant guard + toe kick
  const guardRun = buildBalustradeRun3D({
    points: [
      [-1.15, 1.6],
      [-1.15, -1.65],
      [1.15, -1.65],
      [1.15, 1.6],
    ],
    heightM: 0.9652, // 38" gallery guard
    guardStyle: 'square-picket',
    treadSpecies: 'white-oak',
    hasToeKick: true,
  })
  guardRun.position.y = 0.025
  group.add(guardRun)

  return group
}

export const STAIRS_CAD_CATALOG: readonly StairsCadCatalogEntry[] = Object.freeze([
  // ── 1. Complete Stair Assemblies (6) ───────────────────────────────────────
  {
    id: 'stair-straight-oak-closed',
    name: 'Straight Quarter-Sawn White Oak Closed-Riser Stair',
    category: 'Complete Stair Assemblies',
    sku: 'ASSY-STR-WOAK-16R',
    csiMasterFormat: '06 43 13',
    ircCodeRef: 'IRC R311.7.5 / R311.7.8',
    description:
      '16-riser straight residential flight (10\'-0" total rise, 42" clear width) with 2x12 carriages, 1-1/16" white oak bullnose treads, painted risers, and square iron balusters.',
    dimensionsM: [1.0668, 3.048, 4.0005],
    build: () => {
      const { stairNode, nodesMap } = makeSyntheticStairNodes(
        { name: 'Straight White Oak Stair', width: 1.0668 },
        [
          {
            segmentType: 'stair',
            width: 1.0668,
            length: 4.0005,
            height: 3.048,
            stepCount: 15,
            attachmentSide: 'front',
          },
        ],
      )
      return buildArchitecturalStair3D(stairNode, nodesMap, {
        style: 'oak-stringer',
        guardStyle: 'square-picket',
        treadSpecies: 'white-oak',
      }).root
    },
  },
  {
    id: 'stair-l-turn-housed-walnut',
    name: 'L-Turn Housed-Stringer American Black Walnut Stair',
    category: 'Complete Stair Assemblies',
    sku: 'ASSY-LTRN-WALN-16R',
    csiMasterFormat: '06 43 13',
    ircCodeRef: 'IRC R311.7.5 / R311.7.6',
    description:
      '90-degree quarter-space landing stair with routed housed box stringers, 1-3/4" American black walnut treads, intermediate landing, and flat-bar modern balustrade.',
    dimensionsM: [2.95, 3.048, 3.15],
    build: () => {
      const { stairNode, nodesMap } = makeSyntheticStairNodes(
        { name: 'L-Turn Housed Walnut Stair', width: 1.0668 },
        [
          {
            segmentType: 'stair',
            width: 1.0668,
            length: 1.8669,
            height: 1.524,
            stepCount: 7,
            attachmentSide: 'front',
          },
          {
            segmentType: 'landing',
            width: 1.0668,
            length: 1.0668,
            height: 0,
            stepCount: 0,
            attachmentSide: 'front',
          },
          {
            segmentType: 'stair',
            width: 1.0668,
            length: 1.8669,
            height: 1.524,
            stepCount: 7,
            attachmentSide: 'right',
          },
        ],
      )
      return buildArchitecturalStair3D(stairNode, nodesMap, {
        style: 'housed-box-oak',
        guardStyle: 'flat-bar-modern',
        treadSpecies: 'walnut',
      }).root
    },
  },
  {
    id: 'stair-u-turn-switchback',
    name: 'U-Turn Switchback Half-Landing Red Oak Stair',
    category: 'Complete Stair Assemblies',
    sku: 'ASSY-UTRN-ROAK-16R',
    csiMasterFormat: '06 43 13',
    ircCodeRef: 'IRC R311.7.6 / R312.1',
    description:
      '180-degree switchback stair with full-width half-space landing, center stairwell gap, select red oak treads, and colonial turned wood balusters.',
    dimensionsM: [2.28, 3.048, 3.05],
    build: () => {
      const { stairNode, nodesMap } = makeSyntheticStairNodes(
        { name: 'U-Turn Switchback Stair', width: 1.0668 },
        [
          {
            segmentType: 'stair',
            width: 1.0668,
            length: 1.8669,
            height: 1.524,
            stepCount: 7,
            attachmentSide: 'front',
          },
          {
            segmentType: 'landing',
            width: 1.0668,
            length: 1.0668,
            height: 0,
            stepCount: 0,
            attachmentSide: 'front',
          },
          {
            segmentType: 'landing',
            width: 1.0668,
            length: 1.15,
            height: 0,
            stepCount: 0,
            attachmentSide: 'left',
          },
          {
            segmentType: 'stair',
            width: 1.0668,
            length: 1.8669,
            height: 1.524,
            stepCount: 7,
            attachmentSide: 'left',
          },
        ],
      )
      return buildArchitecturalStair3D(stairNode, nodesMap, {
        style: 'housed-box-oak',
        guardStyle: 'turned-baluster',
        treadSpecies: 'red-oak',
      }).root
    },
  },
  {
    id: 'stair-mono-steel-open',
    name: 'HSS 6x4 Mono-Spine Open-Riser Architectural Stair',
    category: 'Complete Stair Assemblies',
    sku: 'ASSY-MONO-HSS64-WOAK',
    csiMasterFormat: '05 51 00',
    ircCodeRef: 'IRC R311.7.5.1 (<4" Open Riser Sphere)',
    description:
      'Powder-coated A500 HSS 6x4x1/4 center mono-stringer with welded steel tread saddles, thick white oak open-riser butcher-block treads, and Type 316 stainless cable railing.',
    dimensionsM: [1.0668, 3.048, 3.7338],
    build: () => {
      const { stairNode, nodesMap } = makeSyntheticStairNodes(
        { name: 'Mono-Steel Open Stair', width: 1.0668 },
        [
          {
            segmentType: 'stair',
            width: 1.0668,
            length: 3.7338,
            height: 3.048,
            stepCount: 15,
            attachmentSide: 'front',
          },
        ],
      )
      return buildArchitecturalStair3D(stairNode, nodesMap, {
        style: 'mono-steel',
        guardStyle: 'stainless-cable',
        treadSpecies: 'white-oak',
      }).root
    },
  },
  {
    id: 'stair-floating-cantilever',
    name: 'Concealed-Ledger Floating Cantilever Walnut & Glass Stair',
    category: 'Complete Stair Assemblies',
    sku: 'ASSY-CANT-WALN-SGP',
    csiMasterFormat: '05 51 19',
    ircCodeRef: 'IRC R311.7.5 / R312.1.3',
    description:
      'Concealed structural steel wall-ledger stair with cantilevered thick walnut box treads and 12mm low-iron SGP frameless glass guardrail.',
    dimensionsM: [1.0668, 3.048, 3.7338],
    build: () => {
      const { stairNode, nodesMap } = makeSyntheticStairNodes(
        { name: 'Floating Cantilever Stair', width: 1.0668, railSideMode: 'right' },
        [
          {
            segmentType: 'stair',
            width: 1.0668,
            length: 3.7338,
            height: 3.048,
            stepCount: 15,
            attachmentSide: 'front',
          },
        ],
      )
      return buildArchitecturalStair3D(stairNode, nodesMap, {
        style: 'floating-cantilever',
        guardStyle: 'frameless-glass',
        treadSpecies: 'walnut',
        openGuardSide: 'right',
        wallHandrailSide: 'none',
      }).root
    },
  },
  {
    id: 'stair-exterior-concrete-pt',
    name: 'IBC Commercial Cast-in-Place Concrete Exterior Egress Stair',
    category: 'Complete Stair Assemblies',
    sku: 'ASSY-EXT-CONC-IBC44',
    csiMasterFormat: '03 30 00',
    ircCodeRef: 'IBC 1011.2 / 1011.5.2 (7" Rise / 11" Tread / 44" Width)',
    description:
      '4,000 PSI cast-in-place architectural concrete stair flight sized to IBC 2024 egress limits (44" clear width, <=7.0" rise, >=11.0" broom-finish tread, 42" flat-bar guard).',
    dimensionsM: [1.1176, 2.4892, 3.9116],
    build: () => {
      const { stairNode, nodesMap } = makeSyntheticStairNodes(
        { name: 'IBC Exterior Concrete Stair', width: 1.1176 },
        [
          {
            segmentType: 'stair',
            width: 1.1176,
            length: 3.9116,
            height: 2.4892,
            stepCount: 14,
            attachmentSide: 'front',
            fillToFloor: true,
          },
        ],
      )
      return buildArchitecturalStair3D(stairNode, nodesMap, {
        style: 'poured-concrete',
        guardStyle: 'flat-bar-modern',
        treadSpecies: 'concrete',
        openGuardSide: 'both',
        wallHandrailSide: 'none',
      }).root
    },
  },

  // ── 2. Guardrail & Balustrade Systems (6) ──────────────────────────────────
  {
    id: 'guard-square-iron-picket',
    name: '5/8" Powder-Coated Square Iron Picket Balustrade',
    category: 'Guardrail & Balustrade Systems',
    sku: 'GRD-IRON-SQ58',
    csiMasterFormat: '06 43 16',
    ircCodeRef: 'IRC R312.1.2 / R312.1.3 (<4" Sphere)',
    description:
      '36" residential guardrail run with 4055 box oak newel posts, white oak 6010 plowed top rail, and 5/8" matte-black hollow iron balusters @ <3-7/8" clear spacing.',
    dimensionsM: [2.4384, 0.96, 0.75],
    build: () => {
      const grp = buildBalustradeRun3D({
        points: [
          [-1.1, 0],
          [1.0, 0],
          [1.0, 0.65],
        ],
        heightM: 0.9144,
        guardStyle: 'square-picket',
        treadSpecies: 'white-oak',
        hasToeKick: true,
      })
      const oak = getTreadMaterialForSpecies('white-oak')
      addBoxPart(grp, [2.36, 0.042, 0.34], [-0.02, -0.021, 0], oak, [0, 0, 0], 'GalleryNosingMain')
      addBoxPart(grp, [0.34, 0.042, 0.86], [1.0, -0.021, 0.35], oak, [0, 0, 0], 'GalleryNosingReturn')
      return grp
    },
  },
  {
    id: 'guard-turned-wood-colonial',
    name: 'Colonial 1-3/4" Turned Pin-Top Baluster & 4091 Newel Guard',
    category: 'Guardrail & Balustrade Systems',
    sku: 'GRD-WOOD-TURN175',
    csiMasterFormat: '06 43 16',
    ircCodeRef: 'IRC R312.1.2 / R312.1.3',
    description:
      'Traditional primed turned wood baluster system with select red oak handrail, closed shoe rail, and turned 4091 colonial starting & corner newels.',
    dimensionsM: [2.4384, 0.96, 0.75],
    build: () => {
      const grp = buildBalustradeRun3D({
        points: [
          [-1.1, 0],
          [1.0, 0],
          [1.0, 0.65],
        ],
        heightM: 0.9144,
        guardStyle: 'turned-baluster',
        treadSpecies: 'red-oak',
        hasToeKick: true,
      })
      const roak = getTreadMaterialForSpecies('red-oak')
      addBoxPart(grp, [2.36, 0.042, 0.34], [-0.02, -0.021, 0], roak, [0, 0, 0], 'GalleryNosingMain')
      addBoxPart(grp, [0.34, 0.042, 0.86], [1.0, -0.021, 0.35], roak, [0, 0, 0], 'GalleryNosingReturn')
      return grp
    },
  },
  {
    id: 'guard-stainless-cable-316',
    name: 'Type 316 Marine Stainless Horizontal Cable Guardrail',
    category: 'Guardrail & Balustrade Systems',
    sku: 'GRD-SS316-CABLE',
    csiMasterFormat: '05 73 16',
    ircCodeRef: 'IRC R312.1.3 (Tensioned @ 3-1/8" OC)',
    description:
      '2x2 powder-coated steel posts with 1/8" 1x19 Type 316 marine stainless cables @ 3-1/8" OC to prevent 4" sphere passage under deflection, topped with white oak cap.',
    dimensionsM: [2.3, 1.0, 0.95],
    build: () => {
      const grp = buildBalustradeRun3D({
        points: [
          [-1.05, 0],
          [0.95, 0],
          [0.95, 0.85],
        ],
        heightM: 0.9652,
        guardStyle: 'stainless-cable',
        treadSpecies: 'white-oak',
        hasToeKick: false,
      })
      const oak = getTreadMaterialForSpecies('white-oak')
      addBoxPart(grp, [2.26, 0.042, 0.34], [-0.02, -0.021, 0], oak, [0, 0, 0], 'GalleryNosingMain')
      addBoxPart(grp, [0.34, 0.042, 1.06], [0.95, -0.021, 0.45], oak, [0, 0, 0], 'GalleryNosingReturn')
      return grp
    },
  },
  {
    id: 'guard-frameless-glass-sgp',
    name: '12mm Tempered Laminated SGP Frameless Glass Balustrade',
    category: 'Guardrail & Balustrade Systems',
    sku: 'GRD-GLASS-12MM-SGP',
    csiMasterFormat: '05 73 13',
    ircCodeRef: 'IBC 1015.3 / 2407 (42" Structural Glass Guard)',
    description:
      '42" IBC structural laminated low-iron glass guard mounted in anodized heavy aluminum base shoe with walnut top cap rail.',
    dimensionsM: [2.3, 1.11, 0.95],
    build: () => {
      const grp = buildBalustradeRun3D({
        points: [
          [-1.05, 0],
          [0.95, 0],
          [0.95, 0.85],
        ],
        heightM: 1.0668,
        guardStyle: 'frameless-glass',
        treadSpecies: 'walnut',
        hasToeKick: false,
      })
      const walnut = getTreadMaterialForSpecies('walnut')
      addBoxPart(grp, [2.26, 0.042, 0.34], [-0.02, -0.021, 0], walnut, [0, 0, 0], 'GalleryNosingMain')
      addBoxPart(grp, [0.34, 0.042, 1.06], [0.95, -0.021, 0.45], walnut, [0, 0, 0], 'GalleryNosingReturn')
      return grp
    },
  },
  {
    id: 'guard-flat-bar-modern',
    name: 'Matte-Black 1/2" x 1-1/2" Architectural Steel Flat-Bar Guard',
    category: 'Guardrail & Balustrade Systems',
    sku: 'GRD-STEEL-FLATBAR',
    csiMasterFormat: '05 52 13',
    ircCodeRef: 'IBC 1015.3 / 1015.4 (42" Commercial Guard)',
    description:
      'Welded architectural flat-bar steel guardrail panel with 42" IBC guard height, top & bottom channels, and L-corner return.',
    dimensionsM: [2.2, 1.11, 1.3],
    build: () => {
      const grp = buildBalustradeRun3D({
        points: [
          [-1.0, 0],
          [1.0, 0],
          [1.0, 1.1],
        ],
        heightM: 1.0668,
        guardStyle: 'flat-bar-modern',
        treadSpecies: 'hard-maple',
        hasToeKick: true,
      })
      const conc = getTreadMaterialForSpecies('concrete')
      addBoxPart(grp, [2.26, 0.048, 0.34], [0, -0.024, 0], conc, [0, 0, 0], 'GalleryNosingMain')
      addBoxPart(grp, [0.34, 0.048, 1.3], [1.0, -0.024, 0.56], conc, [0, 0, 0], 'GalleryNosingReturn')
      return grp
    },
  },
  {
    id: 'guard-craftsman-mission',
    name: 'Quarter-Sawn Mission Square-Slat Craftsman Balustrade',
    category: 'Guardrail & Balustrade Systems',
    sku: 'GRD-OAK-MISSION',
    csiMasterFormat: '06 43 16',
    ircCodeRef: 'IRC R312.1.2 / R312.1.3',
    description:
      'Arts & Crafts quarter-sawn white oak balustrade featuring 6x6 paneled Mission box newels, wide flat slats, and chamfered cap rail.',
    dimensionsM: [2.4384, 0.96, 0.75],
    build: () => {
      const grp = buildBalustradeRun3D({
        points: [
          [-1.1, 0],
          [1.0, 0],
          [1.0, 0.65],
        ],
        heightM: 0.9144,
        guardStyle: 'craftsman-panel',
        treadSpecies: 'white-oak',
        hasToeKick: true,
      })
      const oak = getTreadMaterialForSpecies('white-oak')
      addBoxPart(grp, [2.36, 0.042, 0.34], [-0.02, -0.021, 0], oak, [0, 0, 0], 'GalleryNosingMain')
      addBoxPart(grp, [0.34, 0.042, 0.86], [1.0, -0.021, 0.35], oak, [0, 0, 0], 'GalleryNosingReturn')
      return grp
    },
  },

  // ── 3. Stringers, Hardware & Millwork (6) ──────────────────────────────────
  {
    id: 'part-notched-2x12-carriage',
    name: '2x12 DF-L #1 Notched Stair Carriage (>=5.0" Effective Throat)',
    category: 'Stringers, Hardware & Millwork',
    sku: 'STR-CARR-2X12-DFL1',
    csiMasterFormat: '06 43 13',
    ircCodeRef: 'AWC DCA 6 / IRC R502.10 (5.0" Min Throat)',
    description:
      'Precision-notched 2x12 Douglas Fir-Larch #1 cut stair carriage maintaining >=5.0" effective uncut throat depth with bottom kicker plate and top connector.',
    dimensionsM: [1.8669, 1.3335, 0.18],
    build: buildNotched2x12CarriageGroup,
  },
  {
    id: 'part-lvl-engineered-stringer',
    name: '1-3/4" x 11-7/8" 2.0E LVL Engineered Closed Stringer',
    category: 'Stringers, Hardware & Millwork',
    sku: 'STR-CARR-LVL-1188',
    csiMasterFormat: '06 43 13',
    ircCodeRef: 'IRC R502.1.2 (16.5 ft Span Capacity)',
    description:
      'Full-depth unnotched 2.0E Laminated Veneer Lumber stair stringer with steel tread ledger cleats for long-span open stairwell flights up to 16\'-6".',
    dimensionsM: [2.4, 1.65, 0.09],
    build: buildLvlEngineeredStringerGroup,
  },
  {
    id: 'part-mc12-steel-channel',
    name: 'A36 MC12x10.6 Structural Channel Stringer & Welded Saddles',
    category: 'Stringers, Hardware & Millwork',
    sku: 'STR-STEEL-MC12X106',
    csiMasterFormat: '05 51 00',
    ircCodeRef: 'IBC 1607.8 / AISC 360',
    description:
      'Shop-primed and powder-coated MC12x10.6 structural steel channel stringer with shop-welded horizontal tread carrier angles, base anchor plate, and header shear tab.',
    dimensionsM: [2.5, 1.72, 0.14],
    build: buildMc12SteelChannelGroup,
  },
  {
    id: 'part-simpson-lscz-connector',
    name: 'Simpson Strong-Tie LSCZ ZMAX Adjustable Stringer Connector',
    category: 'Stringers, Hardware & Millwork',
    sku: 'SIM-LSCZ',
    csiMasterFormat: '06 05 23',
    ircCodeRef: 'IRC R502.10 / AWC DCA 6',
    description:
      'Field-adjustable ZMAX galvanized 18-gauge steel stair-stringer connector securing notched wood stringer heel to rim joist or stairwell header.',
    dimensionsM: [0.16, 0.22, 0.09],
    build: () => buildConnectorWithFallback('LSCZ'),
  },
  {
    id: 'part-simpson-hus210-hanger',
    name: 'Simpson Strong-Tie HUS210-2 Heavy Double Trimmer Hanger',
    category: 'Stringers, Hardware & Millwork',
    sku: 'SIM-HUS210-2',
    csiMasterFormat: '06 05 23',
    ircCodeRef: 'IRC R502.10 (Stairwell Framing)',
    description:
      'Double-shear heavy face-mount joist hanger supporting doubled 2x10/2x12 or 2-ply LVL stairwell headers transferring tail-joist and stringer loads.',
    dimensionsM: [0.18, 0.24, 0.11],
    build: () => buildConnectorWithFallback('HUS210-2'),
  },
  {
    id: 'part-graspable-handrail-return',
    name: 'Type I Graspable 1-3/4" Oak Wall Handrail w/ Mitered Returns',
    category: 'Stringers, Hardware & Millwork',
    sku: 'MLW-6010-HR-OAK',
    csiMasterFormat: '06 43 16',
    ircCodeRef: 'IRC R311.7.8.2 / R311.7.8.5',
    description:
      'Continuous Type I circular hardwood handrail (1-1/4" to 2" cross-section) with 1-1/2" minimum clear wall standoffs and 90-degree mitered safety wall returns.',
    dimensionsM: [1.85, 1.15, 0.1],
    build: buildGraspableHandrailReturnGroup,
  },

  // ── 4. Stairwell Framing & Code Cutaways (6) ───────────────────────────────
  {
    id: 'cutaway-headroom-opening-6ft8',
    name: 'IRC R311.7.2 6\'-8" (80") Stairwell Headroom Slab Cutaway',
    category: 'Stairwell Framing & Code Cutaways',
    sku: 'CUT-IRC-HEADROOM-80',
    csiMasterFormat: '06 11 00',
    ircCodeRef: 'IRC R311.7.2 / IBC 1011.3 (80" Min Vertical Headroom)',
    description:
      'Architectural section cutaway illustrating the critical vertical tangent plumb line from tread nosing to upper floor header soffit preserving >=6\'-8" (2.032m) clearance.',
    dimensionsM: [1.4, 2.85, 4.5],
    build: buildHeadroomCutawayGroup,
  },
  {
    id: 'cutaway-stairwell-trimmer-header',
    name: 'IRC R502.10 Doubled LVL Stairwell Trimmer & Header Assembly',
    category: 'Stairwell Framing & Code Cutaways',
    sku: 'BM-LVL-2P-1188',
    csiMasterFormat: '06 17 13',
    ircCodeRef: 'IRC R502.10 (Framing of Floor Openings)',
    description:
      '2-ply 1-3/4" x 11-7/8" 2.0E LVL perimeter stairwell framing ring with heavy HHUS/HUS double-shear hangers for openings >4 ft perpendicular to joists.',
    dimensionsM: [1.3, 0.31, 3.2],
    build: () =>
      buildTrimmerHeader3D({
        openingPolygon: [
          [-0.6, -1.55],
          [0.6, -1.55],
          [0.6, 1.55],
          [-0.6, 1.55],
        ],
        slabThicknessM: 0.3016,
      }),
  },
  {
    id: 'cutaway-r302-gypsum-soffit',
    name: 'IRC R302.7 Gypsum Under-Stair Fire Soffit & R302.11 Fireblocking',
    category: 'Stairwell Framing & Code Cutaways',
    sku: 'GYP-USG-58X-SOFFIT',
    csiMasterFormat: '09 29 00',
    ircCodeRef: 'IRC R302.7 / R302.11(3)',
    description:
      'Cutaway assembly showing enclosed accessible under-stair storage protected with 1/2" / 5/8" Type X gypsum board soffit and solid 2x top/bottom stringer fireblocking.',
    dimensionsM: [1.05, 2.45, 3.25],
    build: buildR302GypsumSoffitCutawayGroup,
  },
  {
    id: 'cutaway-winder-walkline',
    name: 'IRC R311.7.5.2.1 90-Degree Winder Tread & 12" Walk-Line Cutaway',
    category: 'Stairwell Framing & Code Cutaways',
    sku: 'CUT-IRC-WINDER-WL12',
    csiMasterFormat: '06 43 13',
    ircCodeRef: 'IRC R311.7.5.2.1 (>=6" Narrow / >=10" @ 12" Walk Line)',
    description:
      'Three-step 90-degree winder turn demonstrating >=6.0" minimum tread depth at the narrow apex and >=10.0" tread depth along the 12" offset walk-line locus.',
    dimensionsM: [1.8, 1.4, 1.6],
    build: buildWinderWalklineCutawayGroup,
  },
  {
    id: 'cutaway-dollhouse-rail-split',
    name: 'Dollhouse Level-Isolate Split Balustrade Stair Assembly',
    category: 'Stairwell Framing & Code Cutaways',
    sku: 'CUT-DOLLHOUSE-SPLIT',
    csiMasterFormat: '06 43 16',
    ircCodeRef: 'IRC R311.7.8 / Dollhouse Cutaway Plane',
    description:
      'Multi-flight stair assembly split across a mid-storey 1.52m cutaway plane, separating lower-flight and upper-flight rail groups for clean 1F/2F dollhouse view modes.',
    dimensionsM: [2.25, 3.048, 3.05],
    build: () => {
      const { stairNode, nodesMap } = makeSyntheticStairNodes(
        { name: 'Dollhouse Split Stair', width: 1.0668 },
        [
          {
            segmentType: 'stair',
            width: 1.0668,
            length: 1.8669,
            height: 1.524,
            stepCount: 7,
            attachmentSide: 'front',
          },
          {
            segmentType: 'landing',
            width: 1.0668,
            length: 1.0668,
            height: 0,
            stepCount: 0,
            attachmentSide: 'front',
          },
          {
            segmentType: 'stair',
            width: 1.0668,
            length: 1.8669,
            height: 1.524,
            stepCount: 7,
            attachmentSide: 'left',
          },
        ],
      )
      const built = buildArchitecturalStair3D(stairNode, nodesMap, {
        style: 'oak-stringer',
        guardStyle: 'stainless-cable',
        treadSpecies: 'white-oak',
        cutawayRailSplitY: 1.524,
      })
      const ghostUpperMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        roughness: 0.35,
        metalness: 0.25,
        transparent: true,
        opacity: 0.42,
      })
      for (const upGrp of built.upperRailGroups) {
        upGrp.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            ;(obj as THREE.Mesh).material = ghostUpperMat
          }
        })
      }
      const cutawayDatumMat = new THREE.MeshStandardMaterial({
        color: 0x0ea5e9,
        roughness: 0.4,
        metalness: 0.15,
        transparent: true,
        opacity: 0.22,
      })
      addBoxPart(
        built.root,
        [2.65, 0.016, 3.1],
        [0.68, 1.524, 1.5],
        cutawayDatumMat,
        [0, 0, 0],
        'DollhouseCutawayDatumPlane',
      )
      return built.root
    },
  },
  {
    id: 'cutaway-2f-gallery-well',
    name: 'Second-Floor Gallery Overlook Guardrail & Trimmer Well',
    category: 'Stairwell Framing & Code Cutaways',
    sku: 'CUT-2F-GALLERY-WELL',
    csiMasterFormat: '06 43 16',
    ircCodeRef: 'IRC R312.1.1 / R502.10 (>30" Drop Open Well)',
    description:
      'Complete second-floor stairwell arrival well combining doubled LVL trimmer framing, white oak gallery flooring nosings, and 38" U-shaped overlook guardrail.',
    dimensionsM: [3.1, 1.25, 3.65],
    build: build2FGalleryWellCutawayGroup,
  },
])
