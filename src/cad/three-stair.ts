/**
 * Multi-flight Three.js architectural stair, balustrade, stairwell framing, and Simpson
 * hardware builder for `@kruschdev/pascal-plugin-stairs/cad`.
 *
 * Purity (`INV-STR-01`) & Superset Parity (`INV-STR-04`):
 * - Zero React, DOM, `@pascal-app/*`, `node:*`, or `bun:*` imports.
 * - Self-contained `rotateStairXZ`, `collectOrderedStairSegments`, and `computeSegmentTransforms`
 *   so `./cad` has zero dependency on `src/irc/solver.ts`.
 * - Supports all 6 `StairConstructionStyle`s, all 6 `StairGuardStyle`s, `IRC R311.7.8` graspable
 *   wall handrails with cast brackets & 90° wall returns, `IRC R302.7` gypsum soffits, and
 *   `isUpperStairRail: true` cutaway-plane rail splitting.
 */

import * as THREE from 'three'
import {
  INCH_M,
  finiteOr,
  type RailSideMode,
  type StairConstructionStyle,
  type StairGuardStyle,
  type StairStringerStock,
  type StairTreadSpecies,
  type UnderStairSoffitKind,
  type Vec2,
  type Vec3,
} from '../irc/tables'
import {
  createStairsMaterialPool,
  getTreadMaterialForSpecies,
  type StairsMaterialPool,
} from './materials'

export interface StairSegmentLike {
  id: string
  segmentType: 'stair' | 'landing' | 'winder'
  attachmentSide: 'front' | 'left' | 'right' | 'back'
  turnDirection?: 'left' | 'right'
  width: number
  length: number
  height: number
  stepCount: number
}

export interface SegmentLocalTransform {
  position: Vec3
  rotation: number
}

export function rotateStairXZ(x: number, z: number, angleRad: number): Vec2 {
  const c = Math.cos(angleRad)
  const s = Math.sin(angleRad)
  return [x * c + z * s, -x * s + z * c]
}

export function collectOrderedStairSegments(
  stair: Record<string, unknown>,
  allNodes: Readonly<Record<string, Record<string, unknown>>>,
): StairSegmentLike[] {
  const out: StairSegmentLike[] = []
  const rawChildren = Array.isArray(stair.children) ? stair.children : []
  const seen = new Set<string>()

  const parseSeg = (raw: Record<string, unknown>, fallbackId: string): StairSegmentLike => {
    const rawType = String(raw.segmentType ?? 'stair')
    const segmentType: 'stair' | 'landing' | 'winder' =
      rawType === 'landing' ? 'landing' : rawType === 'winder' ? 'winder' : 'stair'
    const rawAttach = String(raw.attachmentSide ?? 'front')
    const attachmentSide: 'front' | 'left' | 'right' | 'back' =
      rawAttach === 'left' || rawAttach === 'right' || rawAttach === 'back' ? rawAttach : 'front'
    const rawTurn = String(raw.turnDirection ?? '')
    const turnDirection: 'left' | 'right' | undefined =
      rawTurn === 'left' || rawTurn === 'right' ? rawTurn : undefined

    const width = Math.max(0.25, finiteOr(raw.width, finiteOr(stair.width, 1.0668)))
    const length = Math.max(0.08, finiteOr(raw.length, segmentType === 'landing' ? width : 2.8))
    const height = segmentType === 'landing' ? 0 : Math.max(0, finiteOr(raw.height, 1.5))
    const stepCount =
      segmentType === 'landing'
        ? 0
        : Math.max(1, Math.round(finiteOr(raw.stepCount, segmentType === 'winder' ? 3 : 14)))

    return {
      id: typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : fallbackId,
      segmentType,
      attachmentSide,
      turnDirection,
      width,
      length,
      height,
      stepCount,
    }
  }

  for (let i = 0; i < rawChildren.length; i++) {
    const childRef = rawChildren[i]
    if (typeof childRef === 'string') {
      const node = allNodes[childRef]
      if (node && (node.type === 'stair-segment' || node.segmentType !== undefined)) {
        seen.add(childRef)
        out.push(parseSeg(node, childRef))
      }
    } else if (childRef && typeof childRef === 'object') {
      const rec = childRef as Record<string, unknown>
      const id = typeof rec.id === 'string' ? rec.id : `seg_${i}`
      seen.add(id)
      out.push(parseSeg(rec, id))
    }
  }

  if (out.length === 0 && typeof stair.id === 'string' && stair.id.length > 0) {
    const keys = Object.keys(allNodes)
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]
      if (!k || seen.has(k)) continue
      const node = allNodes[k]
      if (node && node.parentId === stair.id && (node.type === 'stair-segment' || node.segmentType !== undefined)) {
        seen.add(k)
        out.push(parseSeg(node, k))
      }
    }
  }

  return out
}

export function computeSegmentTransforms(
  segments: ReadonlyArray<StairSegmentLike>,
): SegmentLocalTransform[] {
  const transforms: SegmentLocalTransform[] = []
  for (let i = 0; i < segments.length; i++) {
    const cur = segments[i]
    if (!cur) continue
    if (i === 0) {
      transforms.push({ position: [0, 0, 0], rotation: 0 })
      continue
    }
    const prev = segments[i - 1]
    const prevTf = transforms[i - 1]
    if (!prev || !prevTf) {
      transforms.push({ position: [0, 0, 0], rotation: 0 })
      continue
    }

    let localAttachX = 0
    let localAttachZ = prev.length
    let deltaRot = 0

    if (cur.attachmentSide === 'left') {
      localAttachX = prev.width / 2
      localAttachZ = Math.max(cur.width / 2, prev.length - cur.width / 2)
      deltaRot = Math.PI / 2
    } else if (cur.attachmentSide === 'right') {
      localAttachX = -prev.width / 2
      localAttachZ = Math.max(cur.width / 2, prev.length - cur.width / 2)
      deltaRot = -Math.PI / 2
    } else if (cur.attachmentSide === 'back') {
      localAttachX = -(prev.width - cur.width) / 2
      localAttachZ = 0
      deltaRot = Math.PI
    } else {
      localAttachX = 0
      localAttachZ = prev.length
      deltaRot = 0
    }

    const [wx, wz] = rotateStairXZ(localAttachX, localAttachZ, prevTf.rotation)
    transforms.push({
      position: [
        prevTf.position[0] + wx,
        prevTf.position[1] + prev.height,
        prevTf.position[2] + wz,
      ],
      rotation: prevTf.rotation + deltaRot,
    })
  }
  return transforms
}

export interface BuildArchitecturalStairOptions {
  /** Base level world elevation Y (default 0) */
  levelY?: number
  /** Visual construction style (default `'oak-stringer'`) */
  style?: StairConstructionStyle
  /** Alias for `style` matching `StairsAssemblyNode.constructionStyle` */
  constructionStyle?: StairConstructionStyle
  /** Balustrade/guard infill style (default `'square-picket'`) */
  guardStyle?: StairGuardStyle
  /** Hardwood/concrete tread wear species (default `'white-oak'`) */
  treadSpecies?: StairTreadSpecies
  /** Structural stringer stock designation */
  stringerStock?: StairStringerStock
  /** Under-stair fire-protection soffit kind (`IRC R302.7`) */
  underStairSoffit?: UnderStairSoffitKind
  /** Open-guardrail side in segment-local frame: `'left'` (+X), `'right'` (-X), `'both'`, or `'none'` */
  openGuardSide?: RailSideMode
  /** Wall-mounted handrail side: `'left'` (+X), `'right'` (-X), `'both'`, or `'none'` */
  wallHandrailSide?: RailSideMode
  /** Guardrail height in meters (default `0.9144m` = `36"` IRC or `1.0668m` = `42"` IBC) */
  guardrailHeightM?: number
  /** Alias for `guardrailHeightM` matching `StairsAssemblyNode.guardHeightM` */
  guardHeightM?: number
  /** Handrail height in meters (default `0.9144m` = `36"` per `IRC R311.7.8`) */
  handrailHeightM?: number
  /** Stair-local Y above which sloped railings are tagged `isUpperStairRail: true` for cutaway hiding */
  cutawayRailSplitY?: number
  /** Render Simpson connectors & detailed millwork trims (default `true`) */
  renderDetailedMillwork?: boolean
  /** Optional custom material overrides */
  treadMaterial?: THREE.Material
  riserMaterial?: THREE.Material
  stringerMaterial?: THREE.Material
  soffitMaterial?: THREE.Material
  railingMaterial?: THREE.Material
}

