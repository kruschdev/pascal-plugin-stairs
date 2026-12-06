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
import { computeStairWallBackingMap } from '../irc/solver'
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
  /** Auto-detect adjacent `WallNode`s on flights, 90°/180° landings, and winders to mount wall handrails instead of open guards (default `true`) */
  detectSceneWalls?: boolean
  /** Max signed clear gap (m) from stair outer edge to `WallNode` interior face for wall-handrail mounting (default `0.24`) */
  wallDetectionMaxGapM?: number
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

    const flange = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.01, 0.072), pool.powderCoatedSteel)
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
  startPostDropM = 0,
  endPostDropM = 0,
  stepCountHint = 0,
  openTreadGlassMount = false,
  glassStandoffInwardSign = 0,
  hideShoeBar = false,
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
    const spanGrp = new THREE.Group()
    spanGrp.position.copy(pStart)
    spanGrp.rotation.y = Math.atan2(dx, dz)

    const liteCount = Math.max(1, Math.ceil(horizLen / 1.15))
    const gap = 0.012
    const slope = dy / horizLen

    if (openTreadGlassMount) {
      // Side-mounted architectural stainless standoff pins bolted into cantilevered/open tread edges (no floating diagonal floor shoe)
      const panelDropBelowTread = 0.068
      const panelH = Math.max(0.28, h + panelDropBelowTread - 0.014)
      for (let i = 0; i < liteCount; i++) {
        const s0 = (i / liteCount) * horizLen + gap * 0.5
        const s1 = ((i + 1) / liteCount) * horizLen - gap * 0.5
        if (s1 - s0 < 0.05) continue
        const y0Bot = s0 * slope - panelDropBelowTread
        const y1Bot = s1 * slope - panelDropBelowTread
        const glassGeo = buildGlassPanelGeometry(s0, s1, y0Bot, y1Bot, panelH, 0.012)
        const glassMesh = new THREE.Mesh(glassGeo, pool.laminatedGlass)
        spanGrp.add(glassMesh)
      }

      // Brushed 316 stainless standoff pucks anchored at discrete tread centers (never in open riser voids)
      const inwardX = glassStandoffInwardSign !== 0 ? glassStandoffInwardSign : 1
      const pinTs: number[] = []
      if (stepCountHint >= 2) {
        const stride = stepCountHint >= 6 ? 2 : 1
        for (let st = 0; st < stepCountHint; st += stride) {
          pinTs.push(st / Math.max(1, stepCountHint - 1))
        }
        if (pinTs[pinTs.length - 1] !== 1) pinTs.push(1)
      } else {
        const pinCount = horizLen < 0.25 ? 1 : Math.max(2, Math.ceil(horizLen / 0.55) + 1)
        for (let p = 0; p < pinCount; p++) {
          pinTs.push(pinCount === 1 ? 0.5 : 0.12 + (0.76 * p) / (pinCount - 1))
        }
      }
      const capGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.01, 16)
      capGeo.rotateZ(Math.PI / 2)
      const barrelGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.058, 14)
      barrelGeo.rotateZ(Math.PI / 2)
      for (const t of pinTs) {
        const s = t * horizLen
        const yPin = s * slope - 0.032
        const cap = new THREE.Mesh(capGeo, pool.stainless316)
        cap.position.set(-inwardX * 0.011, yPin, s)
        spanGrp.add(cap)
        const barrel = new THREE.Mesh(barrelGeo, pool.stainless316)
        barrel.position.set(inwardX * 0.022, yPin, s)
        spanGrp.add(barrel)
      }

      addOrientedBar(parent, topA, topB, 0.034, 0.028, overrideRailMat ?? pool.stainless316)
      parent.add(spanGrp)
      return
    }

    const shoeA = pStart.clone().add(new THREE.Vector3(0, 0.048, 0))
    const shoeB = pEnd.clone().add(new THREE.Vector3(0, 0.048, 0))
    addOrientedBar(parent, shoeA, shoeB, 0.062, 0.096, overrideRailMat ?? pool.anodizedAluminum)
    if (startPostDropM > 0.01) {
      addOrientedBar(
        parent,
        new THREE.Vector3(pStart.x, pStart.y - startPostDropM, pStart.z),
        shoeA,
        0.062,
        0.062,
        overrideRailMat ?? pool.anodizedAluminum,
      )
    }
    if (endPostDropM > 0.01) {
      addOrientedBar(
        parent,
        new THREE.Vector3(pEnd.x, pEnd.y - endPostDropM, pEnd.z),
        shoeB,
        0.062,
        0.062,
        overrideRailMat ?? pool.anodizedAluminum,
      )
    }
    addOrientedBar(parent, topA, topB, 0.034, 0.028, overrideRailMat ?? pool.stainless316)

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

  // Posts at span ends (extending down by `startPostDropM` / `endPostDropM` to seat flush on floor/landing)
  if (includeStartPost) {
    const dropA = Math.max(0, startPostDropM)
    const postA = buildNewelPostMesh(guardStyle, h + 0.04 + dropA, treadMat, pool)
    postA.position.set(pStart.x, pStart.y - dropA, pStart.z)
    parent.add(postA)
  }
  if (includeEndPost) {
    const dropB = Math.max(0, endPostDropM)
    const postB = buildNewelPostMesh(guardStyle, h + 0.04 + dropB, treadMat, pool)
    postB.position.set(pEnd.x, pEnd.y - dropB, pEnd.z)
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
      const midCount = Math.floor(horizLen / 1.15)
      const rotY = Math.atan2(dx, dz)
      const stanchionMat = overrideRailMat ?? pool.powderCoatedSteel
      const stanchionH = h + 0.02
      const stanchionGeo = new THREE.BoxGeometry(0.026, stanchionH, 0.032)
      const emittedSteps = new Set<number>()
      for (let m = 1; m <= midCount; m++) {
        let t = m / (midCount + 1)
        if (stepCountHint >= 4) {
          const stepIdx = Math.max(
            1,
            Math.min(stepCountHint - 2, Math.round(t * (stepCountHint - 1))),
          )
          if (emittedSteps.has(stepIdx)) continue
          emittedSteps.add(stepIdx)
          t = stepIdx / Math.max(1, stepCountHint - 1)
        }
        const baseX = pStart.x + dx * t
        const baseY = pStart.y + dy * t
        const baseZ = pStart.z + dz * t
        const stanchion = new THREE.Mesh(stanchionGeo, stanchionMat)
        stanchion.position.set(baseX, baseY + stanchionH * 0.5 - 0.01, baseZ)
        stanchion.rotation.y = rotY
        stanchion.castShadow = true
        parent.add(stanchion)

        const stanchionBase = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.008, 0.056), stanchionMat)
        stanchionBase.position.set(baseX, baseY + 0.004, baseZ)
        stanchionBase.rotation.y = rotY
        parent.add(stanchionBase)
      }
    }
    return
  }

  // Bottom shoe rail for vertical-baluster styles (suppressed when buried inside a closed wood stringer to prevent Z-fighting)
  const shoeY = guardStyle === 'craftsman-panel' ? 0.085 : 0.075
  if (!hideShoeBar) {
    const botA = pStart.clone().add(new THREE.Vector3(0, shoeY, 0))
    const botB = pEnd.clone().add(new THREE.Vector3(0, shoeY, 0))
    const shoeMat =
      overrideRailMat ??
      (guardStyle === 'turned-baluster' || guardStyle === 'craftsman-panel'
        ? treadMat
        : pool.powderCoatedSteel)
    addOrientedBar(parent, botA, botB, 0.04, 0.03, shoeMat)
  }

  const picketH = Math.max(0.14, h - shoeY - 0.03)

  if (guardStyle === 'turned-baluster') {
    const count = Math.max(2, Math.floor(horizLen / 0.098))
    const shaftGeo = new THREE.CylinderGeometry(0.016, 0.019, picketH * 0.64, 12)
    const blockGeo = new THREE.BoxGeometry(0.03, picketH * 0.2, 0.03)
    const collarGeo = new THREE.CylinderGeometry(0.023, 0.023, 0.024, 12)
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

function buildWallBracketUnit(standoffM: number, pool: StairsMaterialPool): THREE.Group {
  const g = new THREE.Group()
  const effStandoff = Math.max(0.044, standoffM)

  // Canonical local orientation: `+Z` points outward from handrail centerline into the wall face
  const rosette = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.008, 14),
    pool.castBronze,
  )
  rosette.rotation.x = Math.PI / 2
  rosette.position.set(0, -0.048, effStandoff - 0.004)
  g.add(rosette)

  const armHoriz = new THREE.Mesh(
    new THREE.BoxGeometry(0.014, 0.012, effStandoff),
    pool.castBronze,
  )
  armHoriz.position.set(0, -0.048, effStandoff * 0.5)
  g.add(armHoriz)

  const armStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.007, 0.048, 10),
    pool.castBronze,
  )
  armStem.position.set(0, -0.024, 0)
  g.add(armStem)

  return g
}

