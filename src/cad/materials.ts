/**
 * Clean-room procedural Three.js PBR material pool for `@kruschdev/pascal-plugin-stairs/cad`.
 *
 * Headless `.glb` safe (`INV-STR-01`):
 * - Uses native PBR hex colors in headless Node/Bun so `THREE.GLTFExporter` exports
 *   all 24 binary `.glb` models without requiring a browser `<canvas>` / `OffscreenCanvas`.
 * - Enhances live browser WebGL sessions with procedural `64x64` RGBA `THREE.DataTexture`
 *   wood-grain, mineral, and brushed-metal micro-detail when `document` is available.
 */

import * as THREE from 'three'
import { TREAD_SPECIES_CATALOG, type StairTreadSpecies } from '../irc/tables'

const TEX_SIZE = 64

function hasBrowserCanvas(): boolean {
  return typeof globalThis !== 'undefined' && 'document' in globalThis && Boolean((globalThis as Record<string, unknown>).document)
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, '')
  if (clean.length !== 6) return [184, 148, 104]
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return [184, 148, 104]
  }
  return [r, g, b]
}

function clampByte(v: number): number {
  if (!Number.isFinite(v)) return 128
  return Math.max(0, Math.min(255, Math.round(v)))
}

function hash2d(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123
  return n - Math.floor(n)
}

function createWoodGrainDataTexture(
  baseHex: string,
  grainContrast: number,
  seed: number,
): THREE.DataTexture {
  const [br, bg, bb] = parseHexRgb(baseHex)
  const data = new Uint8Array(TEX_SIZE * TEX_SIZE * 4)

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE
      const v = y / TEX_SIZE
      const wobble = Math.sin(u * Math.PI * 2) * 0.18 + (hash2d(x, y, seed) - 0.5) * 0.08
      const ring = Math.sin((v * 14.0 + wobble * 4.0) * Math.PI * 2)
      const fine = (hash2d(x * 2, y, seed + 11) - 0.5) * 0.35
      const delta = (ring * 0.65 + fine) * grainContrast
      const idx = (y * TEX_SIZE + x) * 4
      data[idx] = clampByte(br + delta)
      data[idx + 1] = clampByte(bg + delta * 0.86)
      data[idx + 2] = clampByte(bb + delta * 0.72)
      data[idx + 3] = 255
    }
  }

  const tex = new THREE.DataTexture(data, TEX_SIZE, TEX_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}

function createMineralDataTexture(
  baseHex: string,
  speckleAmplitude: number,
  seed: number,
): THREE.DataTexture {
  const [br, bg, bb] = parseHexRgb(baseHex)
  const data = new Uint8Array(TEX_SIZE * TEX_SIZE * 4)

  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const n1 = hash2d(x, y, seed) - 0.5
      const n2 = hash2d(Math.floor(x / 2), Math.floor(y / 2), seed + 29) - 0.5
      const delta = (n1 * 0.6 + n2 * 0.4) * speckleAmplitude
      const idx = (y * TEX_SIZE + x) * 4
      data[idx] = clampByte(br + delta)
      data[idx + 1] = clampByte(bg + delta)
      data[idx + 2] = clampByte(bb + delta)
      data[idx + 3] = 255
    }
  }

  const tex = new THREE.DataTexture(data, TEX_SIZE, TEX_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}

const SPECIES_SEED: Readonly<
  Record<StairTreadSpecies, { seed: number; contrast: number; roughness: number }>
> = {
  'white-oak': { seed: 101, contrast: 14, roughness: 0.52 },
  'red-oak': { seed: 102, contrast: 18, roughness: 0.56 },
  walnut: { seed: 103, contrast: 15, roughness: 0.46 },
  'hard-maple': { seed: 104, contrast: 9, roughness: 0.44 },
  'douglas-fir': { seed: 105, contrast: 20, roughness: 0.68 },
  concrete: { seed: 106, contrast: 16, roughness: 0.82 },
}

export function getTreadMaterialForSpecies(species: StairTreadSpecies): THREE.MeshStandardMaterial {
  const key: StairTreadSpecies = Object.prototype.hasOwnProperty.call(TREAD_SPECIES_CATALOG, species)
    ? species
    : 'white-oak'
  const spec = TREAD_SPECIES_CATALOG[key]
  const meta = SPECIES_SEED[key]
  const useMap = hasBrowserCanvas()

  if (key === 'concrete') {
    return new THREE.MeshStandardMaterial({
      name: `stairs-tread-${key}`,
      color: useMap ? '#ffffff' : spec.hexColor,
      map: useMap ? createMineralDataTexture(spec.hexColor, meta.contrast, meta.seed) : null,
      roughness: meta.roughness,
      metalness: 0.03,
    })
  }

  return new THREE.MeshStandardMaterial({
    name: `stairs-tread-${key}`,
    color: useMap ? '#ffffff' : spec.hexColor,
    map: useMap ? createWoodGrainDataTexture(spec.hexColor, meta.contrast, meta.seed) : null,
    roughness: meta.roughness,
    metalness: 0.02,
  })
}