export interface BuiltArchitecturalStair3D {
  root: THREE.Group
  upperRailGroups: THREE.Group[]
  totalSteps: number
  totalRiseM: number
  stepRiseIn: number
  stepRunIn: number
}

function addOrientedBar(
  parent: THREE.Object3D,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  widthX: number,
  heightY: number,
  mat: THREE.Material,
  cylindrical = false,
): void {
  const len = p0.distanceTo(p1)
  if (!Number.isFinite(len) || len < 0.008) return

  const geo = cylindrical
    ? new THREE.CylinderGeometry(widthX * 0.5, widthX * 0.5, len, 14)
    : new THREE.BoxGeometry(widthX, heightY, len)
  if (cylindrical) {
    geo.rotateX(Math.PI / 2)
  }

  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.copy(p0).add(p1).multiplyScalar(0.5)
  const dir = p1.clone().sub(p0).normalize()
  const up = new THREE.Vector3(0, 1, 0)
  if (Math.abs(dir.dot(up)) > 0.999) {
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir)
  } else {
    const right = new THREE.Vector3().crossVectors(up, dir).normalize()
    const orthoUp = new THREE.Vector3().crossVectors(dir, right).normalize()
    const m = new THREE.Matrix4().makeBasis(right, orthoUp, dir)
    mesh.quaternion.setFromRotationMatrix(m)
  }
  mesh.castShadow = true
  mesh.receiveShadow = true
  parent.add(mesh)
}

function buildNewelPostMesh(
  guardStyle: StairGuardStyle,
  postHeightM: number,
  treadMat: THREE.Material,
  pool: StairsMaterialPool,
): THREE.Group {
  const g = new THREE.Group()
  const h = Math.max(0.2, postHeightM)

  if (guardStyle === 'turned-baluster') {
    const baseH = Math.min(0.32, h * 0.34)
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.088, baseH, 0.088), treadMat)
    base.position.y = baseH / 2
    base.castShadow = true
    g.add(base)

    const shaftH = Math.max(0.08, h - baseH - 0.05)
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.04, shaftH, 16), treadMat)
    shaft.position.y = baseH + shaftH / 2
    shaft.castShadow = true
    g.add(shaft)

    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.036, 0.098), treadMat)
    cap.position.y = h - 0.018
    cap.castShadow = true
    g.add(cap)
    return g
  }

  if (guardStyle === 'stainless-cable' || guardStyle === 'flat-bar-modern') {
    const postW = guardStyle === 'flat-bar-modern' ? 0.018 : 0.05
    const postD = 0.05
    const post = new THREE.Mesh(new THREE.BoxGeometry(postW, h, postD), pool.powderCoatedSteel)
    post.position.y = h / 2
    post.castShadow = true
    g.add(post)

    const flange = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.01, 0.095), pool.powderCoatedSteel)
    flange.position.y = 0.005
    g.add(flange)
    return g
  }

  if (guardStyle === 'craftsman-panel') {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.132, h, 0.132), treadMat)
    post.position.y = h / 2
    post.castShadow = true
    g.add(post)

    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.146, 0.024, 0.146), treadMat)
    collar.position.y = Math.max(0.08, h - 0.08)
    g.add(collar)

    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.164, 0.032, 0.164), treadMat)
    cap.position.y = h + 0.014
    cap.castShadow = true
    g.add(cap)
    return g
  }

  // Default `'square-picket'` box oak newel
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.086, h, 0.086), treadMat)
  post.position.y = h / 2
  post.castShadow = true
  g.add(post)

  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.104, 0.026, 0.104), treadMat)
  cap.position.y = h + 0.013
  cap.castShadow = true
  g.add(cap)
  return g
}

function buildGlassPanelGeometry(
  s0: number,
  s1: number,
  y0Bot: number,
  y1Bot: number,
  panelHeight: number,
  thicknessM: number,
): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(s0, y0Bot)
  shape.lineTo(s1, y1Bot)
  shape.lineTo(s1, y1Bot + panelHeight)
  shape.lineTo(s0, y0Bot + panelHeight)
  shape.closePath()

  const geo = new THREE.ExtrudeGeometry(shape, { depth: thicknessM, bevelEnabled: false })
  geo.translate(0, 0, -thicknessM / 2)
  geo.rotateY(-Math.PI / 2)
  geo.computeVertexNormals()
  return geo
}