function addWallHandrailSpan(
  parent: THREE.Group,
  pStart: THREE.Vector3,
  pEnd: THREE.Vector3,
  handrailHeightM: number,
  wallNx: number,
  wallNz: number,
  standoffM: number,
  treadMat: THREE.Material,
  pool: StairsMaterialPool,
  returnStart: boolean,
  returnEnd: boolean,
  overrideRailMat?: THREE.Material,
): void {
  const spanLen = pStart.distanceTo(pEnd)
  if (!Number.isFinite(spanLen) || spanLen < 0.022) return
  const horizLen = Math.hypot(pEnd.x - pStart.x, pEnd.z - pStart.z)

  const railMat = overrideRailMat ?? treadMat
  const topA = pStart.clone().add(new THREE.Vector3(0, handrailHeightM, 0))
  const topB = pEnd.clone().add(new THREE.Vector3(0, handrailHeightM, 0))

  // Type I 1-3/4" (0.0445m) graspable cylindrical handrail (IRC R311.7.8.5)
  addOrientedBar(parent, topA, topB, 0.0445, 0.0445, railMat, true)

  // Mitered spherical elbow caps at endpoints for seamless 90° turns, pitch transitions, and wall returns (IRC R311.7.8.4)
  const elbowGeo = new THREE.SphereGeometry(0.0224, 12, 10)
  const capA = new THREE.Mesh(elbowGeo, railMat)
  capA.position.copy(topA)
  capA.castShadow = true
  parent.add(capA)
  const capB = new THREE.Mesh(elbowGeo, railMat)
  capB.position.copy(topB)
  capB.castShadow = true
  parent.add(capB)

  const nMag = Math.hypot(wallNx, wallNz)
  const nx = nMag > 1e-5 ? wallNx / nMag : 1
  const nz = nMag > 1e-5 ? wallNz / nMag : 0
  const effStandoff = Math.max(0.044, standoffM)
  const wallRotY = Math.atan2(nx, nz)
  const upAxis = new THREE.Vector3(0, 1, 0)
  const normalVec = new THREE.Vector3(nx, 0, nz)

  if (returnStart) {
    const wallPtA = topA.clone().add(new THREE.Vector3(nx * effStandoff, 0, nz * effStandoff))
    addOrientedBar(parent, topA, wallPtA, 0.0445, 0.0445, railMat, true)
    const escA = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.008, 14), pool.castBronze)
    escA.quaternion.setFromUnitVectors(upAxis, normalVec)
    escA.position.set(wallPtA.x - nx * 0.004, wallPtA.y, wallPtA.z - nz * 0.004)
    parent.add(escA)
  }
  if (returnEnd) {
    const wallPtB = topB.clone().add(new THREE.Vector3(nx * effStandoff, 0, nz * effStandoff))
    addOrientedBar(parent, topB, wallPtB, 0.0445, 0.0445, railMat, true)
    const escB = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.008, 14), pool.castBronze)
    escB.quaternion.setFromUnitVectors(upAxis, normalVec)
    escB.position.set(wallPtB.x - nx * 0.004, wallPtB.y, wallPtB.z - nz * 0.004)
    parent.add(escB)
  }

  if (horizLen >= 0.18) {
    const bracketCount = horizLen < 0.45 ? 1 : Math.max(2, Math.ceil(horizLen / 1.15) + 1)
    for (let i = 0; i < bracketCount; i++) {
      const t = bracketCount === 1 ? 0.5 : 0.08 + (0.84 * i) / (bracketCount - 1)
      const brk = buildWallBracketUnit(effStandoff, pool)
      brk.rotation.y = wallRotY
      brk.position.set(
        topA.x + (topB.x - topA.x) * t,
        topA.y + (topB.y - topA.y) * t,
        topA.z + (topB.z - topA.z) * t,
      )
      parent.add(brk)
    }
  }
}

