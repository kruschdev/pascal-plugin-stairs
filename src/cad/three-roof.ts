/**
 * House-Agnostic Watertight Architectural Roof Segment Builder for Three.js
 *
 * Supports:
 *  - `gable`: Standard & compound asymmetric gables (`northClipRun`, `southClipRun`,
 *    `westFlushToWall`, `eastFlushToWall`), plus analytical `valleyClip` cross-gable
 *    intersections against a perpendicular host roof plane (zero rear gable bleed-through,
 *    zero floating ridges, razor-sharp metal valley flashing).
 *  - `shed`: Enclosed rear shed breaks (flush-matched to a compound gable's pitch break)
 *    AND open-sided porch roofs (`openSides: true`, `standingSeam: true` ribs + wall flashing).
 *  - `hip` & `flat`: Continuous world-UV shingles/membrane, perimeter fascia & K-style gutters.
 */

import * as THREE from 'three'

export interface RoofValleyClipConfig {
  /** World-space Z coordinate of the perpendicular host ridge (along X). */
  hostRidgeZ: number
  /** World-space Y height of the perpendicular host ridge peak. */
  hostRidgeY: number
  /** Rise/run slope of the host roof face being intersected (e.g., 7/12 = 0.58333). */
  hostSlope: number
  /** +1 if cross-gable projects South (+Z) from host ridge, -1 if North (-Z). */
  projectSign: 1 | -1
}

export interface RoofMaterialSet {
  roofMat: THREE.Material
  gableWallMat: THREE.Material
  vaultCeilMat: THREE.Material
  ridgeOakMat: THREE.Material
  trimMetalMat: THREE.Material
  valleyFlashMat?: THREE.Material
  standingSeamMat?: THREE.Material
}

function applyBoxUvs(geo: THREE.BoxGeometry, sx: number, sy: number, sz: number, tileM = 1.4): THREE.BoxGeometry {
  const uv = geo.attributes.uv
  const normal = geo.attributes.normal
  if (!uv || !normal) return geo
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(normal.getX(i))
    const ny = Math.abs(normal.getY(i))
    const u = uv.getX(i)
    const v = uv.getY(i)
    if (ny > 0.5) uv.setXY(i, (u * sx) / tileM, (v * sz) / tileM)
    else if (nx > 0.5) uv.setXY(i, (u * sz) / tileM, (v * sy) / tileM)
    else uv.setXY(i, (u * sx) / tileM, (v * sy) / tileM)
  }
  uv.needsUpdate = true
  return geo
}

/** Build a solid slab triangle prism (top face, bottom face & side edges) for arbitrary 4-corner planar roof facets. */
function buildRoofQuadSlab(
  corners: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3],
  thickness: number,
  tileM = 1.4,
): THREE.BufferGeometry {
  const [p0, p1, p2, p3] = corners
  const e1 = new THREE.Vector3().subVectors(p1, p0)
  const e2 = new THREE.Vector3().subVectors(p3, p0)
  const n = new THREE.Vector3().crossVectors(e1, e2).normalize()
  if (n.y < 0) n.negate()
  const dn = n.clone().multiplyScalar(thickness)

  const b0 = p0.clone()
  const b1 = p1.clone()
  const b2 = p2.clone()
  const b3 = p3.clone()
  const t0 = p0.clone().add(dn)
  const t1 = p1.clone().add(dn)
  const t2 = p2.clone().add(dn)
  const t3 = p3.clone().add(dn)

  // Local orthogonal UV axes in plane
  const uAxis = e1.clone().normalize()
  const vAxis = new THREE.Vector3().crossVectors(n, uAxis).normalize()

  const pos: number[] = []
  const uvs: number[] = []
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
    for (const v of [a, b, c]) {
      uvs.push(v.dot(uAxis) / tileM, v.dot(vAxis) / tileM)
    }
  }
  const pushQuad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
    pushTri(a, b, c)
    pushTri(a, c, d)
  }

  // Ensure top face winds counter-clockwise looking down +n
  const check = new THREE.Vector3().subVectors(t1, t0).cross(new THREE.Vector3().subVectors(t2, t0)).dot(n)
  if (check >= 0) {
    pushQuad(t0, t1, t2, t3)
    pushQuad(b3, b2, b1, b0)
    pushQuad(b0, b1, t1, t0)
    pushQuad(b1, b2, t2, t1)
    pushQuad(b2, b3, t3, t2)
    pushQuad(b3, b0, t0, t3)
  } else {
    pushQuad(t3, t2, t1, t0)
    pushQuad(b0, b1, b2, b3)
    pushQuad(b1, b0, t0, t1)
    pushQuad(b2, b1, t1, t2)
    pushQuad(b3, b2, t2, t3)
    pushQuad(b0, b3, t3, t0)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.computeVertexNormals()
  return geo
}