function addStyledGuardSpan(
  parent: THREE.Group,
  pStart: THREE.Vector3,
  pEnd: THREE.Vector3,
  railHeightM: number,
  guardStyle: StairGuardStyle,
  treadMat: THREE.Material,
  pool: StairsMaterialPool,
  overrideRailMat?: THREE.Material,
  includeStartPost = true,
  includeEndPost = true,
): void {
  const dx = pEnd.x - pStart.x
  const dy = pEnd.y - pStart.y
  const dz = pEnd.z - pStart.z
  const horizLen = Math.hypot(dx, dz)
  if (!Number.isFinite(horizLen) || horizLen < 0.06) return

  const h = Math.max(0.4, railHeightM)
  const topA = pStart.clone().add(new THREE.Vector3(0, h, 0))
  const topB = pEnd.clone().add(new THREE.Vector3(0, h, 0))

  if (guardStyle === 'frameless-glass') {
    const shoeA = pStart.clone().add(new THREE.Vector3(0, 0.048, 0))
    const shoeB = pEnd.clone().add(new THREE.Vector3(0, 0.048, 0))
    addOrientedBar(parent, shoeA, shoeB, 0.062, 0.096, overrideRailMat ?? pool.anodizedAluminum)
    addOrientedBar(parent, topA, topB, 0.034, 0.028, overrideRailMat ?? pool.stainless316)

    const spanGrp = new THREE.Group()
    spanGrp.position.copy(pStart)
    spanGrp.rotation.y = Math.atan2(dx, dz)

    const liteCount = Math.max(1, Math.ceil(horizLen / 1.15))
    const gap = 0.012
    const slope = dy / horizLen
    const panelH = Math.max(0.22, h - 0.095)

    for (let i = 0; i < liteCount; i++) {
      const s0 = (i / liteCount) * horizLen + gap * 0.5
      const s1 = ((i + 1) / liteCount) * horizLen - gap * 0.5
      if (s1 - s0 < 0.05) continue
      const y0Bot = s0 * slope + 0.082
      const y1Bot = s1 * slope + 0.082
      const glassGeo = buildGlassPanelGeometry(s0, s1, y0Bot, y1Bot, panelH, 0.012)
      const glassMesh = new THREE.Mesh(glassGeo, pool.laminatedGlass)
      spanGrp.add(glassMesh)
    }
    parent.add(spanGrp)
    return
  }

  // Posts at span ends
  if (includeStartPost) {
    const postA = buildNewelPostMesh(guardStyle, h + 0.04, treadMat, pool)
    postA.position.copy(pStart)
    parent.add(postA)
  }
  if (includeEndPost) {
    const postB = buildNewelPostMesh(guardStyle, h + 0.04, treadMat, pool)
    postB.position.copy(pEnd)
    parent.add(postB)
  }

  // Top cap rail
  if (guardStyle === 'flat-bar-modern') {
    addOrientedBar(parent, topA, topB, 0.052, 0.018, overrideRailMat ?? pool.powderCoatedSteel)
  } else {
    addOrientedBar(parent, topA, topB, 0.058, 0.042, overrideRailMat ?? treadMat)
  }

  if (guardStyle === 'stainless-cable') {
    const cableSpacing = 0.078 // 3-1/16" (< 4" IRC R312.1.3 sphere rule)
    const cableCount = Math.max(3, Math.floor((h - 0.11) / cableSpacing))
    for (let c = 1; c <= cableCount; c++) {
      const yOff = 0.06 + c * cableSpacing
      if (yOff >= h - 0.03) break
      const cA = pStart.clone().add(new THREE.Vector3(0, yOff, 0))
      const cB = pEnd.clone().add(new THREE.Vector3(0, yOff, 0))
      addOrientedBar(parent, cA, cB, 0.0055, 0.0055, pool.stainless316, true)
    }
    if (horizLen > 1.35) {
      const midCount = Math.floor(horizLen / 1.2)
      const spreaderGeo = new THREE.BoxGeometry(0.012, Math.max(0.2, h - 0.06), 0.022)
      for (let m = 1; m <= midCount; m++) {
        const t = m / (midCount + 1)
        const spreader = new THREE.Mesh(spreaderGeo, pool.stainless316)
        spreader.position.set(
          pStart.x + dx * t,
          pStart.y + dy * t + h * 0.5,
          pStart.z + dz * t,
        )
        parent.add(spreader)
      }
    }
    return
  }

  // Bottom shoe rail for vertical-baluster styles
  const shoeY = guardStyle === 'craftsman-panel' ? 0.085 : 0.075
  const botA = pStart.clone().add(new THREE.Vector3(0, shoeY, 0))
  const botB = pEnd.clone().add(new THREE.Vector3(0, shoeY, 0))
  const shoeMat =
    overrideRailMat ??
    (guardStyle === 'turned-baluster' || guardStyle === 'craftsman-panel'
      ? treadMat
      : pool.powderCoatedSteel)
  addOrientedBar(parent, botA, botB, 0.04, 0.03, shoeMat)

  const picketH = Math.max(0.14, h - shoeY - 0.03)

  if (guardStyle === 'turned-baluster') {
    const count = Math.max(2, Math.floor(horizLen / 0.098))
    const shaftGeo = new THREE.CylinderGeometry(0.013, 0.016, picketH * 0.64, 10)
    const blockGeo = new THREE.BoxGeometry(0.03, picketH * 0.18, 0.03)
    const collarGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.022, 10)
    const balMat = overrideRailMat ?? pool.paintedRiser

    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count
      const bx = pStart.x + dx * t
      const by = pStart.y + dy * t + shoeY
      const bz = pStart.z + dz * t

      const bBot = new THREE.Mesh(blockGeo, balMat)
      bBot.position.set(bx, by + picketH * 0.09, bz)
      parent.add(bBot)

      const shaft = new THREE.Mesh(shaftGeo, balMat)
      shaft.position.set(bx, by + picketH * 0.5, bz)
      shaft.castShadow = true
      parent.add(shaft)

      const collar = new THREE.Mesh(collarGeo, balMat)
      collar.position.set(bx, by + picketH * 0.54, bz)
      parent.add(collar)

      const bTop = new THREE.Mesh(blockGeo, balMat)
      bTop.position.set(bx, by + picketH * 0.91, bz)
      parent.add(bTop)
    }
    return
  }

  if (guardStyle === 'craftsman-panel') {
    // 2.6" wide slats @ 5.5" OC -> < 3.0" clear gap (< 4" sphere rule)
    const count = Math.max(2, Math.floor(horizLen / 0.14))
    const slatGeo = new THREE.BoxGeometry(0.02, picketH, 0.066)
    const slatAngleY = Math.atan2(dx, dz)
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count
      const slat = new THREE.Mesh(slatGeo, overrideRailMat ?? treadMat)
      slat.position.set(
        pStart.x + dx * t,
        pStart.y + dy * t + shoeY + picketH * 0.5,
        pStart.z + dz * t,
      )
      slat.rotation.y = slatAngleY
      slat.castShadow = true
      parent.add(slat)
    }
    return
  }

  // `'square-picket'` or `'flat-bar-modern'` (< 4" sphere spacing = 0.098m OC)
  const count = Math.max(2, Math.floor(horizLen / 0.098))
  const picketW = guardStyle === 'flat-bar-modern' ? 0.01 : 0.016
  const picketD = guardStyle === 'flat-bar-modern' ? 0.036 : 0.016
  const picketGeo = new THREE.BoxGeometry(picketW, picketH, picketD)
  const picketMat = overrideRailMat ?? pool.powderCoatedSteel
  const rotY = Math.atan2(dx, dz)

  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count
    const picket = new THREE.Mesh(picketGeo, picketMat)
    picket.position.set(
      pStart.x + dx * t,
      pStart.y + dy * t + shoeY + picketH * 0.5,
      pStart.z + dz * t,
    )
    picket.rotation.y = rotY
    picket.castShadow = true
    parent.add(picket)
  }
}

function buildWallBracketUnit(wallDirX: number, pool: StairsMaterialPool): THREE.Group {
  const g = new THREE.Group()
  const dir = wallDirX >= 0 ? 1 : -1

  const rosette = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.008, 14),
    pool.castBronze,
  )
  rosette.rotation.z = Math.PI / 2
  rosette.position.set(dir * 0.052, -0.048, 0)
  g.add(rosette)

  const armHoriz = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.014), pool.castBronze)
  armHoriz.position.set(dir * 0.026, -0.048, 0)
  g.add(armHoriz)

  const armStem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.007, 0.048, 10), pool.castBronze)
  armStem.position.set(0, -0.024, 0)
  g.add(armStem)

  return g
}

function addWallHandrailSpan(
  parent: THREE.Group,
  pStart: THREE.Vector3,
  pEnd: THREE.Vector3,
  handrailHeightM: number,
  wallDirX: number,
  treadMat: THREE.Material,
  pool: StairsMaterialPool,
  returnStart: boolean,
  returnEnd: boolean,
  overrideRailMat?: THREE.Material,
): void {
  const horizLen = Math.hypot(pEnd.x - pStart.x, pEnd.z - pStart.z)
  if (!Number.isFinite(horizLen) || horizLen < 0.06) return

  const railMat = overrideRailMat ?? treadMat
  const topA = pStart.clone().add(new THREE.Vector3(0, handrailHeightM, 0))
  const topB = pEnd.clone().add(new THREE.Vector3(0, handrailHeightM, 0))

  // Type I 1-3/4" (0.0445m) graspable cylindrical handrail (IRC R311.7.8.5)
  addOrientedBar(parent, topA, topB, 0.0445, 0.0445, railMat, true)

  const dir = wallDirX >= 0 ? 1 : -1
  if (returnStart) {
    const wallPtA = topA.clone().add(new THREE.Vector3(dir * 0.056, 0, 0))
    addOrientedBar(parent, topA, wallPtA, 0.0445, 0.0445, railMat, true)
    const escA = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.008, 14), pool.castBronze)
    escA.rotation.z = Math.PI / 2
    escA.position.copy(wallPtA)
    parent.add(escA)
  }
  if (returnEnd) {
    const wallPtB = topB.clone().add(new THREE.Vector3(dir * 0.056, 0, 0))
    addOrientedBar(parent, topB, wallPtB, 0.0445, 0.0445, railMat, true)
    const escB = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.008, 14), pool.castBronze)
    escB.rotation.z = Math.PI / 2
    escB.position.copy(wallPtB)
    parent.add(escB)
  }

  const bracketCount = Math.max(2, Math.ceil(horizLen / 1.15) + 1)
  for (let i = 0; i < bracketCount; i++) {
    const t = bracketCount === 1 ? 0.5 : 0.08 + (0.84 * i) / (bracketCount - 1)
    const brk = buildWallBracketUnit(dir, pool)
    brk.position.set(
      topA.x + (topB.x - topA.x) * t,
      topA.y + (topB.y - topA.y) * t,
      topA.z + (topB.z - topA.z) * t,
    )
    parent.add(brk)
  }
}