function addCutawayAwareRail(
  segGroup: THREE.Group,
  segBaseLocalY: number,
  splitLocalY: number,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  railH: number,
  isOpenGuard: boolean,
  guardStyle: StairGuardStyle,
  wallNx: number,
  wallNz: number,
  treadMat: THREE.Material,
  pool: StairsMaterialPool,
  overrideRailMat: THREE.Material | undefined,
  upperRailGroups: THREE.Group[],
  includeStartPost = true,
  includeEndPost = true,
  startPostDropM = 0,
  endPostDropM = 0,
  stepCountHint = 0,
  wallStandoffM = 0.056,
  openTreadGlassMount = false,
  glassStandoffInwardSign = 0,
  hideShoeBar = false,
): void {
  const absBaseStart = segBaseLocalY + y0
  const absBaseEnd = segBaseLocalY + y1

  const emitSpan = (
    target: THREE.Group,
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    wantStartPost: boolean,
    wantEndPost: boolean,
    dropStartM: number,
    dropEndM: number,
    stepsHint: number,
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
        wantStartPost,
        wantEndPost,
        dropStartM,
        dropEndM,
        stepsHint,
        openTreadGlassMount,
        glassStandoffInwardSign,
        hideShoeBar,
      )
    } else {
      addWallHandrailSpan(
        target,
        p0,
        p1,
        railH,
        wallNx,
        wallNz,
        wallStandoffM,
        treadMat,
        pool,
        wantStartPost,
        wantEndPost,
        overrideRailMat,
      )
    }
  }

  // Evaluate upper-rail boundary BEFORE lower-rail boundary so level landings sitting at `splitLocalY`
  // hide cleanly in 1F cutaway mode while incoming Flight 1 (`0 -> splitLocalY`) stays intact without a step-7 split post
  if (absBaseStart >= splitLocalY - 0.05) {
    const upGrp = new THREE.Group()
    upGrp.userData = { isUpperStairRail: true }
    emitSpan(
      upGrp,
      new THREE.Vector3(x0, y0, z0),
      new THREE.Vector3(x1, y1, z1),
      includeStartPost,
      includeEndPost,
      startPostDropM,
      endPostDropM,
      stepCountHint,
    )
    segGroup.add(upGrp)
    upperRailGroups.push(upGrp)
    return
  }

  if (absBaseEnd <= splitLocalY + 0.05) {
    emitSpan(
      segGroup,
      new THREE.Vector3(x0, y0, z0),
      new THREE.Vector3(x1, y1, z1),
      includeStartPost,
      includeEndPost,
      startPostDropM,
      endPostDropM,
      stepCountHint,
    )
    return
  }

  const dy = y1 - y0
  let tSplit = Math.max(0.2, Math.min(0.8, (splitLocalY - segBaseLocalY - y0) / (dy || 1)))
  if (stepCountHint >= 4) {
    const splitStep = Math.max(
      1,
      Math.min(stepCountHint - 2, Math.round(tSplit * (stepCountHint - 1))),
    )
    tSplit = splitStep / Math.max(1, stepCountHint - 1)
  }
  const midX = x0 + (x1 - x0) * tSplit
  const midY = y0 + dy * tSplit
  const midZ = z0 + (z1 - z0) * tSplit

  // Lower span terminates into a shared mid-flight cutaway post for open guards, or a clean spherical cap for wall handrails
  emitSpan(
    segGroup,
    new THREE.Vector3(x0, y0, z0),
    new THREE.Vector3(midX, midY, midZ),
    includeStartPost,
    isOpenGuard,
    startPostDropM,
    0,
    0,
  )

  const upGrp = new THREE.Group()
  upGrp.userData = { isUpperStairRail: true }
  emitSpan(
    upGrp,
    new THREE.Vector3(midX, midY, midZ),
    new THREE.Vector3(x1, y1, z1),
    false,
    includeEndPost,
    0,
    endPostDropM,
    0,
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
  soffitDropM = 0,
): void {
  const stepRise = h / Math.max(1, steps)
  const treadThick = 0.042
  const dropY = Math.max(0, soffitDropM)
  const sign = turnDir === 'left' ? 1 : -1
  const pivotX = sign * (w / 2)
  const pivotZ = 0

  // Clip ray from corner pivot `(pivotX, pivotZ)` at angle `alpha` (`0` = entry at `z=0` -> `pi/2` = exit at `x=pivotX`)
  const raySquareBoundary = (alpha: number): Vec2 => {
    const cosA = Math.cos(alpha)
    const sinA = Math.sin(alpha)
    const r = w / Math.max(1e-4, Math.max(cosA, sinA))
    return [pivotX - sign * r * cosA, pivotZ + r * sinA]
  }

  // Minimum 6" (0.1524m) inner narrow edge chord per IRC R311.7.5.2.1
  const minRadiusFor6InChord =
    (6.0 * INCH_M) / (2 * Math.sin(Math.PI / (4 * Math.max(1, steps))))
  const innerRadius = Math.min(w * 0.42, Math.max(6.25 * INCH_M, minRadiusFor6InChord))

  for (let k = 0; k < steps; k++) {
    const a0 = (k / steps) * (Math.PI / 2)
    const a1 = ((k + 1) / steps) * (Math.PI / 2)
    const aMid = (a0 + a1) * 0.5

    const pInner0: Vec2 = [
      pivotX - sign * innerRadius * Math.cos(a0),
      pivotZ + innerRadius * Math.sin(a0),
    ]
    const pInner1: Vec2 = [
      pivotX - sign * innerRadius * Math.cos(a1),
      pivotZ + innerRadius * Math.sin(a1),
    ]
    const pOuter0 = raySquareBoundary(a0)
    const pOuterMid = raySquareBoundary(aMid)
    const pOuter1 = raySquareBoundary(a1)

    const pts: Vec2[] = [pInner0, pOuter0]
    if (
      Math.hypot(pOuterMid[0] - pOuter0[0], pOuterMid[1] - pOuter0[1]) > 0.03 &&
      Math.hypot(pOuter1[0] - pOuterMid[0], pOuter1[1] - pOuterMid[1]) > 0.03
    ) {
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

    if (includeSoffit) {
      const baseDepth = Math.max(0.04, (k + 1) * stepRise - treadThick + dropY)
      const baseGeo = new THREE.ExtrudeGeometry(shape, { depth: baseDepth, bevelEnabled: false })
      baseGeo.rotateX(-Math.PI / 2)
      baseGeo.computeVertexNormals()
      const baseBlock = new THREE.Mesh(baseGeo, soffitMat)
      baseBlock.position.y = -dropY
      baseBlock.receiveShadow = true
      segGrp.add(baseBlock)
    }

    // Radiating riser at leading face a0
    const riserLen = Math.hypot(pOuter0[0] - pInner0[0], pOuter0[1] - pInner0[1])
    if (riserLen > 0.05) {
      const riserH = Math.max(0.03, stepRise - treadThick)
      const riser = new THREE.Mesh(new THREE.BoxGeometry(riserLen, riserH, 0.022), riserMat)
      riser.position.set(
        (pInner0[0] + pOuter0[0]) * 0.5,
        k * stepRise + riserH * 0.5,
        (pInner0[1] + pOuter0[1]) * 0.5,
      )
      riser.rotation.y = -Math.atan2(pOuter0[1] - pInner0[1], pOuter0[0] - pInner0[0])
      segGrp.add(riser)
    }
  }

  // Sloped outer perimeter winder box stringers extending seamlessly down to `-dropY` to meet incoming/outgoing carriages
  const skirtCurb = 0.055
  const sideShape = new THREE.Shape()
  sideShape.moveTo(0, -dropY)
  sideShape.lineTo(0, stepRise + skirtCurb)
  sideShape.lineTo(w, h * 0.5 + skirtCurb)
  sideShape.lineTo(w, -dropY)
  sideShape.closePath()
  const sideGeo = new THREE.ExtrudeGeometry(sideShape, { depth: 0.042, bevelEnabled: false })
  sideGeo.translate(0, 0, -0.021)
  sideGeo.rotateY(-Math.PI / 2)
  sideGeo.computeVertexNormals()
  const sideSkirt = new THREE.Mesh(sideGeo, stringerMat)
  sideSkirt.position.x = -sign * (w / 2 - 0.021)
  sideSkirt.castShadow = true
  segGrp.add(sideSkirt)

  const backShape = new THREE.Shape()
  backShape.moveTo(-sign * (w / 2), -dropY)
  backShape.lineTo(-sign * (w / 2), h * 0.5 + skirtCurb)
  backShape.lineTo(pivotX, h + skirtCurb)
  backShape.lineTo(pivotX, -dropY)
  backShape.closePath()
  const backGeo = new THREE.ExtrudeGeometry(backShape, { depth: 0.042, bevelEnabled: false })
  backGeo.translate(0, 0, -0.021)
  backGeo.computeVertexNormals()
  const backSkirt = new THREE.Mesh(backGeo, stringerMat)
  backSkirt.position.z = w - 0.021
  backSkirt.castShadow = true
  segGrp.add(backSkirt)

  // Inner corner newel drum supporting all narrow winder kite chords cleanly down to `-dropY`
  const drumW = Math.max(0.14, innerRadius + 0.02)
  const drumH = h + dropY + 0.02
  const cornerNewel = new THREE.Mesh(
    new THREE.BoxGeometry(drumW, drumH, drumW),
    stringerMat,
  )
  cornerNewel.position.set(pivotX - sign * (drumW * 0.5), -dropY + drumH * 0.5, drumW * 0.5)
  cornerNewel.castShadow = true
  segGrp.add(cornerNewel)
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

  const explicitSplitY = opts.cutawayRailSplitY ?? (asm?.cutawayRailSplitY as number | undefined)
  let defaultSplitY = Number.POSITIVE_INFINITY
  if (segList.length > 1) {
    const turnIdx = segList.findIndex(
      (s, i) =>
        (s.segmentType === 'landing' || s.segmentType === 'winder') &&
        (transforms[i]?.position[1] ?? 0) >= totalRiseM * 0.3 &&
        (transforms[i]?.position[1] ?? 0) <= totalRiseM * 0.7,
    )
    defaultSplitY =
      turnIdx >= 0
        ? (transforms[turnIdx]?.position[1] ?? Math.max(0.9, totalRiseM * 0.48))
        : Math.max(0.9, totalRiseM * 0.48)
  }
  const splitLocalY = finiteOr(explicitSplitY, defaultSplitY)
  const guardH = finiteOr(
    opts.guardHeightM ?? opts.guardrailHeightM ?? asm?.guardHeightM,
    1.0668,
  )
  const handH = finiteOr(opts.handrailHeightM ?? asm?.handrailHeightM, 0.9144)

  const rawStairRailMode =
    stair.railingMode === 'left' ||
    stair.railingMode === 'right' ||
    stair.railingMode === 'both' ||
    stair.railingMode === 'none'
      ? (stair.railingMode as RailSideMode)
      : stair.railSideMode === 'left' ||
          stair.railSideMode === 'right' ||
          stair.railSideMode === 'both' ||
          stair.railSideMode === 'none'
        ? (stair.railSideMode as RailSideMode)
        : undefined

  // Never synthesize floating wall-mounted handrails in mid-air unless backed by a WallNode or explicitly requested
  const wallSide: RailSideMode =
    opts.wallHandrailSide ??
    (asm?.wallHandrailSide as RailSideMode | undefined) ??
    'none'

  const explicitOpenSide =
    opts.openGuardSide ??
    (asm?.openGuardSide as RailSideMode | undefined) ??
    rawStairRailMode

  const openSide: RailSideMode =
    explicitOpenSide ??
    (wallSide === 'left'
      ? 'right'
      : wallSide === 'right'
        ? 'left'
        : wallSide === 'both'
          ? 'none'
          : style === 'floating-cantilever'
            ? 'right'
            : 'both')

  const detailedMillwork = opts.renderDetailedMillwork ?? (asm?.renderDetailedMillwork !== false)
  const isOpenTreadNoSkirt = style === 'mono-steel' || style === 'floating-cantilever'
  const edgeInset = isOpenTreadNoSkirt ? 0.042 : 0.026
  const wallInset = 0.062

  const wallMap =
    opts.detectSceneWalls !== false
      ? computeStairWallBackingMap(
          stair,
          segList as unknown as ReadonlyArray<Record<string, unknown>>,
          allNodes,
          {
            fallbackBaseY: levelY,
            maxClearGapM: opts.wallDetectionMaxGapM ?? 0.24,
            segmentTransforms: transforms,
          },
        )
      : null
  const hasWallNodes = Boolean(wallMap?.anyWallDetected)
  const allowWallRails = opts.wallHandrailSide !== 'none' && asm?.hasWallHandrail !== false

  const standoffFromHit = (hit?: { backed: boolean; clearGapM: number }): number =>
    hit?.backed ? Math.max(0.044, Math.min(0.3, wallInset + Math.max(0, hit.clearGapM))) : 0.056

  type SegEdgeRailPlan = {
    openLeft: boolean
    openRight: boolean
    openBack: boolean
    wallLeft: boolean
    wallRight: boolean
    wallBack: boolean
    innerWinderOpen: boolean
    standoffLeftM: number
    standoffRightM: number
    standoffBackM: number
  }

  const segRailPlans: SegEdgeRailPlan[] = segList.map((seg, idx) => {
    const nextSeg = idx + 1 < segList.length ? segList[idx + 1] : undefined
    const sw = wallMap?.segments[idx]
    const h = seg.height

    if (seg.segmentType === 'landing' || h < 0.02) {
      const leftConnected = nextSeg?.attachmentSide === 'left'
      const rightConnected = nextSeg?.attachmentSide === 'right'
      const frontConnected = nextSeg === undefined || nextSeg.attachmentSide === 'front'

      const wallLeft =
        !leftConnected &&
        allowWallRails &&
        (Boolean(sw?.left.backed) || (!hasWallNodes && (wallSide === 'left' || wallSide === 'both')))
      const wallRight =
        !rightConnected &&
        allowWallRails &&
        (Boolean(sw?.right.backed) || (!hasWallNodes && (wallSide === 'right' || wallSide === 'both')))
      const explicitWallBack =
        !hasWallNodes &&
        (wallSide === 'both' ||
          (wallSide === 'left' &&
            (nextSeg?.attachmentSide === 'right' || seg.attachmentSide === 'left')) ||
          (wallSide === 'right' &&
            (nextSeg?.attachmentSide === 'left' || seg.attachmentSide === 'right')))
      const wallBack =
        !frontConnected && allowWallRails && (Boolean(sw?.back.backed) || explicitWallBack)

      const openLeft =
        !leftConnected &&
        !sw?.left.backed &&
        !wallLeft &&
        (openSide === 'left' || openSide === 'both')
      const openRight =
        !rightConnected &&
        !sw?.right.backed &&
        !wallRight &&
        (openSide === 'right' || openSide === 'both')
      const wantOpenBackByMode =
        openSide === 'both' ||
        (openSide === 'right' &&
          (nextSeg?.attachmentSide === 'left' || seg.attachmentSide === 'right')) ||
        (openSide === 'left' &&
          (nextSeg?.attachmentSide === 'right' || seg.attachmentSide === 'left'))
      const openBack =
        !frontConnected && !sw?.back.backed && !wallBack && wantOpenBackByMode

      return {
        openLeft,
        openRight,
        openBack,
        wallLeft,
        wallRight,
        wallBack,
        innerWinderOpen: false,
        standoffLeftM: standoffFromHit(sw?.left),
        standoffRightM: standoffFromHit(sw?.right),
        standoffBackM: standoffFromHit(sw?.back),
      }
    }

    if (seg.segmentType === 'winder') {
      const turnDir: 'left' | 'right' =
        seg.turnDirection ?? (nextSeg?.attachmentSide === 'left' ? 'left' : 'right')
      const outerSideHit = turnDir === 'left' ? sw?.right : sw?.left
      const innerSideHit = turnDir === 'left' ? sw?.left : sw?.right
      const explicitOuterWall =
        !hasWallNodes &&
        (wallSide === 'both' ||
          (turnDir === 'left' && wallSide === 'right') ||
          (turnDir === 'right' && wallSide === 'left'))
      const explicitOuterOpen =
        openSide === 'both' ||
        (turnDir === 'left' && openSide === 'right') ||
        (turnDir === 'right' && openSide === 'left')

      const wallOuterSide =
        allowWallRails && (Boolean(outerSideHit?.backed) || explicitOuterWall)
      const wallBack = allowWallRails && (Boolean(sw?.back.backed) || explicitOuterWall)
      const openOuterSide = !outerSideHit?.backed && !wallOuterSide && explicitOuterOpen
      const openBack = !sw?.back.backed && !wallBack && explicitOuterOpen
      const innerWinderOpen =
        !innerSideHit?.backed &&
        (openSide === 'both' ||
          (turnDir === 'left' && openSide === 'left') ||
          (turnDir === 'right' && openSide === 'right'))

      return {
        openLeft: turnDir === 'right' ? openOuterSide : false,
        openRight: turnDir === 'left' ? openOuterSide : false,
        openBack,
        wallLeft: turnDir === 'right' ? wallOuterSide : false,
        wallRight: turnDir === 'left' ? wallOuterSide : false,
        wallBack,
        innerWinderOpen,
        standoffLeftM: standoffFromHit(sw?.left),
        standoffRightM: standoffFromHit(sw?.right),
        standoffBackM: standoffFromHit(sw?.back),
      }
    }

    const wallLeft =
      allowWallRails &&
      (Boolean(sw?.left.backed) || (!hasWallNodes && (wallSide === 'left' || wallSide === 'both')))
    const wallRight =
      allowWallRails &&
      (Boolean(sw?.right.backed) || (!hasWallNodes && (wallSide === 'right' || wallSide === 'both')))
    const openLeft = !sw?.left.backed && !wallLeft && (openSide === 'left' || openSide === 'both')
    const openRight = !sw?.right.backed && !wallRight && (openSide === 'right' || openSide === 'both')

    return {
      openLeft,
      openRight,
      openBack: false,
      wallLeft,
      wallRight,
      wallBack: false,
      innerWinderOpen: false,
      standoffLeftM: standoffFromHit(sw?.left),
      standoffRightM: standoffFromHit(sw?.right),
      standoffBackM: 0.056,
    }
  })

  const upperRailGroups: THREE.Group[] = []
  let sampleRiseM = totalRiseM / Math.max(1, totalSteps)
  let sampleRunM = 0.2667

  for (let idx = 0; idx < segList.length; idx++) {
    const seg = segList[idx]
    if (!seg) continue
    const prevSeg = idx > 0 ? segList[idx - 1] : undefined
    const nextSeg = idx + 1 < segList.length ? segList[idx + 1] : undefined
    const curPlan = segRailPlans[idx]!
    const prevPlan = idx > 0 ? segRailPlans[idx - 1] : undefined
    const nextPlan = idx + 1 < segRailPlans.length ? segRailPlans[idx + 1] : undefined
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
      const leftConnected = nextSeg?.attachmentSide === 'left'
      const rightConnected = nextSeg?.attachmentSide === 'right'
      const frontConnected = nextSeg?.attachmentSide === 'front'
      const wantWoodFascia =
        style === 'oak-stringer' || style === 'housed-box-oak' || style === 'pt-exterior-deck'
      const fasciaThick = 0.022

      if (underStairSoffit !== 'none' || style !== 'floating-cantilever') {
        const hasLeftFascia = wantWoodFascia && !leftConnected
        const hasRightFascia = wantWoodFascia && !rightConnected
        const hasBackFascia = wantWoodFascia && !frontConnected
        const hasFrontFascia = wantWoodFascia && idx === 0
        const hasInnerGapFascia =
          wantWoodFascia &&
          (leftConnected || rightConnected) &&
          nextSeg?.segmentType === 'stair' &&
          len > nextSeg.width + 0.02

        // Inset apron strictly on faces that receive fascia (incl. inner U/L-turn gap fascia) so zero soffit/fascia Z-fighting occurs
        const insetPosX = hasLeftFascia || (hasInnerGapFascia && leftConnected) ? fasciaThick : 0
        const insetNegX = hasRightFascia || (hasInnerGapFascia && rightConnected) ? fasciaThick : 0
        const insetPosZ = hasBackFascia ? fasciaThick : 0
        const insetNegZ = hasFrontFascia ? fasciaThick : 0
        const apronW = Math.max(0.08, w - insetPosX - insetNegX)
        const apronL = Math.max(0.06, len - insetPosZ - insetNegZ)
        const apronCenterX = (insetNegX - insetPosX) * 0.5
        const apronCenterZ = insetNegZ + apronL * 0.5

        const apron = new THREE.Mesh(
          new THREE.BoxGeometry(apronW, apronDepth, apronL),
          style === 'mono-steel' ? pool.powderCoatedSteel : soffitMat,
        )
        apron.position.set(apronCenterX, -apronDepth / 2 - deckThick, apronCenterZ)
        apron.castShadow = true
        apron.receiveShadow = true
        segGrp.add(apron)

        if (wantWoodFascia) {
          const fasciaY = -apronDepth / 2 - deckThick
          // Side fascias run full 0..len; front/back fascias butt cleanly between side fascias (zero corner Z-fighting)
          if (hasLeftFascia) {
            const fL = new THREE.Mesh(
              new THREE.BoxGeometry(fasciaThick, apronDepth, len),
              stringerMat,
            )
            fL.position.set(w / 2 - fasciaThick / 2, fasciaY, len / 2)
            fL.castShadow = true
            fL.receiveShadow = true
            segGrp.add(fL)
          }
          if (hasRightFascia) {
            const fR = new THREE.Mesh(
              new THREE.BoxGeometry(fasciaThick, apronDepth, len),
              stringerMat,
            )
            fR.position.set(-(w / 2 - fasciaThick / 2), fasciaY, len / 2)
            fR.castShadow = true
            fR.receiveShadow = true
            segGrp.add(fR)
          }
          const spanButtW = Math.max(0.04, w - insetPosX - insetNegX)
          if (hasBackFascia) {
            const fB = new THREE.Mesh(
              new THREE.BoxGeometry(spanButtW, apronDepth, fasciaThick),
              stringerMat,
            )
            fB.position.set(apronCenterX, fasciaY, len - fasciaThick / 2)
            fB.castShadow = true
            fB.receiveShadow = true
            segGrp.add(fB)
          }
          if (hasFrontFascia) {
            const fF = new THREE.Mesh(
              new THREE.BoxGeometry(spanButtW, apronDepth, fasciaThick),
              stringerMat,
            )
            fF.position.set(apronCenterX, fasciaY, fasciaThick / 2)
            fF.castShadow = true
            fF.receiveShadow = true
            segGrp.add(fF)
          }
          // Trim inner turnaround apron face on connected side (`0 .. len - nextSeg.width`) with zero apron overlap
          if (hasInnerGapFascia && nextSeg) {
            const gapLen = Math.max(0.02, len - nextSeg.width - insetNegZ)
            const fIn = new THREE.Mesh(
              new THREE.BoxGeometry(fasciaThick, apronDepth, gapLen),
              stringerMat,
            )
            const inX = leftConnected ? w / 2 - fasciaThick / 2 : -(w / 2 - fasciaThick / 2)
            fIn.position.set(inX, fasciaY, insetNegZ + gapLen * 0.5)
            fIn.castShadow = true
            fIn.receiveShadow = true
            segGrp.add(fIn)
          }
        }
      }

      // Flush top deck (zero +0.014 overlap seam across connected U-turn landing bridges)
      const topDeck = new THREE.Mesh(new THREE.BoxGeometry(w, deckThick, len), treadMat)
      topDeck.position.set(0, -deckThick / 2, len / 2)
      topDeck.castShadow = true
      topDeck.receiveShadow = true
      segGrp.add(topDeck)

      // Exact zero-gap perimeter guardrails & continuous 90/180-deg wall handrails across L-turns, U-turns, and straight landings

      const guardLeft = curPlan.openLeft
      const guardRight = curPlan.openRight
      const guardBack = curPlan.openBack

      const openTreadLandingGlass = isOpenTreadNoSkirt && guardStyle === 'frameless-glass'
      const glassOutset = 0.018
      const xL = openTreadLandingGlass ? w / 2 + glassOutset : w / 2 - edgeInset
      const xR = openTreadLandingGlass ? -(w / 2 + glassOutset) : -(w / 2 - edgeInset)
      const isSideAttachedLanding =
        seg.attachmentSide === 'left' || seg.attachmentSide === 'right'
      const zS = openTreadLandingGlass
        ? 0
        : isSideAttachedLanding
          ? -edgeInset
          : edgeInset
      const zN = openTreadLandingGlass
        ? len + glassOutset
        : Math.max(zS + 0.08, len - edgeInset)

      const nextFlightOuterOnLeft =
        leftConnected && nextSeg?.segmentType === 'stair' && Boolean(nextPlan?.openRight)
      const nextFlightOuterOnRight =
        rightConnected && nextSeg?.segmentType === 'stair' && Boolean(nextPlan?.openLeft)
      const nextLandingOnLeft =
        leftConnected && nextSeg?.segmentType === 'landing' && Boolean(nextPlan?.openRight)
      const nextLandingOnRight =
        rightConnected && nextSeg?.segmentType === 'landing' && Boolean(nextPlan?.openLeft)

      if (guardLeft) {
        addCutawayAwareRail(
          segGrp,
          tf.position[1],
          splitLocalY,
          xL,
          0,
          zS,
          xL,
          0,
          zN,
          guardH,
          true,
          guardStyle,
          1,
          0,
          treadMat,
          pool,
          opts.railingMaterial,
          upperRailGroups,
          true,
          !(nextSeg?.segmentType === 'stair' && nextSeg.attachmentSide === 'front' && nextPlan?.openLeft),
          0,
          0,
          0,
          0.056,
          openTreadLandingGlass,
          -1,
        )
      }
      if (guardRight) {
        addCutawayAwareRail(
          segGrp,
          tf.position[1],
          splitLocalY,
          xR,
          0,
          zS,
          xR,
          0,
          zN,
          guardH,
          true,
          guardStyle,
          -1,
          0,
          treadMat,
          pool,
          opts.railingMaterial,
          upperRailGroups,
          true,
          !(nextSeg?.segmentType === 'stair' && nextSeg.attachmentSide === 'front' && nextPlan?.openRight),
          0,
          0,
          0,
          0.056,
          openTreadLandingGlass,
          1,
        )
      }
      if (guardBack) {
        addCutawayAwareRail(
          segGrp,
          tf.position[1],
          splitLocalY,
          xR,
          0,
          zN,
          xL,
          0,
          zN,
          guardH,
          true,
          guardStyle,
          0,
          1,
          treadMat,
          pool,
          opts.railingMaterial,
          upperRailGroups,
          !guardRight && !nextFlightOuterOnRight && !nextLandingOnRight,
          !guardLeft && !nextFlightOuterOnLeft && !nextLandingOnLeft,
          0,
          0,
          0,
          0.056,
          openTreadLandingGlass,
          1,
        )
      }

      // Graspable Type I wall handrails on walled landing edges (Left `+X`, Right `-X`, Back `+Z`)
      const xWallL = w / 2 - wallInset
      const xWallR = -(w / 2 - wallInset)
      if (curPlan.wallLeft) {
        const prevFrontL = seg.attachmentSide === 'front' && Boolean(prevPlan?.wallLeft)
        const prevRightBackL = seg.attachmentSide === 'right' && Boolean(prevPlan?.wallBack)
        const zWL0 = prevFrontL || prevRightBackL ? 0 : wallInset
        const retStartL = !prevFrontL && !prevRightBackL

        const nextFrontL = nextSeg?.attachmentSide === 'front' && Boolean(nextPlan?.wallLeft)
        const zWL1 =
          nextFrontL && nextSeg?.segmentType === 'landing'
            ? len
            : Math.max(zWL0 + 0.025, len - wallInset)
        const retEndL = !nextFrontL && !curPlan.wallBack

        addCutawayAwareRail(
          segGrp,
          tf.position[1],
          splitLocalY,
          xWallL,
          0,
          zWL0,
          xWallL,
          0,
          zWL1,
          handH,
          false,
          guardStyle,
          1,
          0,
          treadMat,
          pool,
          opts.railingMaterial,
          upperRailGroups,
          retStartL,
          retEndL,
          0,
          0,
          0,
          curPlan.standoffLeftM,
        )
      }
      if (curPlan.wallRight) {
        const prevFrontR = seg.attachmentSide === 'front' && Boolean(prevPlan?.wallRight)
        const prevLeftBackR = seg.attachmentSide === 'left' && Boolean(prevPlan?.wallBack)
        const zWR0 = prevFrontR || prevLeftBackR ? 0 : wallInset
        const retStartR = !prevFrontR && !prevLeftBackR

        const nextFrontR = nextSeg?.attachmentSide === 'front' && Boolean(nextPlan?.wallRight)
        const zWR1 =
          nextFrontR && nextSeg?.segmentType === 'landing'
            ? len
            : Math.max(zWR0 + 0.025, len - wallInset)
        const retEndR = !nextFrontR && !curPlan.wallBack

        addCutawayAwareRail(
          segGrp,
          tf.position[1],
          splitLocalY,
          xWallR,
          0,
          zWR0,
          xWallR,
          0,
          zWR1,
          handH,
          false,
          guardStyle,
          -1,
          0,
          treadMat,
          pool,
          opts.railingMaterial,
          upperRailGroups,
          retStartR,
          retEndR,
          0,
          0,
          0,
          curPlan.standoffRightM,
        )
      }
      if (curPlan.wallBack) {
        const zWBack = Math.max(wallInset, len - wallInset)
        const rightMeetsLanding =
          rightConnected && nextSeg?.segmentType === 'landing' && Boolean(nextPlan?.wallLeft)
        const rightMeetsFlight =
          rightConnected &&
          (nextSeg?.segmentType === 'stair' || nextSeg?.segmentType === 'winder') &&
          Boolean(nextPlan?.wallLeft)
        const xWB0 = rightMeetsLanding ? -w / 2 : xWallR
        const retStartB = !rightMeetsLanding && !rightMeetsFlight && !curPlan.wallRight

        const leftMeetsLanding =
          leftConnected && nextSeg?.segmentType === 'landing' && Boolean(nextPlan?.wallRight)
        const leftMeetsFlight =
          leftConnected &&
          (nextSeg?.segmentType === 'stair' || nextSeg?.segmentType === 'winder') &&
          Boolean(nextPlan?.wallRight)
        const xWB1 = leftMeetsLanding ? w / 2 : xWallL
        const retEndB = !leftMeetsLanding && !leftMeetsFlight && !curPlan.wallLeft

        addCutawayAwareRail(
          segGrp,
          tf.position[1],
          splitLocalY,
          xWB0,
          0,
          zWBack,
          xWB1,
          0,
          zWBack,
          handH,
          false,
          guardStyle,
          0,
          1,
          treadMat,
          pool,
          opts.railingMaterial,
          upperRailGroups,
          retStartB,
          retEndB,
          0,
          0,
          0,
          curPlan.standoffBackM,
        )
      }

      // Close U-turn inner stairwell gap between Flight 1 inner newel and Flight 2 inner newel
      const swCur = wallMap?.segments[idx]
      const innerTurnaroundOpen =
        seg.attachmentSide === 'left'
          ? !swCur?.left.backed &&
            (curPlan.openLeft ||
              Boolean(prevPlan?.openLeft) ||
              Boolean(nextPlan?.openLeft) ||
              openSide === 'left' ||
              openSide === 'both')
          : !swCur?.right.backed &&
            (curPlan.openRight ||
              Boolean(prevPlan?.openRight) ||
              Boolean(nextPlan?.openRight) ||
              openSide === 'right' ||
              openSide === 'both')
      if (
        isSideAttachedLanding &&
        nextSeg?.segmentType === 'stair' &&
        len > nextSeg.width + 0.02 &&
        innerTurnaroundOpen
      ) {
        const innerX = seg.attachmentSide === 'left' ? xL : xR
        const gapStartZ = openTreadLandingGlass ? 0 : -edgeInset
        const gapSpanZ = openTreadLandingGlass
          ? len - nextSeg.width
          : len - nextSeg.width + edgeInset
        let barTarget: THREE.Group = segGrp
        if (tf.position[1] >= splitLocalY - 0.05) {
          const gapUpGrp = new THREE.Group()
          gapUpGrp.userData = { isUpperStairRail: true }
          segGrp.add(gapUpGrp)
          upperRailGroups.push(gapUpGrp)
          barTarget = gapUpGrp
        }
        addStyledGuardSpan(
          barTarget,
          new THREE.Vector3(innerX, 0, gapStartZ),
          new THREE.Vector3(innerX, 0, gapSpanZ),
          guardH,
          guardStyle,
          treadMat,
          pool,
          opts.railingMaterial,
          false,
          false,
          0,
          0,
          0,
          openTreadLandingGlass,
          seg.attachmentSide === 'left' ? -1 : 1,
        )
      }

      root.add(segGrp)
      continue
    }

    if (seg.segmentType === 'winder') {
      const turnDir: 'left' | 'right' =
        seg.turnDirection ??
        (nextSeg?.attachmentSide === 'left' ? 'left' : 'right')
      const winderSoffitDrop = Math.min(0.22, Math.max(0, tf.position[1]))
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
        winderSoffitDrop,
      )
      // Outer winder box perimeter guardrails OR continuous wall handrails along the two non-exit skirts
      const sign = turnDir === 'left' ? 1 : -1
      const outerX = -sign * (w / 2 - edgeInset)
      const innerPivotX = sign * (w / 2 - edgeInset)
      const backZ = w - edgeInset
      const wMidY = h * 0.5
      const prevOuterOpen =
        seg.attachmentSide === 'front' &&
        Boolean(turnDir === 'left' ? prevPlan?.openRight : prevPlan?.openLeft)

      const openOuterSide = turnDir === 'left' ? curPlan.openRight : curPlan.openLeft
      const wallOuterSide = turnDir === 'left' ? curPlan.wallRight : curPlan.wallLeft
      const outerSideStandoff =
        turnDir === 'left' ? curPlan.standoffRightM : curPlan.standoffLeftM

      if (openOuterSide) {
        addCutawayAwareRail(
          segGrp,
          tf.position[1],
          splitLocalY,
          outerX,
          0,
          prevOuterOpen ? -edgeInset : edgeInset,
          outerX,
          wMidY,
          backZ,
          guardH,
          true,
          guardStyle,
          -sign,
          0,
          treadMat,
          pool,
          opts.railingMaterial,
          upperRailGroups,
          !prevOuterOpen,
          true,
          0,
          0,
          0,
          0.056,
          false,
          0,
          true,
        )
      }
      if (curPlan.openBack) {
        addCutawayAwareRail(
          segGrp,
          tf.position[1],
          splitLocalY,
          outerX,
          wMidY,
          backZ,
          innerPivotX,
          h,
          backZ,
          guardH,
          true,
          guardStyle,
          0,
          1,
          treadMat,
          pool,
          opts.railingMaterial,
          upperRailGroups,
          !openOuterSide,
          !(nextSeg?.segmentType === 'stair' && (turnDir === 'left' ? nextPlan?.openRight : nextPlan?.openLeft)),
          0,
          0,
          0,
          0.056,
          false,
          0,
          true,
        )
      }

      const outerWallX = -sign * (w / 2 - wallInset)
      const innerWallX = sign * (w / 2 - wallInset)
      const backWallZ = w - wallInset
      if (wallOuterSide) {
        const prevContinuesOuter =
          seg.attachmentSide === 'front' &&
          Boolean(turnDir === 'left' ? prevPlan?.wallRight : prevPlan?.wallLeft)
        addCutawayAwareRail(
          segGrp,
          tf.position[1],
          splitLocalY,
          outerWallX,
          0,
          prevContinuesOuter ? 0 : Math.max(0.04, edgeInset),
          outerWallX,
          wMidY,
          backWallZ,
          handH,
          false,
          guardStyle,
          -sign,
          0,
          treadMat,
          pool,
          opts.railingMaterial,
          upperRailGroups,
          !prevContinuesOuter,
          !curPlan.wallBack,
          0,
          0,
          0,
          outerSideStandoff,
        )
      }
      if (curPlan.wallBack) {
        const nextContinuesBack =
          nextSeg !== undefined &&
          Boolean(turnDir === 'left' ? nextPlan?.wallRight : nextPlan?.wallLeft)
        addCutawayAwareRail(
          segGrp,
          tf.position[1],
          splitLocalY,
          outerWallX,
          wMidY,
          backWallZ,
          innerWallX,
          h,
          backWallZ,
          handH,
          false,
          guardStyle,
          0,
          1,
          treadMat,
          pool,
          opts.railingMaterial,
          upperRailGroups,
          !wallOuterSide,
          !nextContinuesBack,
          0,
          0,
          0,
          curPlan.standoffBackM,
        )
      }

      if (curPlan.innerWinderOpen) {
        const innerTurnPost = buildNewelPostMesh(
          guardStyle,
          h + guardH + 0.04,
          treadMat,
          pool,
        )
        innerTurnPost.position.set(innerPivotX, 0, edgeInset)
        if (tf.position[1] >= splitLocalY - 0.05) {
          const postUpGrp = new THREE.Group()
          postUpGrp.userData = { isUpperStairRail: true }
          postUpGrp.add(innerTurnPost)
          segGrp.add(postUpGrp)
          upperRailGroups.push(postUpGrp)
        } else {
          segGrp.add(innerTurnPost)
        }
      }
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
      // Central HSS 6x4x1/4 powder-coated steel spine + welded base pedestal + top shear plate + tread saddles + thick open treads
      const spineZ0 = stepRun * 0.35
      const pSpine0 = new THREE.Vector3(0, Math.max(0.06, stepRise * 0.45), spineZ0)
      const pSpine1 = new THREE.Vector3(0, Math.max(0.12, h - 0.14), len - 0.016)
      addOrientedBar(segGrp, pSpine0, pSpine1, 0.102, 0.152, stringerMat)

      const basePlate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.016, 0.24), stringerMat)
      basePlate.position.set(0, 0.008, spineZ0)
      segGrp.add(basePlate)

      const basePedestalH = Math.max(0.06, pSpine0.y + 0.03)
      const basePedestal = new THREE.Mesh(
        new THREE.BoxGeometry(0.104, basePedestalH, 0.13),
        stringerMat,
      )
      basePedestal.position.set(0, 0.016 + basePedestalH * 0.5, spineZ0)
      segGrp.add(basePedestal)

      const topShearPlate = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.016), stringerMat)
      topShearPlate.position.set(0, Math.max(0.12, h - 0.14), len - 0.008)
      segGrp.add(topShearPlate)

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
      // Plumb-cut concealed heavy steel wall ledger (y >= 0 flush on floor) + cantilevered 2-1/2" thick hardwood box treads
      const ledgerSideSign =
        curPlan.wallRight && !curPlan.wallLeft
          ? -1
          : curPlan.wallLeft && !curPlan.wallRight
            ? 1
            : openSide === 'left'
              ? -1
              : 1
      const ledgerX = ledgerSideSign * (w / 2 - 0.018)

      const ledgerShape = new THREE.Shape()
      ledgerShape.moveTo(0, 0)
      ledgerShape.lineTo(0, stepRise + 0.015)
      ledgerShape.lineTo(len, h + 0.015)
      ledgerShape.lineTo(len, Math.max(0.04, h - 0.24))
      ledgerShape.lineTo(Math.min(len * 0.18, stepRun * 1.15), 0)
      ledgerShape.closePath()
      const ledgerGeo = new THREE.ExtrudeGeometry(ledgerShape, { depth: 0.036, bevelEnabled: false })
      ledgerGeo.translate(0, 0, -0.018)
      ledgerGeo.rotateY(-Math.PI / 2)
      ledgerGeo.computeVertexNormals()
      const ledgerMesh = new THREE.Mesh(ledgerGeo, pool.powderCoatedSteel)
      ledgerMesh.position.x = ledgerX
      ledgerMesh.castShadow = true
      ledgerMesh.receiveShadow = true
      segGrp.add(ledgerMesh)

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
      const strTopExtra = isHoused ? 0.085 : 0.055
      const stringerShape = new THREE.Shape()
      stringerShape.moveTo(0, 0)
      stringerShape.lineTo(0, stepRise + strTopExtra)
      if (steps >= 2) {
        stringerShape.lineTo(len - stepRun, h + strTopExtra)
      }
      stringerShape.lineTo(len, h + 0.036)
      stringerShape.lineTo(len, Math.max(0.04, h - waistM - 0.04))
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
          // Molded cap bead along sloped top edge of housed stringer (exact endpoint for steps === 1 and steps >= 2)
          const capEndZ = steps >= 2 ? len - stepRun : len
          const capEndY = steps >= 2 ? h + strTopExtra + 0.008 : h + 0.036 + 0.008
          addOrientedBar(
            segGrp,
            new THREE.Vector3(sx, stepRise + strTopExtra + 0.008, 0),
            new THREE.Vector3(sx, capEndY, capEndZ),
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

    // Flight open guardrails & graspable wall handrails with zero-gap, zero-jump landing, winder & floor transitions
    const afterLanding = idx + 2 < segList.length ? segList[idx + 2] : undefined
    const afterLandingPlan = idx + 2 < segRailPlans.length ? segRailPlans[idx + 2] : undefined
    const prevIsLanding = prevSeg?.segmentType === 'landing'
    const prevIsWinder = prevSeg?.segmentType === 'winder'
    const nextIsLanding =
      nextSeg?.segmentType === 'landing' && nextSeg.attachmentSide === 'front'
    const nextIsWinder =
      nextSeg?.segmentType === 'winder' && nextSeg.attachmentSide === 'front'
    const nextWinderTurn: 'left' | 'right' | undefined = nextIsWinder
      ? (nextSeg.turnDirection ?? (afterLanding?.attachmentSide === 'left' ? 'left' : 'right'))
      : undefined
    const prevWinderTurn: 'left' | 'right' | undefined = prevIsWinder
      ? (prevSeg.turnDirection ?? (seg.attachmentSide === 'left' ? 'left' : 'right'))
      : undefined

    const openTreadGlassMount =
      isOpenTreadNoSkirt && guardStyle === 'frameless-glass' && !prevIsWinder && !nextIsWinder
    const isClosedStringer = style === 'oak-stringer' || style === 'housed-box-oak'

    const zRailStart =
      prevIsLanding || prevIsWinder
        ? openTreadGlassMount
          ? 0
          : -edgeInset
        : isOpenTreadNoSkirt
          ? Math.min(len * 0.45, stepRun * 0.45)
          : Math.min(len * 0.2, 0.045)
    const zRailEnd =
      nextIsLanding || nextIsWinder
        ? openTreadGlassMount
          ? len
          : len + edgeInset
        : isOpenTreadNoSkirt
          ? Math.max(zRailStart + 0.12, len - stepRun * 0.5)
          : Math.max(zRailStart + 0.12, len - 0.045)
    // Start closed-stringer / landing-leaving flights cleanly at y=0 (zero 7.5" step-jump at corners & smooth wall pitch)
    const yRailStart = isOpenTreadNoSkirt && !prevIsLanding && !prevIsWinder ? stepRise : 0
    const yRailEnd = h
    const guardXInset = openTreadGlassMount ? w / 2 + 0.018 : w / 2 - edgeInset
    const startPostDrop = 0

    const leftStartOwnedByWinder =
      prevIsWinder && prevWinderTurn === 'left' && Boolean(prevPlan?.innerWinderOpen)
    const rightStartOwnedByWinder =
      prevIsWinder && prevWinderTurn === 'right' && Boolean(prevPlan?.innerWinderOpen)

    const leftEndOwnedByLanding =
      (nextIsLanding &&
        (Boolean(nextPlan?.openLeft) ||
          (afterLanding?.attachmentSide === 'left' &&
            afterLanding.segmentType === 'stair' &&
            Boolean(afterLandingPlan?.openLeft)))) ||
      (nextIsWinder && nextWinderTurn === 'left' && Boolean(nextPlan?.innerWinderOpen))
    const rightEndOwnedByLanding =
      (nextIsLanding &&
        (Boolean(nextPlan?.openRight) ||
          (afterLanding?.attachmentSide === 'right' &&
            afterLanding.segmentType === 'stair' &&
            Boolean(afterLandingPlan?.openRight)))) ||
      (nextIsWinder && nextWinderTurn === 'right' && Boolean(nextPlan?.innerWinderOpen))

    if (curPlan.openLeft) {
      addCutawayAwareRail(
        segGrp,
        tf.position[1],
        splitLocalY,
        guardXInset,
        yRailStart,
        zRailStart,
        guardXInset,
        yRailEnd,
        zRailEnd,
        guardH,
        true,
        guardStyle,
        1,
        0,
        treadMat,
        pool,
        opts.railingMaterial,
        upperRailGroups,
        !leftStartOwnedByWinder,
        !leftEndOwnedByLanding,
        startPostDrop,
        0,
        steps,
        0.056,
        openTreadGlassMount,
        -1,
        isClosedStringer,
      )
    }
    if (curPlan.openRight) {
      addCutawayAwareRail(
        segGrp,
        tf.position[1],
        splitLocalY,
        -guardXInset,
        yRailStart,
        zRailStart,
        -guardXInset,
        yRailEnd,
        zRailEnd,
        guardH,
        true,
        guardStyle,
        -1,
        0,
        treadMat,
        pool,
        opts.railingMaterial,
        upperRailGroups,
        !rightStartOwnedByWinder,
        !rightEndOwnedByLanding,
        startPostDrop,
        0,
        steps,
        0.056,
        openTreadGlassMount,
        1,
        isClosedStringer,
      )
    }
    if (curPlan.wallLeft) {
      const xWallL = w / 2 - wallInset
      const prevWallContinuesL =
        (prevIsLanding &&
          ((seg.attachmentSide === 'front' && Boolean(prevPlan?.wallLeft)) ||
            (seg.attachmentSide === 'right' && Boolean(prevPlan?.wallBack)))) ||
        (prevIsWinder &&
          ((seg.attachmentSide === 'right' && Boolean(prevPlan?.wallBack)) ||
            (seg.attachmentSide === 'front' && Boolean(prevPlan?.wallLeft))))
      const nextWallContinuesL =
        (nextSeg?.segmentType === 'landing' || nextSeg?.segmentType === 'winder') &&
        nextSeg.attachmentSide === 'front' &&
        Boolean(nextPlan?.wallLeft)
      const zWLStart = prevWallContinuesL ? -wallInset : Math.max(0.04, zRailStart)
      const zWLEnd = nextWallContinuesL
        ? nextSeg?.segmentType === 'winder'
          ? len
          : len + wallInset
        : Math.min(len - 0.04, zRailEnd)

      addCutawayAwareRail(
        segGrp,
        tf.position[1],
        splitLocalY,
        xWallL,
        prevWallContinuesL ? 0 : yRailStart,
        zWLStart,
        xWallL,
        yRailEnd,
        zWLEnd,
        handH,
        false,
        guardStyle,
        1,
        0,
        treadMat,
        pool,
        opts.railingMaterial,
        upperRailGroups,
        !prevWallContinuesL,
        !nextWallContinuesL,
        0,
        0,
        0,
        curPlan.standoffLeftM,
      )
    }
    if (curPlan.wallRight) {
      const xWallR = -(w / 2 - wallInset)
      const prevWallContinuesR =
        (prevIsLanding &&
          ((seg.attachmentSide === 'front' && Boolean(prevPlan?.wallRight)) ||
            (seg.attachmentSide === 'left' && Boolean(prevPlan?.wallBack)))) ||
        (prevIsWinder &&
          ((seg.attachmentSide === 'left' && Boolean(prevPlan?.wallBack)) ||
            (seg.attachmentSide === 'front' && Boolean(prevPlan?.wallRight))))
      const nextWallContinuesR =
        (nextSeg?.segmentType === 'landing' || nextSeg?.segmentType === 'winder') &&
        nextSeg.attachmentSide === 'front' &&
        Boolean(nextPlan?.wallRight)
      const zWRStart = prevWallContinuesR ? -wallInset : Math.max(0.04, zRailStart)
      const zWREnd = nextWallContinuesR
        ? nextSeg?.segmentType === 'winder'
          ? len
          : len + wallInset
        : Math.min(len - 0.04, zRailEnd)

      addCutawayAwareRail(
        segGrp,
        tf.position[1],
        splitLocalY,
        xWallR,
        prevWallContinuesR ? 0 : yRailStart,
        zWRStart,
        xWallR,
        yRailEnd,
        zWREnd,
        handH,
        false,
        guardStyle,
        -1,
        0,
        treadMat,
        pool,
        opts.railingMaterial,
        upperRailGroups,
        !prevWallContinuesR,
        !nextWallContinuesR,
        0,
        0,
        0,
        curPlan.standoffRightM,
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
        // Seat toe-kick cleanly below shoe rail (`0..0.056m`, crisp reveal beneath `0.060..0.090m` shoe bar — zero Z-fighting)
        addOrientedBar(
          root,
          p0.clone().add(new THREE.Vector3(0, 0.028, 0)),
          p1.clone().add(new THREE.Vector3(0, 0.028, 0)),
          0.022,
          0.056,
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
  /** Edge of the stairwell opening where the upper flight arrives (default `'maxZ'`) */
  arrivalEdge?: 'maxZ' | 'minZ' | 'maxX' | 'minX'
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
  const hangerH = depthM * 0.86
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    if (!a || !b) continue
    const p0 = new THREE.Vector3(finiteOr(a[0], 0), centerY, finiteOr(a[1], 0))
    const p1 = new THREE.Vector3(finiteOr(b[0], 0), centerY, finiteOr(b[1], 0))
    const segLen = p1.distanceTo(p0)
    if (!Number.isFinite(segLen) || segLen < 1e-4) continue
    addOrientedBar(root, p0, p1, widthM, depthM, beamMat)

    // Crisp face-mount HUS210-2 galvanized corner stirrup straps seated flush outside perpendicular header face
    const dir = p1.clone().sub(p0).divideScalar(segLen)
    const strapLen = Math.min(0.095, Math.max(0.03, segLen - widthM))
    const startOffset = segLen > widthM + 0.04 ? widthM * 0.5 : 0
    const strapCenter = p0.clone().addScaledVector(dir, startOffset + strapLen * 0.5)
    const perp = new THREE.Vector3(-dir.z, 0, dir.x)
    for (const sideSign of [-1, 1] as const) {
      const sidePlate = new THREE.Mesh(
        new THREE.BoxGeometry(0.005, hangerH, strapLen),
        pool.galvanizedZmax,
      )
      sidePlate.position
        .copy(strapCenter)
        .addScaledVector(perp, sideSign * (widthM * 0.5 + 0.0025))
      sidePlate.rotation.y = Math.atan2(dir.x, dir.z)
      sidePlate.castShadow = true
      root.add(sidePlate)
    }
    const bottomSeat = new THREE.Mesh(
      new THREE.BoxGeometry(widthM + 0.01, 0.006, strapLen),
      pool.galvanizedZmax,
    )
    bottomSeat.position.set(strapCenter.x, elevY - depthM - 0.003, strapCenter.z)
    bottomSeat.rotation.y = Math.atan2(dir.x, dir.z)
    root.add(bottomSeat)
  }

  // LSCZ adjustable stringer connectors & R302.11(3) firestop blocking along arrival header edge (clamped strictly inside opening)
  const count = Math.max(1, Math.min(8, Math.round(finiteOr(opts.stringerCount, 3))))
  const arrivalEdge = opts.arrivalEdge ?? 'maxZ'
  const spanX = Math.max(0.08, maxX - minX)
  const spanZ = Math.max(0.08, maxZ - minZ)

  if (arrivalEdge === 'maxZ' || arrivalEdge === 'minZ') {
    const edgeZ = arrivalEdge === 'maxZ' ? maxZ - 0.03 : minZ + 0.03
    const inwardSign = arrivalEdge === 'maxZ' ? -1 : 1
    const padX = Math.min(0.06, spanX * 0.2)
    for (let c = 0; c < count; c++) {
      const frac = count === 1 ? 0.5 : c / (count - 1)
      const sx = minX + padX + Math.max(0, spanX - padX * 2) * frac
      const lscz = new THREE.Mesh(
        new THREE.BoxGeometry(0.048, depthM * 0.72, 0.095),
        pool.galvanizedZmax,
      )
      lscz.position.set(sx, elevY - depthM * 0.62, edgeZ)
      lscz.castShadow = true
      root.add(lscz)
    }
    if (opts.firestopTopBottom !== false && spanX > 0.2) {
      const fs = new THREE.Mesh(
        new THREE.BoxGeometry(spanX - 0.06, 0.0381, Math.min(0.2, spanZ * 0.5)),
        pool.firestopLumber,
      )
      fs.position.set((minX + maxX) * 0.5, elevY - depthM + 0.025, edgeZ + inwardSign * Math.min(0.09, spanZ * 0.2))
      root.add(fs)
    }
  } else {
    const edgeX = arrivalEdge === 'maxX' ? maxX - 0.03 : minX + 0.03
    const inwardSign = arrivalEdge === 'maxX' ? -1 : 1
    const padZ = Math.min(0.06, spanZ * 0.2)
    for (let c = 0; c < count; c++) {
      const frac = count === 1 ? 0.5 : c / (count - 1)
      const sz = minZ + padZ + Math.max(0, spanZ - padZ * 2) * frac
      const lscz = new THREE.Mesh(
        new THREE.BoxGeometry(0.095, depthM * 0.72, 0.048),
        pool.galvanizedZmax,
      )
      lscz.position.set(edgeX, elevY - depthM * 0.62, sz)
      lscz.castShadow = true
      root.add(lscz)
    }
    if (opts.firestopTopBottom !== false && spanZ > 0.2) {
      const fs = new THREE.Mesh(
        new THREE.BoxGeometry(Math.min(0.2, spanX * 0.5), 0.0381, spanZ - 0.06),
        pool.firestopLumber,
      )
      fs.position.set(edgeX + inwardSign * Math.min(0.09, spanX * 0.2), elevY - depthM + 0.025, (minZ + maxZ) * 0.5)
      root.add(fs)
    }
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
    // Cutaway LVL header block + plumb-cut sloped 2x12 stringer heel seated cleanly inside pitch-matched hinged ZMAX LSCZ cradle
    const pitch = -0.52 // ~30 deg stair descent in +X
    const slopeTan = Math.tan(pitch)
    const strTopAt0 = 0.215
    const strBotAt0 = 0.042
    const strLenX = 0.21

    const headerStub = new THREE.Mesh(new THREE.BoxGeometry(0.089, 0.26, 0.22), pool.lvlLumber)
    headerStub.position.set(-0.046, 0.13, 0)

    const plateHeader = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.22, 0.096), pool.galvanizedZmax)
    plateHeader.position.set(0.001, 0.12, 0)

    // Plumb-cut 2x12 stringer heel resting flush against header plate & pitched cradle (zero clipping)
    const strShape = new THREE.Shape()
    strShape.moveTo(0.004, strBotAt0)
    strShape.lineTo(0.004, strTopAt0)
    strShape.lineTo(0.004 + strLenX, strTopAt0 + strLenX * slopeTan)
    strShape.lineTo(0.004 + strLenX, Math.max(0.006, strBotAt0 + strLenX * slopeTan + 0.085))
    strShape.lineTo(0.004 + strLenX * 0.65, strBotAt0 + strLenX * 0.65 * slopeTan)
    strShape.closePath()
    const strGeo = new THREE.ExtrudeGeometry(strShape, { depth: 0.0381, bevelEnabled: false })
    strGeo.translate(0, 0, -0.01905)
    strGeo.computeVertexNormals()
    const stringerStub = new THREE.Mesh(strGeo, pool.firestopLumber)

    // Hinged ZMAX bottom cradle plate offset strictly along outward pitch normal (zero penetration into stringer or header plate)
    const cradleLen = 0.135
    const halfSeat = 0.0025
    const startX = 0.0055
    const startY = strBotAt0 + (startX - 0.004) * slopeTan
    const cradleMidX = startX + (cradleLen * 0.5) * Math.cos(pitch) + halfSeat * Math.sin(pitch)
    const cradleMidY = startY + (cradleLen * 0.5) * Math.sin(pitch) - halfSeat * Math.cos(pitch)
    const heelSeat = new THREE.Mesh(new THREE.BoxGeometry(cradleLen, 0.005, 0.046), pool.galvanizedZmax)
    heelSeat.position.set(cradleMidX, cradleMidY, 0)
    heelSeat.rotation.z = pitch

    // Front (+Z) & rear (-Z) ZMAX side nailing tabs hugging the sloped stringer cheeks
    const tabShape = new THREE.Shape()
    tabShape.moveTo(0.003, strBotAt0 - 0.002)
    tabShape.lineTo(0.003, strTopAt0 - 0.045)
    tabShape.lineTo(0.118, strBotAt0 + 0.115 * slopeTan + 0.09)
    tabShape.lineTo(0.118, strBotAt0 + 0.115 * slopeTan - 0.002)
    tabShape.closePath()
    const tabGeo = new THREE.ExtrudeGeometry(tabShape, { depth: 0.004, bevelEnabled: false })
    tabGeo.computeVertexNormals()
    const tabFront = new THREE.Mesh(tabGeo, pool.galvanizedZmax)
    tabFront.position.z = 0.0195
    const tabBack = new THREE.Mesh(tabGeo, pool.galvanizedZmax)
    tabBack.position.z = -0.0235

    root.add(headerStub, plateHeader, stringerStub, heelSeat, tabFront, tabBack)
    // Header SDS screws (+Z and -Z flanges)
    for (const fz of [-0.032, 0.032] as const) {
      for (const fy of [0.055, 0.118, 0.182] as const) {
        const sdsH = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.008, 10), pool.stainless316)
        sdsH.rotation.z = Math.PI / 2
        sdsH.position.set(0.005, fy, fz)
        root.add(sdsH)
      }
    }
    // Symmetrical front (+Z) & rear (-Z) stringer-tab SDS screws seated on both galvanized cheeks
    for (const tabZ of [-0.0255, 0.0255] as const) {
      for (const [fx, fy] of [
        [0.032, 0.078],
        [0.072, 0.058],
        [0.052, 0.118],
      ] as const) {
        const sdsS = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.008, 10), pool.stainless316)
        sdsS.rotation.x = Math.PI / 2
        sdsS.position.set(fx, fy, tabZ)
        root.add(sdsS)
      }
    }
    return root
  }

  if (kind === 'hus210-2') {
    const trimmerStub = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.255, 0.089), pool.lvlLumber)
    trimmerStub.position.set(0, 0.1275, -0.092)
    const headerStub = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.23, 0.16), pool.lvlLumber)
    headerStub.position.set(0, 0.12, 0.035)
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.172, 0.235, 0.004), pool.galvanizedZmax)
    back.position.set(0, 0.12, -0.045)
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.094, 0.005, 0.095), pool.galvanizedZmax)
    seat.position.set(0, 0.003, 0)
    const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.225, 0.095), pool.galvanizedZmax)
    sideL.position.set(-0.046, 0.115, 0)
    const sideR = sideL.clone()
    sideR.position.x = 0.046
    root.add(trimmerStub, headerStub, back, seat, sideL, sideR)
    for (const sx of [-0.068, 0.068]) {
      for (const sy of [0.055, 0.12, 0.185]) {
        const nail = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.008, 8), pool.stainless316)
        nail.rotation.x = Math.PI / 2
        nail.position.set(sx, sy, -0.041)
        root.add(nail)
      }
    }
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