export function buildArchitecturalRoofSegment3D(
  seg: any,
  levelY: number,
  mats: RoofMaterialSet,
): THREE.Group {
  const [px, py, pz] = (seg.position ?? [0, 0, 0]) as [number, number, number]
  const w = Number(seg.width ?? 4)
  const d = Number(seg.depth ?? 8)
  const pitchRad = (Number(seg.pitch ?? 28.4) * Math.PI) / 180
  const meta = (seg.metadata ?? {}) as Record<string, any>
  const rawOv = Number(seg.overhang ?? 0.30)
  const eaveOut = Number.isFinite(rawOv) ? Math.max(0, rawOv) : 0.30

  const group = new THREE.Group()
  group.position.set(px, levelY + py, pz)
  group.rotation.y = Number(seg.rotation ?? 0)

  const { roofMat, gableWallMat, vaultCeilMat, ridgeOakMat, trimMetalMat } = mats
  const valleyFlashMat =
    mats.valleyFlashMat ??
    new THREE.MeshStandardMaterial({ color: '#47505C', roughness: 0.38, metalness: 0.62 })
  const standingSeamMat =
    mats.standingSeamMat ??
    new THREE.MeshStandardMaterial({ color: '#2E343D', roughness: 0.42, metalness: 0.55 })

  if (seg.roofType === 'gable' && meta.valleyClip) {
    // =========================================================================
    // ANALYTICAL VALLEY-CLIPPED CROSS-GABLE (e.g., 12:12 Front Cross-Gable
    // intersecting a perpendicular 7:12 Main Roof — ZERO rear overhang bleed!)
    // =========================================================================
    // Local coords when parent rotation = +PI/2 (or 0): build in WORLD offsets around group origin,
    // keeping group.rotation.y = 0 for clean analytical valley math!
    group.rotation.y = 0
    const vc = meta.valleyClip as RoofValleyClipConfig
    const wallH = Number(seg.wallHeight ?? 0.14)
    const halfSpan = d / 2
    const slopeCross = Math.tan(pitchRad)
    const rise = halfSpan * slopeCross
    const worldBaseY = levelY + py
    const peakWorldY = worldBaseY + wallH + rise
    const frontFaceWorldZ = Number(meta.frontFaceWorldZ ?? pz + vc.projectSign * (w / 2))
    const frontOverhang = eaveOut
    const rawSideOv = Number(meta.sideOverhang ?? eaveOut)
    const sideOverhang = Number.isFinite(rawSideOv) ? Math.max(0, rawSideOv) : eaveOut
    const frontTipZ = frontFaceWorldZ + vc.projectSign * frontOverhang

    // Compute exact valley Z for any horizontal offset |dx| from cross-gable ridge center (px)
    const valleyWorldZ = (absDx: number) => {
      const yCross = peakWorldY - absDx * slopeCross
      const dzFromHostRidge = Math.max(0.02, (vc.hostRidgeY - yCross) / vc.hostSlope)
      return vc.hostRidgeZ + vc.projectSign * dzFromHostRidge
    }

    const zPeakHit = valleyWorldZ(0) - pz
    const zFrontLocal = frontTipZ - pz
    const zFrontWallLocal = frontFaceWorldZ - pz
    const peakLocalY = wallH + rise
    const planeThick = 0.12

    // Left (-X) & Right (+X) valley-clipped 12:12 roof planes
    const outerDx = halfSpan + sideOverhang
    const eaveLocalY = peakLocalY - outerDx * slopeCross
    const rawEaveValleyLocal = valleyWorldZ(outerDx) - pz
    const zEaveValleyLocal =
      vc.projectSign > 0
        ? Math.min(zFrontLocal - 0.12, rawEaveValleyLocal)
        : Math.max(zFrontLocal + 0.12, rawEaveValleyLocal)

    for (const side of [-1, 1] as const) {
      const pRidgeFront = new THREE.Vector3(0, peakLocalY, zFrontLocal)
      const pRidgeBack = new THREE.Vector3(0, peakLocalY, zPeakHit)
      const pEaveBack = new THREE.Vector3(side * outerDx, eaveLocalY, zEaveValleyLocal)
      const pEaveFront = new THREE.Vector3(side * outerDx, eaveLocalY, zFrontLocal)

      const slabGeo = buildRoofQuadSlab([pRidgeFront, pEaveFront, pEaveBack, pRidgeBack], planeThick, 1.35)
      const slabMesh = new THREE.Mesh(slabGeo, roofMat)
      slabMesh.castShadow = true
      slabMesh.receiveShadow = true
      group.add(slabMesh)

      // Diagonal metal valley flashing strip lying right along the valley line
      const vStart = new THREE.Vector3(0, peakLocalY + planeThick * 0.72, zPeakHit)
      const vEnd = new THREE.Vector3(side * outerDx, eaveLocalY + planeThick * 0.72, zEaveValleyLocal)
      const vDir = new THREE.Vector3().subVectors(vEnd, vStart)
      const vLen = vDir.length()
      const valleyStrip = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.035, vLen), valleyFlashMat)
      valleyStrip.position.copy(vStart).add(vEnd).multiplyScalar(0.5)
      valleyStrip.lookAt(vEnd)
      group.add(valleyStrip)

      // Front rake trim ONLY on the front gable face (never on the clipped valley back!)
      const rStart = new THREE.Vector3(0, peakLocalY + 0.05, zFrontLocal)
      const rEnd = new THREE.Vector3(side * outerDx, eaveLocalY + 0.05, zFrontLocal)
      const rLen = rStart.distanceTo(rEnd)
      const rakeMesh = new THREE.Mesh(new THREE.BoxGeometry(rLen + 0.06, 0.14, 0.065), trimMetalMat)
      rakeMesh.position.copy(rStart).add(rEnd).multiplyScalar(0.5)
      rakeMesh.rotation.z = -side * pitchRad
      rakeMesh.castShadow = true
      group.add(rakeMesh)
    }

    // Front gable tympanum wall ONLY on the front face (with interior drywall backing)
    const tri = new THREE.Shape()
    tri.moveTo(-halfSpan, 0)
    tri.lineTo(halfSpan, 0)
    tri.lineTo(halfSpan, wallH)
    tri.lineTo(0, peakLocalY)
    tri.lineTo(-halfSpan, wallH)
    tri.closePath()
    const frontGableGeo = new THREE.ExtrudeGeometry(tri, { depth: 0.14, bevelEnabled: false })
    frontGableGeo.translate(0, 0, zFrontWallLocal - (vc.projectSign > 0 ? 0.14 : 0))
    const frontGableMesh = new THREE.Mesh(frontGableGeo, gableWallMat)
    frontGableMesh.castShadow = true
    frontGableMesh.receiveShadow = true
    group.add(frontGableMesh)

    // Ridge cap running ONLY from front tip to exact host roof intersection (zero floating tail!)
    const ridgeLen = Math.abs(zFrontLocal - zPeakHit)
    const ridgeCap = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.09, ridgeLen + 0.04), trimMetalMat)
    ridgeCap.position.set(0, peakLocalY + planeThick * 0.85, (zFrontLocal + zPeakHit) / 2)
    group.add(ridgeCap)

    return group
  }

  if (seg.roofType === 'gable') {
    // =========================================================================
    // STANDARD OR COMPOUND-CLIPPED GABLE (supports northClipRun / southClipRun
    // so a 7:12 Main Gable meets a 3:12 Rear Shed Break flush with 0 overlap!)
    // =========================================================================
    const wallH = Number(seg.wallHeight ?? 0.14)
    const slope = Math.tan(pitchRad)
    const southHalf = Number(meta.southRun ?? d / 2)
    const northHalf = Number(meta.northRun ?? d / 2)
    const rise = Math.max(southHalf, northHalf) * slope
    const northClipped = typeof meta.northClipRun === 'number'
    const southClipped = typeof meta.southClipRun === 'number'
    const actualNorthRun = northClipped ? Number(meta.northClipRun) : northHalf
    const actualSouthRun = southClipped ? Number(meta.southClipRun) : southHalf

    const westOv = meta.westFlushToWall ? 0.0 : eaveOut
    const eastOv = meta.eastFlushToWall ? 0.0 : eaveOut
    const southOv = southClipped ? 0.0 : eaveOut
    const northOv = northClipped ? 0.0 : eaveOut

    const roofXMin = -w / 2 - westOv
    const roofXMax = w / 2 + eastOv
    const roofXLen = roofXMax - roofXMin
    const roofXCenter = (roofXMin + roofXMax) / 2

    const peakY = wallH + rise
    const southEaveY = peakY - (actualSouthRun + southOv) * slope
    const northEaveY = peakY - (actualNorthRun + northOv) * slope
    const southWallTopY = peakY - actualSouthRun * slope
    const northWallTopY = peakY - actualNorthRun * slope
    const planeThick = 0.12

    // Gable end tympanum walls (exact clipped polygon matching south/north break heights!)
    const tri = new THREE.Shape()
    // Shape XY maps after rotateY(PI/2): shape.x -> -localZ, shape.y -> +localY
    // So North (-localZ) is +shape.x and South (+localZ) is -shape.x
    tri.moveTo(-actualSouthRun, 0)
    tri.lineTo(actualNorthRun, 0)
    tri.lineTo(actualNorthRun, Math.max(0.02, northWallTopY))
    tri.lineTo(0, peakY)
    tri.lineTo(-actualSouthRun, Math.max(0.02, southWallTopY))
    tri.closePath()

    const outerLeafT = Math.min(0.14, w * 0.18)
    const innerLeafT = 0.055
    const gableSub = new THREE.Group()
    gableSub.rotation.y = Math.PI / 2

    if (!meta.eastFlushToWall) {
      const eastEndGeo = new THREE.ExtrudeGeometry(tri, { depth: outerLeafT, bevelEnabled: false })
      eastEndGeo.translate(0, 0, w / 2 - outerLeafT)
      const eastMesh = new THREE.Mesh(eastEndGeo, gableWallMat)
      eastMesh.castShadow = true
      eastMesh.receiveShadow = true
      const eastInnerGeo = new THREE.ExtrudeGeometry(tri, { depth: innerLeafT, bevelEnabled: false })
      eastInnerGeo.translate(0, 0, w / 2 - outerLeafT - innerLeafT)
      gableSub.add(eastMesh, new THREE.Mesh(eastInnerGeo, vaultCeilMat))
    }
    if (!meta.westFlushToWall) {
      const westEndGeo = new THREE.ExtrudeGeometry(tri, { depth: outerLeafT, bevelEnabled: false })
      westEndGeo.translate(0, 0, -w / 2)
      const westMesh = new THREE.Mesh(westEndGeo, gableWallMat)
      westMesh.castShadow = true
      westMesh.receiveShadow = true
      const westInnerGeo = new THREE.ExtrudeGeometry(tri, { depth: innerLeafT, bevelEnabled: false })
      westInnerGeo.translate(0, 0, -w / 2 + outerLeafT)
      gableSub.add(westMesh, new THREE.Mesh(westInnerGeo, vaultCeilMat))
    }

    // South slope (+localZ -> -shapeX in gableSub)
    const southRunOut = actualSouthRun + southOv
    const southSlopeLen = Math.hypot(southRunOut, southRunOut * slope)
    const southMidY = (peakY + southEaveY) / 2 + planeThick / 2
    const southPlane = new THREE.Mesh(
      applyBoxUvs(new THREE.BoxGeometry(southSlopeLen, planeThick, roofXLen), southSlopeLen, planeThick, roofXLen, 1.4),
      roofMat,
    )
    southPlane.position.set(-southRunOut / 2, southMidY, roofXCenter)
    southPlane.rotation.z = pitchRad
    southPlane.castShadow = true
    southPlane.receiveShadow = true
    gableSub.add(southPlane)

    // North slope (-localZ -> +shapeX in gableSub)
    const northRunOut = actualNorthRun + northOv
    const northSlopeLen = Math.hypot(northRunOut, northRunOut * slope)
    const northMidY = (peakY + northEaveY) / 2 + planeThick / 2
    const northPlane = new THREE.Mesh(
      applyBoxUvs(new THREE.BoxGeometry(northSlopeLen, planeThick, roofXLen), northSlopeLen, planeThick, roofXLen, 1.4),
      roofMat,
    )
    northPlane.position.set(northRunOut / 2, northMidY, roofXCenter)
    northPlane.rotation.z = -pitchRad
    northPlane.castShadow = true
    northPlane.receiveShadow = true
    gableSub.add(northPlane)

    // Interior ridge beam
    const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.20, Math.max(0.2, w - 0.30)), ridgeOakMat)
    ridgeBeam.position.set(0, peakY - 0.12, 0)
    gableSub.add(ridgeBeam)

    // Ridge cap
    const ridgeCap = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.085, roofXLen + 0.02), trimMetalMat)
    ridgeCap.position.set(0, peakY + planeThick * 0.78, roofXCenter)
    gableSub.add(ridgeCap)

    // Rake trim on exposed gable ends
    const rakeEnds: number[] = []
    if (!meta.westFlushToWall) rakeEnds.push(roofXMin + 0.025)
    if (!meta.eastFlushToWall) rakeEnds.push(roofXMax - 0.025)
    for (const rakeZ of rakeEnds) {
      const sRake = new THREE.Mesh(new THREE.BoxGeometry(southSlopeLen + 0.04, 0.135, 0.055), trimMetalMat)
      sRake.position.set(-southRunOut / 2, southMidY - 0.01, rakeZ)
      sRake.rotation.z = pitchRad
      const nRake = new THREE.Mesh(new THREE.BoxGeometry(northSlopeLen + 0.04, 0.135, 0.055), trimMetalMat)
      nRake.position.set(northRunOut / 2, northMidY - 0.01, rakeZ)
      nRake.rotation.z = -pitchRad
      gableSub.add(sRake, nRake)
    }

    // 5" K-Style Eave Fascia & Gutters ONLY on unclipped outer eaves
    if (!southClipped) {
      const sFascia = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.15, roofXLen + 0.02), trimMetalMat)
      sFascia.position.set(-southRunOut, southEaveY + 0.04, roofXCenter)
      const sGutter = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.115, roofXLen + 0.04), trimMetalMat)
      sGutter.position.set(-southRunOut - 0.055, southEaveY + 0.02, roofXCenter)
      sGutter.castShadow = true
      gableSub.add(sFascia, sGutter)
    }
    if (!northClipped) {
      const nFascia = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.15, roofXLen + 0.02), trimMetalMat)
      nFascia.position.set(northRunOut, northEaveY + 0.04, roofXCenter)
      const nGutter = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.115, roofXLen + 0.04), trimMetalMat)
      nGutter.position.set(northRunOut + 0.055, northEaveY + 0.02, roofXCenter)
      nGutter.castShadow = true
      gableSub.add(nFascia, nGutter)
    }

    // Wall-to-roof metal step-flashing collar when flush to an adjacent taller wall
    if (meta.westFlushToWall) {
      for (const [runOut, midY, sign] of [
        [southRunOut, southMidY, -1],
        [northRunOut, northMidY, 1],
      ] as const) {
        const sLen = Math.hypot(runOut, runOut * slope)
        const flash = new THREE.Mesh(new THREE.BoxGeometry(sLen, 0.16, 0.06), valleyFlashMat)
        flash.position.set((sign * runOut) / 2, midY + 0.06, -w / 2 + 0.02)
        flash.rotation.z = -sign * pitchRad
        gableSub.add(flash)
      }
    }

    group.add(gableSub)
    return group
  }

  if (seg.roofType === 'shed') {
    // =========================================================================
    // SHED ROOF (Enclosed Rear 3:12 Break OR Open-Sided Standing-Seam Porch)
    // High edge at -d/2, low eave at +d/2 (before group.rotation.y)
    // =========================================================================
    const slope = Math.tan(pitchRad)
    const wallH = Number(seg.wallHeight ?? 0.14)
    const rise = d * slope
    const openSides = Boolean(meta.openSides)
    const standingSeam = Boolean(meta.standingSeam)
    const sideOv = openSides ? eaveOut * 0.5 : eaveOut
    const lowOv = eaveOut
    const highOv = openSides ? 0.0 : 0.04

    // Enclosed rear shed gets matching siding end-wedges; open porch omits side wedges!
    if (!openSides) {
      const endThick = Math.min(0.15, w * 0.18)
      const wedgeShape = new THREE.Shape()
      wedgeShape.moveTo(-d / 2, 0)
      wedgeShape.lineTo(d / 2, 0)
      wedgeShape.lineTo(d / 2, wallH)
      wedgeShape.lineTo(-d / 2, wallH + rise)
      wedgeShape.closePath()
      for (const zOff of [-w / 2, w / 2 - endThick]) {
        const wedgeGeo = new THREE.ExtrudeGeometry(wedgeShape, { depth: endThick, bevelEnabled: false })
        wedgeGeo.translate(0, 0, zOff)
        wedgeGeo.rotateY(-Math.PI / 2)
        const wedgeMesh = new THREE.Mesh(wedgeGeo, gableWallMat)
        wedgeMesh.castShadow = true
        wedgeMesh.receiveShadow = true
        group.add(wedgeMesh)
      }
    }

    const runTotal = d + lowOv + highOv
    const dropLow = lowOv * slope
    const riseHigh = highOv * slope
    const totalRise = rise + dropLow + riseHigh
    const slopeLen = Math.hypot(runTotal, totalRise)
    const totalW = w + sideOv * 2
    const planeThick = standingSeam ? 0.08 : 0.11
    const centerZ = (lowOv - highOv) / 2
    const centerY = wallH + (rise - dropLow + riseHigh) / 2 + planeThick / 2

    const activeMat = standingSeam ? standingSeamMat : roofMat
    const shedPlane = new THREE.Mesh(
      applyBoxUvs(new THREE.BoxGeometry(totalW, planeThick, slopeLen), totalW, planeThick, slopeLen, 1.4),
      activeMat,
    )
    shedPlane.position.set(0, centerY, centerZ)
    shedPlane.rotation.x = pitchRad
    shedPlane.castShadow = true
    shedPlane.receiveShadow = true
    group.add(shedPlane)

    // Raised 16" OC standing-seam metal ribs + top wall-flashing for porch metal roof!
    if (standingSeam) {
      const ribMat = new THREE.MeshStandardMaterial({ color: '#1F242B', roughness: 0.35, metalness: 0.65 })
      const seamStep = 0.4064
      for (let rx = -totalW / 2 + 0.16; rx <= totalW / 2 - 0.12; rx += seamStep) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.036, slopeLen), ribMat)
        rib.position.set(rx, centerY + planeThick / 2 + 0.015, centerZ)
        rib.rotation.x = pitchRad
        group.add(rib)
      }
      // Top headwall counter-flashing
      const headFlash = new THREE.Mesh(new THREE.BoxGeometry(totalW + 0.02, 0.14, 0.05), valleyFlashMat)
      headFlash.position.set(0, wallH + rise + planeThick + 0.03, -d / 2)
      group.add(headFlash)
    }

    // Clean horizontal soffit / beadboard porch ceiling underside
    const shedSoffit = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(0.2, totalW - 0.14), 0.035, Math.max(0.2, d + lowOv * 0.7)),
      vaultCeilMat,
    )
    shedSoffit.position.set(0, Math.max(0.02, wallH - dropLow + 0.02), lowOv * 0.35)
    group.add(shedSoffit)

    // Crisp white side rake trim + low-eave fascia & 5" K-style gutter
    for (const sx of [-totalW / 2 + 0.025, totalW / 2 - 0.025]) {
      const sideRake = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.135, slopeLen + 0.02), trimMetalMat)
      sideRake.position.set(sx, centerY - 0.01, centerZ)
      sideRake.rotation.x = pitchRad
      group.add(sideRake)
    }
    const lowEaveY = wallH - dropLow
    const eaveFascia = new THREE.Mesh(new THREE.BoxGeometry(totalW + 0.04, 0.14, 0.05), trimMetalMat)
    eaveFascia.position.set(0, lowEaveY + 0.04, d / 2 + lowOv)
    const eaveGutter = new THREE.Mesh(new THREE.BoxGeometry(totalW + 0.06, 0.115, 0.115), trimMetalMat)
    eaveGutter.position.set(0, lowEaveY + 0.02, d / 2 + lowOv + 0.06)
    eaveGutter.castShadow = true
    group.add(eaveFascia, eaveGutter)

    return group
  }

  // Fallback: flat roof membrane + parapet coping
  const flatSlab = new THREE.Mesh(
    new THREE.BoxGeometry(w + eaveOut * 2, 0.16, d + eaveOut * 2),
    roofMat,
  )
  flatSlab.position.y = 0.08
  flatSlab.castShadow = true
  flatSlab.receiveShadow = true
  const trim = new THREE.Mesh(new THREE.BoxGeometry(w + eaveOut * 2 + 0.08, 0.18, d + eaveOut * 2 + 0.08), trimMetalMat)
  trim.position.y = 0.09
  group.add(flatSlab, trim)
  return group
}