function addCutawayAwareRail(
  segGroup: THREE.Group,
  segBaseLocalY: number,
  splitLocalY: number,
  xOff: number,
  y0: number,
  z0: number,
  y1: number,
  z1: number,
  railH: number,
  isOpenGuard: boolean,
  guardStyle: StairGuardStyle,
  wallDirX: number,
  treadMat: THREE.Material,
  pool: StairsMaterialPool,
  overrideRailMat: THREE.Material | undefined,
  upperRailGroups: THREE.Group[],
): void {
  const absTopStart = segBaseLocalY + y0 + railH
  const absTopEnd = segBaseLocalY + y1 + railH

  const emitSpan = (
    target: THREE.Group,
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    isStartTrueEnd: boolean,
    isEndTrueEnd: boolean,
  ) => {
    if (isOpenGuard) {
      addStyledGuardSpan(
        target,
        p0,
        p1,
        railH,
        guardStyle,
        treadMat,
        pool,
        overrideRailMat,
        isStartTrueEnd,
        isEndTrueEnd,
      )
    } else {
      addWallHandrailSpan(
        target,
        p0,
        p1,
        railH,
        wallDirX,
        treadMat,
        pool,
        isStartTrueEnd,
        isEndTrueEnd,
        overrideRailMat,
      )
    }
  }

  if (absTopEnd <= splitLocalY + 0.05) {
    emitSpan(segGroup, new THREE.Vector3(xOff, y0, z0), new THREE.Vector3(xOff, y1, z1), true, true)
    return
  }

  if (absTopStart >= splitLocalY - 0.05) {
    const upGrp = new THREE.Group()
    upGrp.userData = { isUpperStairRail: true }
    emitSpan(upGrp, new THREE.Vector3(xOff, y0, z0), new THREE.Vector3(xOff, y1, z1), true, true)
    segGroup.add(upGrp)
    upperRailGroups.push(upGrp)
    return
  }

  const dy = y1 - y0
  const tSplit = Math.max(0.15, Math.min(0.85, (splitLocalY - railH - segBaseLocalY - y0) / (dy || 1)))
  const midY = y0 + dy * tSplit
  const midZ = z0 + (z1 - z0) * tSplit

  emitSpan(
    segGroup,
    new THREE.Vector3(xOff, y0, z0),
    new THREE.Vector3(xOff, midY, midZ),
    true,
    false,
  )

  const upGrp = new THREE.Group()
  upGrp.userData = { isUpperStairRail: true }
  emitSpan(
    upGrp,
    new THREE.Vector3(xOff, midY, midZ),
    new THREE.Vector3(xOff, y1, z1),
    false,
    true,
  )
  segGroup.add(upGrp)
  upperRailGroups.push(upGrp)
}

function findMatchingAssemblyNode(
  stairId: string | undefined,
  allNodes: Readonly<Record<string, Record<string, unknown>>>,
): Record<string, unknown> | undefined {
  if (!stairId) return undefined
  const keys = Object.keys(allNodes)
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]
    if (!k) continue
    const node = allNodes[k]
    if (
      node &&
      node.type === 'stairs:assembly' &&
      node.visible !== false &&
      (node.targetStairId === stairId || node.stairId === stairId)
    ) {
      return node
    }
  }
  return undefined
}

function buildWinderSegment3D(
  segGrp: THREE.Group,
  w: number,
  h: number,
  steps: number,
  turnDir: 'left' | 'right',
  treadMat: THREE.Material,
  riserMat: THREE.Material,
  stringerMat: THREE.Material,
  soffitMat: THREE.Material,
  includeSoffit: boolean,
): void {
  const stepRise = h / steps
  const treadThick = 0.042
  const sign = turnDir === 'left' ? 1 : -1
  const pivotX = sign * (w / 2)
  const pivotZ = 0

  // Clip ray from corner pivot `(pivotX, pivotZ)` at angle `theta` (`0..pi/2`) to square `[-w/2, w/2] x [0, w]`
  const raySquareBoundary = (theta: number): Vec2 => {
    const sinT = Math.sin(theta)
    const cosT = Math.cos(theta)
    const rMaxZ = cosT > 1e-4 ? w / cosT : 1e6
    const rMaxX = sinT > 1e-4 ? w / sinT : 1e6
    const r = Math.min(rMaxZ, rMaxX)
    return [pivotX - sign * r * sinT, pivotZ + r * cosT]
  }

  // Minimum 6" (0.1524m) inner narrow edge chord per IRC R311.7.5.2.1
  const minRadiusFor6InChord =
    (6.0 * INCH_M) / (2 * Math.sin(Math.PI / (4 * Math.max(1, steps))))
  const innerRadius = Math.min(w * 0.45, Math.max(6.25 * INCH_M, minRadiusFor6InChord))

  for (let k = 0; k < steps; k++) {
    const a0 = (k / steps) * (Math.PI / 2)
    const a1 = ((k + 1) / steps) * (Math.PI / 2)
    const aMid = (a0 + a1) * 0.5

    const pInner0: Vec2 = [pivotX - sign * innerRadius * Math.sin(a0), pivotZ + innerRadius * Math.cos(a0)]
    const pInner1: Vec2 = [pivotX - sign * innerRadius * Math.sin(a1), pivotZ + innerRadius * Math.cos(a1)]
    const pOuter0 = raySquareBoundary(a0)
    const pOuterMid = raySquareBoundary(aMid)
    const pOuter1 = raySquareBoundary(a1)

    const pts: Vec2[] = [pInner0, pOuter0]
    if (Math.hypot(pOuterMid[0] - pOuter0[0], pOuterMid[1] - pOuter0[1]) > 0.03 &&
        Math.hypot(pOuter1[0] - pOuterMid[0], pOuter1[1] - pOuterMid[1]) > 0.03) {
      pts.push(pOuterMid)
    }
    pts.push(pOuter1, pInner1)

    const shape = new THREE.Shape()
    const first = pts[0]
    if (!first) continue
    shape.moveTo(first[0], -first[1])
    for (let p = 1; p < pts.length; p++) {
      const pt = pts[p]
      if (!pt) continue
      shape.lineTo(pt[0], -pt[1])
    }
    shape.closePath()

    const geo = new THREE.ExtrudeGeometry(shape, { depth: treadThick, bevelEnabled: false })
    geo.rotateX(-Math.PI / 2)
    geo.computeVertexNormals()
    const tread = new THREE.Mesh(geo, treadMat)
    tread.position.y = (k + 1) * stepRise - treadThick
    tread.castShadow = true
    tread.receiveShadow = true
    segGrp.add(tread)

    // Radiating riser at leading face a0
    const riserLen = Math.hypot(pOuter0[0] - pInner0[0], pOuter0[1] - pInner0[1])
    if (riserLen > 0.05) {
      const riserH = Math.max(0.03, stepRise - treadThick)
      const riser = new THREE.Mesh(new THREE.BoxGeometry(riserLen, riserH, 0.02), riserMat)
      riser.position.set(
        (pInner0[0] + pOuter0[0]) * 0.5,
        k * stepRise + riserH * 0.5,
        (pInner0[1] + pOuter0[1]) * 0.5,
      )
      riser.rotation.y = -Math.atan2(pOuter0[1] - pInner0[1], pOuter0[0] - pInner0[0])
      segGrp.add(riser)
    }
  }

  // Outer perimeter winder box stringers
  const wallH = h + 0.16
  const backSkirt = new THREE.Mesh(new THREE.BoxGeometry(w, wallH, 0.042), stringerMat)
  backSkirt.position.set(0, wallH * 0.5 - 0.08, w - 0.021)
  backSkirt.castShadow = true
  segGrp.add(backSkirt)

  const outerSideX = -sign * (w / 2 - 0.021)
  const sideSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.042, wallH, w), stringerMat)
  sideSkirt.position.set(outerSideX, wallH * 0.5 - 0.08, w * 0.5)
  sideSkirt.castShadow = true
  segGrp.add(sideSkirt)

  const cornerNewel = new THREE.Mesh(new THREE.BoxGeometry(0.11, h + 0.35, 0.11), stringerMat)
  cornerNewel.position.set(pivotX - sign * 0.055, (h + 0.35) * 0.5, 0.055)
  cornerNewel.castShadow = true
  segGrp.add(cornerNewel)

  if (includeSoffit) {
    const soffit = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, 0.025, w - 0.04), soffitMat)
    soffit.position.set(0, Math.max(0.02, h * 0.25 - 0.08), w * 0.5)
    segGrp.add(soffit)
  }
}