export interface StairsMaterialPool {
  treads: Record<StairTreadSpecies, THREE.MeshStandardMaterial>
  paintedRiser: THREE.MeshStandardMaterial
  gypsumSoffit: THREE.MeshStandardMaterial
  gypsumTypeXSoffit: THREE.MeshStandardMaterial
  powderCoatedSteel: THREE.MeshStandardMaterial
  stainless316: THREE.MeshStandardMaterial
  galvanizedZmax: THREE.MeshStandardMaterial
  lvlLumber: THREE.MeshStandardMaterial
  firestopLumber: THREE.MeshStandardMaterial
  anodizedAluminum: THREE.MeshStandardMaterial
  castBronze: THREE.MeshStandardMaterial
  laminatedGlass: THREE.MeshStandardMaterial
}

export function createStairsMaterialPool(): StairsMaterialPool {
  const useMap = hasBrowserCanvas()
  const treads: Record<StairTreadSpecies, THREE.MeshStandardMaterial> = {
    'white-oak': getTreadMaterialForSpecies('white-oak'),
    'red-oak': getTreadMaterialForSpecies('red-oak'),
    walnut: getTreadMaterialForSpecies('walnut'),
    'hard-maple': getTreadMaterialForSpecies('hard-maple'),
    'douglas-fir': getTreadMaterialForSpecies('douglas-fir'),
    concrete: getTreadMaterialForSpecies('concrete'),
  }

  return {
    treads,
    paintedRiser: new THREE.MeshStandardMaterial({
      name: 'stairs-painted-riser',
      color: useMap ? '#ffffff' : '#f7f5f0',
      map: useMap ? createMineralDataTexture('#f7f5f0', 4, 201) : null,
      roughness: 0.76,
      metalness: 0.01,
    }),
    gypsumSoffit: new THREE.MeshStandardMaterial({
      name: 'stairs-gypsum-soffit',
      color: useMap ? '#ffffff' : '#efede7',
      map: useMap ? createMineralDataTexture('#efede7', 6, 202) : null,
      roughness: 0.88,
      metalness: 0.01,
    }),
    gypsumTypeXSoffit: new THREE.MeshStandardMaterial({
      name: 'stairs-gypsum-typex-soffit',
      color: useMap ? '#ffffff' : '#eae6df',
      map: useMap ? createMineralDataTexture('#eae6df', 7, 203) : null,
      roughness: 0.86,
      metalness: 0.01,
    }),
    powderCoatedSteel: new THREE.MeshStandardMaterial({
      name: 'stairs-powder-coated-steel',
      color: useMap ? '#ffffff' : '#272b30',
      map: useMap ? createMineralDataTexture('#272b30', 6, 204) : null,
      roughness: 0.38,
      metalness: 0.62,
    }),
    stainless316: new THREE.MeshStandardMaterial({
      name: 'stairs-stainless-316',
      color: '#cfd6dd',
      roughness: 0.24,
      metalness: 0.88,
    }),
    galvanizedZmax: new THREE.MeshStandardMaterial({
      name: 'stairs-galvanized-zmax',
      color: '#b6bec6',
      roughness: 0.34,
      metalness: 0.82,
    }),
    lvlLumber: new THREE.MeshStandardMaterial({
      name: 'stairs-lvl-lumber',
      color: useMap ? '#ffffff' : '#cfa46b',
      map: useMap ? createWoodGrainDataTexture('#cfa46b', 16, 207) : null,
      roughness: 0.62,
      metalness: 0.02,
    }),
    firestopLumber: new THREE.MeshStandardMaterial({
      name: 'stairs-firestop-lumber',
      color: useMap ? '#ffffff' : '#d9b382',
      map: useMap ? createWoodGrainDataTexture('#d9b382', 13, 208) : null,
      roughness: 0.68,
      metalness: 0.01,
    }),
    anodizedAluminum: new THREE.MeshStandardMaterial({
      name: 'stairs-anodized-aluminum',
      color: '#9aa3ad',
      roughness: 0.32,
      metalness: 0.78,
    }),
    castBronze: new THREE.MeshStandardMaterial({
      name: 'stairs-cast-bronze',
      color: '#594636',
      roughness: 0.36,
      metalness: 0.74,
    }),
    laminatedGlass: new THREE.MeshStandardMaterial({
      name: 'stairs-laminated-low-iron-glass',
      color: '#dff2f5',
      transparent: true,
      opacity: 0.36,
      roughness: 0.08,
      metalness: 0.05,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  }
}