export function buildArchitecturalStair3D(
  stair: Record<string, unknown>,
  allNodes: Readonly<Record<string, Record<string, unknown>>> = {},
  opts: BuildArchitecturalStairOptions = {},
): BuiltArchitecturalStair3D {
  const pool = createStairsMaterialPool()
  const stairId = typeof stair.id === 'string' ? stair.id : undefined
  const asm = findMatchingAssemblyNode(stairId, allNodes)

  const levelY = finiteOr(opts.levelY, 0)
  const style: StairConstructionStyle =
    opts.constructionStyle ??
    opts.style ??
    ((asm?.constructionStyle as StairConstructionStyle | undefined) ?? 'oak-stringer')

  const guardStyle: StairGuardStyle =
    opts.guardStyle ?? ((asm?.guardStyle as StairGuardStyle | undefined) ?? 'square-picket')

  const defaultSpecies: StairTreadSpecies =
    style === 'poured-concrete'
      ? 'concrete'
      : style === 'pt-exterior-deck'
        ? 'douglas-fir'
        : 'white-oak'

  const treadSpecies: StairTreadSpecies =
    opts.treadSpecies ?? ((asm?.treadSpecies as StairTreadSpecies | undefined) ?? defaultSpecies)

  const defaultSoffit: UnderStairSoffitKind =
    style === 'mono-steel' || style === 'floating-cantilever' || style === 'pt-exterior-deck'
      ? 'none'
      : 'half-inch-gypsum'

  const underStairSoffit: UnderStairSoffitKind =
    opts.underStairSoffit ??
    ((asm?.underStairSoffit as UnderStairSoffitKind | undefined) ?? defaultSoffit)

  const rawPos = Array.isArray(stair.position) ? stair.position : [0, 0, 0]
  const px = finiteOr(rawPos[0], 0)
  const py = finiteOr(rawPos[1], 0)
  const pz = finiteOr(rawPos[2], 0)
  const rot = finiteOr(stair.rotation, 0)

  const root = new THREE.Group()
  root.name = stairId ? `stair-${stairId}` : 'architectural-stair'
  root.position.set(px, levelY + py, pz)
  root.rotation.y = rot

  const rawSegs = collectOrderedStairSegments(stair, allNodes)
  const segList: StairSegmentLike[] =
    rawSegs.length > 0
      ? rawSegs
      : [
          {
            id: `${stairId ?? 'stair'}_seg0`,
            segmentType: 'stair',
            attachmentSide: 'front',
            width: Math.max(0.25, finiteOr(stair.width, 1.0668)),
            length: Math.max(0.25, finiteOr(stair.length, 3.35)),
            height: Math.max(0.2, finiteOr(stair.totalRise, 3.0)),
            stepCount: Math.max(1, Math.round(finiteOr(stair.stepCount, 16))),
          },
        ]

  const transforms = computeSegmentTransforms(segList)

  const treadMat = opts.treadMaterial ?? getTreadMaterialForSpecies(treadSpecies)
  const riserMat =
    opts.riserMaterial ??
    (style === 'poured-concrete'
      ? pool.treads.concrete
      : style === 'housed-box-oak'
        ? treadMat
        : pool.paintedRiser)

  const stringerMat =
    opts.stringerMaterial ??
    (style === 'mono-steel' || style === 'floating-cantilever'
      ? pool.powderCoatedSteel
      : style === 'pt-exterior-deck'
        ? pool.treads['douglas-fir']
        : treadMat)

  const soffitMat =
    opts.soffitMaterial ??
    (style === 'poured-concrete'
      ? pool.treads.concrete
      : underStairSoffit === 'type-x-gypsum'
        ? pool.gypsumTypeXSoffit
        : underStairSoffit === 'exposed-finished'
          ? stringerMat
          : pool.gypsumSoffit)

  const totalRiseM = segList.reduce(
    (acc, s) => acc + (s.segmentType === 'landing' ? 0 : s.height),
    0,
  )
  const totalSteps = segList.reduce(
    (acc, s) => acc + (s.segmentType === 'landing' ? 0 : s.stepCount),
    0,
  )

  const splitLocalY = finiteOr(
    opts.cutawayRailSplitY ?? asm?.cutawayRailSplitY,
    Math.max(2.65, totalRiseM - 0.35),
  )
  const guardH = finiteOr(
    opts.guardHeightM ?? opts.guardrailHeightM ?? asm?.guardHeightM,
    1.0668,
  )
  const handH = finiteOr(opts.handrailHeightM ?? asm?.handrailHeightM, 0.9144)

  const openSide: RailSideMode =
    opts.openGuardSide ??
    ((asm?.openGuardSide as RailSideMode | undefined) ??
      (style === 'poured-concrete' ? 'none' : 'right'))

  const defaultWallSide: RailSideMode =
    openSide === 'both' ? 'none' : openSide === 'left' ? 'right' : 'left'
  const wallSide: RailSideMode =
    opts.wallHandrailSide ??
    ((asm?.wallHandrailSide as RailSideMode | undefined) ?? defaultWallSide)

  const detailedMillwork = opts.renderDetailedMillwork ?? (asm?.renderDetailedMillwork !== false)

  const upperRailGroups: THREE.Group[] = []
  let sampleRiseM = totalRiseM / Math.max(1, totalSteps)
  let sampleRunM = 0.2667

  for (let idx = 0; idx < segList.length; idx++) {
    const seg = segList[idx]
    if (!seg) continue
    const tf = transforms[idx] ?? { position: [0, 0, 0], rotation: 0 }

    const segGrp = new THREE.Group()
    segGrp.name = seg.id
    segGrp.position.set(tf.position[0], tf.position[1], tf.position[2])
    segGrp.rotation.y = tf.rotation

    const w = Math.max(0.25, seg.width)
    const len = Math.max(0.08, seg.length)
    const h = seg.height

    if (seg.segmentType === 'landing' || h < 0.02) {
      const apronDepth = style === 'floating-cantilever' ? 0.12 : 0.22
      const deckThick = 0.044
      if (underStairSoffit !== 'none' || style !== 'floating-cantilever') {
        const apron = new THREE.Mesh(
          new THREE.BoxGeometry(w, apronDepth, len),
          style === 'mono-steel' ? pool.powderCoatedSteel : soffitMat,
        )
        apron.position.set(0, -apronDepth / 2 - deckThick / 2, len / 2)
        apron.castShadow = true
        apron.receiveShadow = true
        segGrp.add(apron)
      }

      const topDeck = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.014, deckThick, len + 0.014),
        treadMat,
      )
      topDeck.position.set(0, -deckThick / 2, len / 2)
      topDeck.castShadow = true
      topDeck.receiveShadow = true
      segGrp.add(topDeck)

      // Landing edge guardrails on open sides
      if (openSide === 'left' || openSide === 'both') {
        addCutawayAwareRail(
          segGrp,
          tf.position[1],
          splitLocalY,
          w / 2 - 0.03,
          0,
          0.02,
          0,
          len - 0.02,
          guardH,
          true,
          guardStyle,
          1,
          treadMat,
          pool,
          opts.railingMaterial,
          upperRailGroups,
        )
      }
      if (openSide === 'right' || openSide === 'both') {
        addCutawayAwareRail(
          segGrp,
          tf.position[1],
          splitLocalY,
          -(w / 2 - 0.03),
          0,
          0.02,
          0,
          len - 0.02,
          guardH,
          true,
          guardStyle,
          -1,
          treadMat,
          pool,
          opts.railingMaterial,
          upperRailGroups,
        )
      }

      root.add(segGrp)
      continue
    }

    if (seg.segmentType === 'winder') {
      const nextSeg = segList[idx + 1]
      const turnDir: 'left' | 'right' =
        seg.turnDirection ??
        (nextSeg?.attachmentSide === 'left' ? 'left' : 'right')
      buildWinderSegment3D(
        segGrp,
        w,
        h,
        seg.stepCount,
        turnDir,
        treadMat,
        riserMat,
        stringerMat,
        soffitMat,
        underStairSoffit !== 'none',
      )
      root.add(segGrp)
      continue
    }

    // Flight (`segmentType === 'stair'`)
    const steps = Math.max(1, seg.stepCount)
    const stepRise = h / steps
    const stepRun = len / steps
    sampleRiseM = stepRise
    sampleRunM = stepRun

    if (style === 'poured-concrete') {
      const profile = new THREE.Shape()
      profile.moveTo(0, 0)
      for (let i = 0; i < steps; i++) {
        profile.lineTo(i * stepRun, (i + 1) * stepRise)
        profile.lineTo((i + 1) * stepRun, (i + 1) * stepRise)
      }
      profile.lineTo(len, Math.max(0, h - 0.2))
      profile.lineTo(Math.min(len * 0.25, stepRun * 1.2), 0)
      profile.closePath()

      const bodyGeo = new THREE.ExtrudeGeometry(profile, { depth: w, bevelEnabled: false })
      bodyGeo.translate(0, 0, -w / 2)
      bodyGeo.rotateY(-Math.PI / 2)
      bodyGeo.computeVertexNormals()
      const bodyMesh = new THREE.Mesh(bodyGeo, soffitMat)
      bodyMesh.castShadow = true
      bodyMesh.receiveShadow = true
      segGrp.add(bodyMesh)

      for (let i = 0; i < steps; i++) {
        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(w + 0.008, 0.024, stepRun + 0.016),
          treadMat,
        )
        cap.position.set(0, (i + 1) * stepRise - 0.01, (i + 0.5) * stepRun - 0.006)
        cap.receiveShadow = true
        segGrp.add(cap)
      }
    } else if (style === 'mono-steel') {
      // Central HSS 6x4x1/4 powder-coated steel spine + welded tread saddles + thick open treads
      const pSpine0 = new THREE.Vector3(0, Math.max(0.06, stepRise * 0.45), stepRun * 0.35)
      const pSpine1 = new THREE.Vector3(0, Math.max(0.12, h - 0.14), len - stepRun * 0.2)
      addOrientedBar(segGrp, pSpine0, pSpine1, 0.102, 0.152, stringerMat)

      const basePlate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.016, 0.24), stringerMat)
      basePlate.position.set(0, 0.008, stepRun * 0.35)
      segGrp.add(basePlate)

      const treadThick = 0.048 // 1-7/8" butcher-block open tread
      const nosing = 0.022
      for (let i = 0; i < steps; i++) {
        const yTop = (i + 1) * stepRise
        const zMid = (i + 0.5) * stepRun - nosing * 0.5

        const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.012, stepRun * 0.62), stringerMat)
        saddle.position.set(0, yTop - treadThick - 0.006, zMid)
        segGrp.add(saddle)

        const stem = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.09), stringerMat)
        stem.position.set(0, yTop - treadThick - 0.05, zMid)
        segGrp.add(stem)

        const tread = new THREE.Mesh(
          new THREE.BoxGeometry(w, treadThick, stepRun + nosing),
          treadMat,
        )
        tread.position.set(0, yTop - treadThick * 0.5, zMid)
        tread.castShadow = true
        tread.receiveShadow = true
        segGrp.add(tread)
      }
    } else if (style === 'floating-cantilever') {
      // Concealed heavy steel ledger on wall side + cantilevered 2-1/2" thick hardwood box treads
      const ledgerSideSign = wallSide === 'right' ? -1 : 1
      const ledgerX = ledgerSideSign * (w / 2 - 0.018)

      const pLed0 = new THREE.Vector3(ledgerX, stepRise * 0.5, 0.04)
      const pLed1 = new THREE.Vector3(ledgerX, h - stepRise * 0.3, len - 0.04)
      addOrientedBar(segGrp, pLed0, pLed1, 0.036, 0.24, pool.powderCoatedSteel)

      const treadThick = 0.064 // 2-1/2" floating cantilevered box tread
      for (let i = 0; i < steps; i++) {
        const yTop = (i + 1) * stepRise
        const zMid = (i + 0.5) * stepRun
        const tread = new THREE.Mesh(
          new THREE.BoxGeometry(w - 0.024, treadThick, stepRun + 0.018),
          treadMat,
        )
        tread.position.set(-ledgerSideSign * 0.012, yTop - treadThick * 0.5, zMid)
        tread.castShadow = true
        tread.receiveShadow = true
        segGrp.add(tread)
      }
    } else if (style === 'pt-exterior-deck') {
      // 3x notched 2x12 PT DF-L open-riser exterior carriages @ <= 16" OC + dual 2x6 gap-drained treads
      const notchedShape = new THREE.Shape()
      notchedShape.moveTo(0, 0)
      for (let i = 0; i < steps; i++) {
        notchedShape.lineTo(i * stepRun, (i + 1) * stepRise - 0.038)
        notchedShape.lineTo((i + 1) * stepRun, (i + 1) * stepRise - 0.038)
      }
      notchedShape.lineTo(len, Math.max(0.03, h - 0.19))
      notchedShape.lineTo(Math.min(len * 0.18, stepRun * 0.95), 0)
      notchedShape.closePath()

      const carrGeo = new THREE.ExtrudeGeometry(notchedShape, { depth: 0.038, bevelEnabled: false })
      carrGeo.translate(0, 0, -0.019)
      carrGeo.rotateY(-Math.PI / 2)
      carrGeo.computeVertexNormals()

      const stringerCount = Math.max(3, Math.ceil(w / 0.4064) + 1)
      for (let s = 0; s < stringerCount; s++) {
        const sx = -w / 2 + 0.035 + ((w - 0.07) * s) / Math.max(1, stringerCount - 1)
        const cMesh = new THREE.Mesh(carrGeo, stringerMat)
        cMesh.position.x = sx
        cMesh.castShadow = true
        cMesh.receiveShadow = true
        segGrp.add(cMesh)

        if (detailedMillwork) {
          const clipTop = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.11, 0.045), pool.galvanizedZmax)
          clipTop.position.set(sx, Math.max(0.06, h - 0.12), len - 0.024)
          segGrp.add(clipTop)
        }
      }

      const plankThick = 0.038
      const plankDepth = (stepRun + 0.02) * 0.48
      for (let i = 0; i < steps; i++) {
        const yTop = (i + 1) * stepRise
        const zFront = i * stepRun - 0.018 + plankDepth * 0.5
        const zRear = zFront + plankDepth + 0.008 // 5/16" drainage gap
        for (const zPlank of [zFront, zRear]) {
          const plank = new THREE.Mesh(new THREE.BoxGeometry(w, plankThick, plankDepth), treadMat)
          plank.position.set(0, yTop - plankThick * 0.5, zPlank)
          plank.castShadow = true
          plank.receiveShadow = true
          segGrp.add(plank)
        }
      }
    } else {
      // `'oak-stringer'` or `'housed-box-oak'`
      const isHoused = style === 'housed-box-oak'
      const waistM = 0.22

      if (underStairSoffit !== 'none') {
        const carriage = new THREE.Shape()
        carriage.moveTo(0, 0)
        for (let i = 0; i < steps; i++) {
          carriage.lineTo(i * stepRun, (i + 1) * stepRise - 0.04)
          carriage.lineTo((i + 1) * stepRun, (i + 1) * stepRise - 0.04)
        }
        carriage.lineTo(len, Math.max(0.04, h - waistM - 0.04))
        carriage.lineTo(Math.min(len * 0.16, stepRun * 1.1), 0)
        carriage.closePath()

        const carriageWidth = Math.max(0.18, w - (isHoused ? 0.1 : 0.084))
        const carriageGeo = new THREE.ExtrudeGeometry(carriage, {
          depth: carriageWidth,
          bevelEnabled: false,
        })
        carriageGeo.translate(0, 0, -carriageWidth / 2)
        carriageGeo.rotateY(-Math.PI / 2)
        carriageGeo.computeVertexNormals()
        const carriageMesh = new THREE.Mesh(carriageGeo, soffitMat)
        carriageMesh.castShadow = true
        carriageMesh.receiveShadow = true
        segGrp.add(carriageMesh)
      }

      const strThick = isHoused ? 0.052 : 0.042
      const strTopExtra = isHoused ? 0.155 : 0.125
      const stringerShape = new THREE.Shape()
      stringerShape.moveTo(0, 0)
      stringerShape.lineTo(0, stepRise + strTopExtra)
      stringerShape.lineTo(len, h + strTopExtra - 0.015)
      stringerShape.lineTo(len, Math.max(0.04, h - waistM - 0.05))
      stringerShape.lineTo(Math.min(len * 0.16, stepRun * 1.15), 0)
      stringerShape.closePath()

      const stringerGeo = new THREE.ExtrudeGeometry(stringerShape, {
        depth: strThick,
        bevelEnabled: false,
      })
      stringerGeo.translate(0, 0, -strThick / 2)
      stringerGeo.rotateY(-Math.PI / 2)
      stringerGeo.computeVertexNormals()

      for (const sx of [-(w / 2 - strThick / 2), w / 2 - strThick / 2]) {
        const sMesh = new THREE.Mesh(stringerGeo, stringerMat)
        sMesh.position.x = sx
        sMesh.castShadow = true
        sMesh.receiveShadow = true
        segGrp.add(sMesh)

        if (isHoused && detailedMillwork) {
          // Molded cap bead along top edge of housed stringer
          addOrientedBar(
            segGrp,
            new THREE.Vector3(sx, stepRise + strTopExtra + 0.008, 0),
            new THREE.Vector3(sx, h + strTopExtra - 0.007, len),
            strThick + 0.014,
            0.018,
            stringerMat,
          )
        }
      }

      const treadThick = isHoused ? 0.046 : 0.042
      const nosing = 0.0254 // 1" bullnose overhang (IRC R311.7.5.3)
      const treadW = Math.max(0.16, w - strThick * 2)

      for (let i = 0; i < steps; i++) {
        const tread = new THREE.Mesh(
          new THREE.BoxGeometry(treadW, treadThick, stepRun + nosing),
          treadMat,
        )
        tread.position.set(0, (i + 1) * stepRise - treadThick / 2, (i + 0.5) * stepRun - nosing / 2)
        tread.castShadow = true
        tread.receiveShadow = true
        segGrp.add(tread)

        const riserH = Math.max(0.02, stepRise - treadThick)
        const riser = new THREE.Mesh(new THREE.BoxGeometry(treadW - 0.003, riserH, 0.022), riserMat)
        riser.position.set(0, i * stepRise + riserH / 2, i * stepRun + 0.011)
        riser.receiveShadow = true
        segGrp.add(riser)
      }
    }

    // Flight open guardrails & graspable wall handrails (split at `splitLocalY`)
    if (openSide === 'left' || openSide === 'both') {
      addCutawayAwareRail(
        segGrp,
        tf.position[1],
        splitLocalY,
        w / 2 - 0.025,
        0,
        0.04,
        h,
        len,
        guardH,
        true,
        guardStyle,
        1,
        treadMat,
        pool,
        opts.railingMaterial,
        upperRailGroups,
      )
    }
    if (openSide === 'right' || openSide === 'both') {
      addCutawayAwareRail(
        segGrp,
        tf.position[1],
        splitLocalY,
        -(w / 2 - 0.025),
        0,
        0.04,
        h,
        len,
        guardH,
        true,
        guardStyle,
        -1,
        treadMat,
        pool,
        opts.railingMaterial,
        upperRailGroups,
      )
    }
    if (wallSide === 'left' || wallSide === 'both') {
      addCutawayAwareRail(
        segGrp,
        tf.position[1],
        splitLocalY,
        w / 2 - 0.062,
        0,
        0.06,
        h,
        Math.max(0.14, len - 0.04),
        handH,
        false,
        guardStyle,
        1,
        treadMat,
        pool,
        opts.railingMaterial,
        upperRailGroups,
      )
    }
    if (wallSide === 'right' || wallSide === 'both') {
      addCutawayAwareRail(
        segGrp,
        tf.position[1],
        splitLocalY,
        -(w / 2 - 0.062),
        0,
        0.06,
        h,
        Math.max(0.14, len - 0.04),
        handH,
        false,
        guardStyle,
        -1,
        treadMat,
        pool,
        opts.railingMaterial,
        upperRailGroups,
      )
    }

    root.add(segGrp)
  }

  return {
    root,
    upperRailGroups,
    totalSteps,
    totalRiseM,
    stepRiseIn: Number((sampleRiseM / INCH_M).toFixed(2)),
    stepRunIn: Number((sampleRunM / INCH_M).toFixed(2)),
  }
}

export interface BuildBalustradeRunOptions {
  points: ReadonlyArray<Vec2>
  elevationY?: number
  heightM?: number
  guardStyle?: StairGuardStyle
  treadSpecies?: StairTreadSpecies
  postSpacingM?: number
  hasToeKick?: boolean
}

export function buildBalustradeRun3D(opts: BuildBalustradeRunOptions): THREE.Group {
  const root = new THREE.Group()
  root.name = 'stairs-balustrade-run'

  const pool = createStairsMaterialPool()
  const elevationY = finiteOr(opts.elevationY, 0)
  const heightM = Math.max(0.4, finiteOr(opts.heightM, 0.9144))
  const guardStyle: StairGuardStyle = opts.guardStyle ?? 'square-picket'
  const treadMat = getTreadMaterialForSpecies(opts.treadSpecies ?? 'white-oak')
  const postSpacingM = Math.max(0.5, finiteOr(opts.postSpacingM, 1.22))
  const hasToeKick = Boolean(opts.hasToeKick)

  const pts = opts.points.length >= 2 ? opts.points : ([[-1.2, 0], [1.2, 0]] as const)

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    if (!a || !b) continue

    const ax = finiteOr(a[0], 0)
    const az = finiteOr(a[1], 0)
    const bx = finiteOr(b[0], 0)
    const bz = finiteOr(b[1], 0)
    const spanLen = Math.hypot(bx - ax, bz - az)
    if (spanLen < 0.05) continue

    const subCount = Math.max(1, Math.ceil(spanLen / postSpacingM))
    for (let s = 0; s < subCount; s++) {
      const t0 = s / subCount
      const t1 = (s + 1) / subCount
      const p0 = new THREE.Vector3(ax + (bx - ax) * t0, elevationY, az + (bz - az) * t0)
      const p1 = new THREE.Vector3(ax + (bx - ax) * t1, elevationY, az + (bz - az) * t1)
      addStyledGuardSpan(
        root,
        p0,
        p1,
        heightM,
        guardStyle,
        treadMat,
        pool,
        undefined,
        i === 0 && s === 0,
        true,
      )
      if (hasToeKick) {
        addOrientedBar(
          root,
          p0.clone().add(new THREE.Vector3(0, 0.045, 0)),
          p1.clone().add(new THREE.Vector3(0, 0.045, 0)),
          0.022,
          0.088,
          treadMat,
        )
      }
    }
  }

  return root
}

export interface BuildTrimmerHeaderOptions {
  openingPolygon: ReadonlyArray<Vec2>
  elevationY?: number
  slabThicknessM?: number
  trimmerDesignation?: string
  headerDesignation?: string
  stringerCount?: number
  stringerConnectorSku?: string
  headerHangerSku?: string
  firestopTopBottom?: boolean
}

export function buildTrimmerHeader3D(opts: BuildTrimmerHeaderOptions): THREE.Group {
  const root = new THREE.Group()
  root.name = 'stairs-trimmer-header'

  const pool = createStairsMaterialPool()
  const elevY = finiteOr(opts.elevationY, 0)
  const depthM = Math.max(0.18, finiteOr(opts.slabThicknessM, 0.3016))
  const isSteel = /W\d+|steel/i.test(String(opts.trimmerDesignation ?? ''))
  const beamMat = isSteel ? pool.powderCoatedSteel : pool.lvlLumber
  const widthM = 0.0889 // Doubled 1-3/4" LVL (3.5" total)

  const poly =
    opts.openingPolygon.length >= 3
      ? opts.openingPolygon
      : ([
          [-0.55, 0],
          [0.55, 0],
          [0.55, 3.0],
          [-0.55, 3.0],
        ] as const)

  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY
  for (const pt of poly) {
    const px = finiteOr(pt[0], 0)
    const pz = finiteOr(pt[1], 0)
    if (px < minX) minX = px
    if (px > maxX) maxX = px
    if (pz < minZ) minZ = pz
    if (pz > maxZ) maxZ = pz
  }

  const centerY = elevY - depthM * 0.5
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    if (!a || !b) continue
    const p0 = new THREE.Vector3(finiteOr(a[0], 0), centerY, finiteOr(a[1], 0))
    const p1 = new THREE.Vector3(finiteOr(b[0], 0), centerY, finiteOr(b[1], 0))
    addOrientedBar(root, p0, p1, widthM, depthM, beamMat)

    // HUS210-2 double-shear galvanized corner hanger
    const hanger = new THREE.Mesh(
      new THREE.BoxGeometry(0.115, depthM * 0.86, 0.115),
      pool.galvanizedZmax,
    )
    hanger.position.copy(p0)
    hanger.castShadow = true
    root.add(hanger)
  }

  // LSCZ adjustable stringer connectors & R302.11(3) firestop blocking along arrival header edge
  const count = Math.max(1, Math.min(8, Math.round(finiteOr(opts.stringerCount, 3))))
  const spanX = Math.max(0.4, maxX - minX)
  for (let c = 0; c < count; c++) {
    const frac = count === 1 ? 0.5 : c / (count - 1)
    const sx = minX + 0.04 + (spanX - 0.08) * frac
    const lscz = new THREE.Mesh(
      new THREE.BoxGeometry(0.048, depthM * 0.72, 0.095),
      pool.galvanizedZmax,
    )
    lscz.position.set(sx, elevY - depthM * 0.62, maxZ - 0.03)
    lscz.castShadow = true
    root.add(lscz)
  }

  if (opts.firestopTopBottom !== false && spanX > 0.2) {
    const fs = new THREE.Mesh(
      new THREE.BoxGeometry(spanX - 0.06, 0.0381, 0.24),
      pool.firestopLumber,
    )
    fs.position.set((minX + maxX) * 0.5, elevY - depthM + 0.025, maxZ - 0.12)
    root.add(fs)
  }

  return root
}

export function buildConnectorHardwareCad(
  kind: 'lscz' | 'hus210-2' | 'wall-bracket' | 'notched-carriage' | 'lvl-stringer' | 'mc12-channel',
): THREE.Group {
  const root = new THREE.Group()
  const pool = createStairsMaterialPool()
  const oak = getTreadMaterialForSpecies('white-oak')

  if (kind === 'lscz') {
    const plateA = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.21, 0.085), pool.galvanizedZmax)
    plateA.position.set(0, 0.105, 0)
    const plateB = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.16, 0.003), pool.galvanizedZmax)
    plateB.position.set(0.022, 0.09, -0.042)
    const tab = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.003, 0.085), pool.galvanizedZmax)
    tab.position.set(0.022, 0.012, 0)
    root.add(plateA, plateB, tab)
    return root
  }

  if (kind === 'hus210-2') {
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.235, 0.004), pool.galvanizedZmax)
    back.position.set(0, 0.12, -0.045)
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.004, 0.09), pool.galvanizedZmax)
    seat.position.set(0, 0.002, 0)
    const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.22, 0.09), pool.galvanizedZmax)
    sideL.position.set(-0.046, 0.11, 0)
    const sideR = sideL.clone()
    sideR.position.x = 0.046
    root.add(back, seat, sideL, sideR)
    return root
  }

  if (kind === 'wall-bracket') {
    const rosette = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.01, 20), pool.castBronze)
    rosette.rotation.x = Math.PI / 2
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.009, 0.068, 14), pool.castBronze)
    arm.rotation.x = Math.PI / 2
    arm.position.set(0, 0, 0.034)
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.048, 14), pool.castBronze)
    stem.position.set(0, 0.024, 0.065)
    const railSample = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.55, 18), oak)
    railSample.rotation.z = Math.PI / 2
    railSample.position.set(0, 0.062, 0.065)
    root.add(rosette, arm, stem, railSample)
    return root
  }

  if (kind === 'notched-carriage') {
    const shape = new THREE.Shape()
    const steps = 6
    const rise = 0.185
    const run = 0.267
    const throat = 0.14
    shape.moveTo(0, 0)
    for (let i = 0; i < steps; i++) {
      shape.lineTo(i * run, (i + 1) * rise)
      shape.lineTo((i + 1) * run, (i + 1) * rise)
    }
    shape.lineTo(steps * run, steps * rise - throat)
    shape.lineTo(run * 0.85, 0)
    shape.closePath()
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.0381, bevelEnabled: false })
    geo.translate(0, 0, -0.019)
    geo.rotateY(-Math.PI / 2)
    geo.computeVertexNormals()
    root.add(new THREE.Mesh(geo, pool.firestopLumber))
    return root
  }

  if (kind === 'lvl-stringer') {
    const p0 = new THREE.Vector3(0, 0.14, 0)
    const p1 = new THREE.Vector3(0, 1.45, 2.1)
    addOrientedBar(root, p0, p1, 0.0445, 0.3016, pool.lvlLumber)
    return root
  }

  // `'mc12-channel'`
  const p0 = new THREE.Vector3(0, 0.15, 0)
  const p1 = new THREE.Vector3(0, 1.5, 2.2)
  addOrientedBar(root, p0, p1, 0.012, 0.3048, pool.powderCoatedSteel)
  addOrientedBar(
    root,
    p0.clone().add(new THREE.Vector3(0.019, 0.146, 0)),
    p1.clone().add(new THREE.Vector3(0.019, 0.146, 0)),
    0.038,
    0.012,
    pool.powderCoatedSteel,
  )
  addOrientedBar(
    root,
    p0.clone().add(new THREE.Vector3(0.019, -0.146, 0)),
    p1.clone().add(new THREE.Vector3(0.019, -0.146, 0)),
    0.038,
    0.012,
    pool.powderCoatedSteel,
  )
  return root
}
