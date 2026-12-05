/**
 * Pure IRC 2021/2024 (`R311.7`, `R312.1`, `R302.7`, `R302.11(3)`, `R502.10`),
 * AWC DCA 6, and IBC 2024 (`1011`, `1015`) stair engineering tables, enums,
 * stringer throat & span limits, and CSI MasterFormat Div 03/05/06/09 SKU pricing.
 *
 * Framework-free (`INV-STR-01`): zero React, Three.js, `@pascal-app/*`, `node:*`, or `bun:*` imports.
 */

export const STAIRS_PLUGIN_ID = 'krusch:stairs' as const
export const STAIRS_SCHEDULE_VIEW_ID = 'krusch:stairs:schedule' as const

export const INCH_M = 0.0254
export const FOOT_M = 0.3048
export const METERS_TO_FEET = 1 / FOOT_M
export const METERS_TO_INCHES = 1 / INCH_M
export const SQM_TO_SQFT = 10.763910416709722

export type Vec2 = [number, number]
export type Vec3 = [number, number, number]

export type SceneNodeLike = Record<string, unknown> & {
  id: string
  type: string
  name?: string
  parentId?: string | null
  levelId?: string | null
  visible?: boolean
  children?: string[]
}

export const STAIR_ARCHETYPES = ['straight', 'l-turn', 'u-turn', 'winder'] as const
export type StairArchetype = (typeof STAIR_ARCHETYPES)[number]

export const STAIR_CONSTRUCTION_STYLES = [
  'oak-stringer',
  'housed-box-oak',
  'mono-steel',
  'floating-cantilever',
  'poured-concrete',
  'pt-exterior-deck',
] as const
export type StairConstructionStyle = (typeof STAIR_CONSTRUCTION_STYLES)[number]

export const STAIR_GUARD_STYLES = [
  'square-picket',
  'turned-baluster',
  'stainless-cable',
  'frameless-glass',
  'flat-bar-modern',
  'craftsman-panel',
] as const
export type StairGuardStyle = (typeof STAIR_GUARD_STYLES)[number]

export const STAIR_TREAD_SPECIES = [
  'white-oak',
  'red-oak',
  'walnut',
  'hard-maple',
  'douglas-fir',
  'concrete',
] as const
export type StairTreadSpecies = (typeof STAIR_TREAD_SPECIES)[number]

export const STAIR_STRINGER_STOCKS = [
  '2x12',
  '2x10',
  'lvl-1.75x11.875',
  'mc12x10.6',
  'hss-6x4x0.25',
] as const
export type StairStringerStock = (typeof STAIR_STRINGER_STOCKS)[number]

export const UNDER_STAIR_SOFFIT_KINDS = [
  'half-inch-gypsum',
  'type-x-gypsum',
  'exposed-finished',
  'none',
] as const
export type UnderStairSoffitKind = (typeof UNDER_STAIR_SOFFIT_KINDS)[number]

export const STAIR_CODE_EDITIONS = ['IRC-2024', 'IBC-2024'] as const
export type StairCodeEdition = (typeof STAIR_CODE_EDITIONS)[number]

export const RAIL_SIDE_MODES = ['left', 'right', 'both', 'none'] as const
export type RailSideMode = (typeof RAIL_SIDE_MODES)[number]

export type CodeEditionLimits = {
  readonly codeEdition: StairCodeEdition
  /** Max riser height: IRC R311.7.5.1 = 7.75" (196.85mm); IBC 1011.5.2 = 7.00" (177.8mm) */
  readonly maxRiserM: number
  /** Min riser height: IRC = 4.00" (101.6mm); IBC 1011.5.2 = 4.00" (101.6mm) */
  readonly minRiserM: number
  /** Max riser height variance across flight: 3/8" (9.525mm) */
  readonly maxRiserVarianceM: number
  /** Min tread depth (going): IRC R311.7.5.2 = 10.0" (254mm); IBC 1011.5.2 = 11.0" (279.4mm) */
  readonly minTreadM: number
  /** Min winder tread depth at walk line (12" from narrow side): 10.0" / 11.0" */
  readonly minWinderWalkLineTreadM: number
  /** Min winder tread depth at narrow point: IRC R311.7.5.2.1 = 6.0" (152.4mm); IBC = 10.0" */
  readonly minWinderNarrowTreadM: number
  /** Min clear width: IRC R311.7.1 = 36.0" (914.4mm); IBC 1011.2 = 44.0" (1117.6mm) */
  readonly minWidthM: number
  /** Min landing length in travel direction: IRC R311.7.6 = 36.0"; IBC 1011.6 = 44.0" */
  readonly minLandingM: number
  /** Min vertical headroom clearance: IRC R311.7.2 / IBC 1011.3 = 6'-8" (80" = 2.032m) */
  readonly minHeadroomM: number
  /** Max vertical rise of a single flight between landings: IRC R311.7.3 = 151" (3.8354m); IBC 1011.8 = 144" (3.6576m) */
  readonly maxFlightRiseM: number
  /** Min guard height on open sides > 30" drop: IRC R312.1.2 = 36" (34" on stair slope); IBC 1015.3 = 42" (1.0668m) */
  readonly minGuardHeightM: number
  /** Handrail height range above tread nosings: IRC R311.7.8.1 / IBC 1014.2 = 34"–38" (0.8636m–0.9652m) */
  readonly minHandrailHeightM: number
  readonly maxHandrailHeightM: number
  /** Max clear guard opening sphere diameter: 4.0" (101.6mm) */
  readonly maxGuardOpeningM: number
  /** Min risers requiring a graspable handrail: IRC R311.7.8 = 4; IBC 1011.11 = 2 */
  readonly handrailMinRisers: number
  /** Max acceptable top arrival elevation delta against destination level (3.5 cm) */
  readonly maxArrivalElevationDeltaM: number
  /** Min notched wood stringer effective throat depth (AWC DCA 6 / IRC): 5.0" (127mm) */
  readonly minCutStringerThroatIn: number
}

export const IRC_2024_STAIR_LIMITS: CodeEditionLimits = Object.freeze({
  codeEdition: 'IRC-2024',
  maxRiserM: 7.75 * INCH_M,
  minRiserM: 4.0 * INCH_M,
  maxRiserVarianceM: 0.375 * INCH_M,
  minTreadM: 10.0 * INCH_M,
  minWinderWalkLineTreadM: 10.0 * INCH_M,
  minWinderNarrowTreadM: 6.0 * INCH_M,
  minWidthM: 36.0 * INCH_M,
  minLandingM: 36.0 * INCH_M,
  minHeadroomM: 80.0 * INCH_M,
  maxFlightRiseM: 151.0 * INCH_M,
  minGuardHeightM: 36.0 * INCH_M,
  minHandrailHeightM: 34.0 * INCH_M,
  maxHandrailHeightM: 38.0 * INCH_M,
  maxGuardOpeningM: 4.0 * INCH_M,
  handrailMinRisers: 4,
  maxArrivalElevationDeltaM: 0.035,
  minCutStringerThroatIn: 5.0,
})

export const IBC_2024_STAIR_LIMITS: CodeEditionLimits = Object.freeze({
  codeEdition: 'IBC-2024',
  maxRiserM: 7.0 * INCH_M,
  minRiserM: 4.0 * INCH_M,
  maxRiserVarianceM: 0.375 * INCH_M,
  minTreadM: 11.0 * INCH_M,
  minWinderWalkLineTreadM: 11.0 * INCH_M,
  minWinderNarrowTreadM: 10.0 * INCH_M,
  minWidthM: 44.0 * INCH_M,
  minLandingM: 44.0 * INCH_M,
  minHeadroomM: 80.0 * INCH_M,
  maxFlightRiseM: 144.0 * INCH_M,
  minGuardHeightM: 42.0 * INCH_M,
  minHandrailHeightM: 34.0 * INCH_M,
  maxHandrailHeightM: 38.0 * INCH_M,
  maxGuardOpeningM: 4.0 * INCH_M,
  handrailMinRisers: 2,
  maxArrivalElevationDeltaM: 0.035,
  minCutStringerThroatIn: 5.0,
})

/** Default IRC limits constant matching `@kruschdev/pascal-stair-engine` export parity. */
export const IRC_STAIR_LIMITS = IRC_2024_STAIR_LIMITS

export function getStairCodeLimits(edition?: StairCodeEdition | string): CodeEditionLimits {
  return edition === 'IBC-2024' ? IBC_2024_STAIR_LIMITS : IRC_2024_STAIR_LIMITS
}

export type StringerStockSpec = {
  readonly stock: StairStringerStock
  readonly label: string
  readonly materialFamily: 'dimensional-wood' | 'engineered-lvl' | 'structural-steel'
  readonly widthIn: number
  readonly depthIn: number
  readonly maxSpacingIn: number
  readonly maxUnsupportedHorizontalSpanFt: number
  readonly isNotchedCutDefault: boolean
  readonly sku: string
  readonly csiMasterFormat: string
  readonly unitCostPerLfUsd: number
}

export const STRINGER_STOCK_CATALOG: Readonly<Record<StairStringerStock, StringerStockSpec>> = Object.freeze({
  '2x12': {
    stock: '2x12',
    label: '2x12 DF-L #1 Cut Stair Carriage',
    materialFamily: 'dimensional-wood',
    widthIn: 1.5,
    depthIn: 11.25,
    maxSpacingIn: 16,
    maxUnsupportedHorizontalSpanFt: 13.25,
    isNotchedCutDefault: true,
    sku: 'STR-CARR-2X12-DFL1',
    csiMasterFormat: '06 43 13',
    unitCostPerLfUsd: 4.85,
  },
  '2x10': {
    stock: '2x10',
    label: '2x10 DF-L #1 Short-Run Stair Carriage',
    materialFamily: 'dimensional-wood',
    widthIn: 1.5,
    depthIn: 9.25,
    maxSpacingIn: 16,
    maxUnsupportedHorizontalSpanFt: 8.0,
    isNotchedCutDefault: true,
    sku: 'STR-CARR-2X10-DFL1',
    csiMasterFormat: '06 43 13',
    unitCostPerLfUsd: 3.65,
  },
  'lvl-1.75x11.875': {
    stock: 'lvl-1.75x11.875',
    label: '1-3/4" x 11-7/8" 2.0E LVL Engineered Stringer',
    materialFamily: 'engineered-lvl',
    widthIn: 1.75,
    depthIn: 11.875,
    maxSpacingIn: 18,
    maxUnsupportedHorizontalSpanFt: 16.5,
    isNotchedCutDefault: false,
    sku: 'STR-CARR-LVL-1188',
    csiMasterFormat: '06 43 13',
    unitCostPerLfUsd: 9.4,
  },
  'mc12x10.6': {
    stock: 'mc12x10.6',
    label: 'A36 MC12x10.6 Powder-Coated Channel Stringer',
    materialFamily: 'structural-steel',
    widthIn: 1.5,
    depthIn: 12.0,
    maxSpacingIn: 48,
    maxUnsupportedHorizontalSpanFt: 22.0,
    isNotchedCutDefault: false,
    sku: 'STR-STEEL-MC12X106',
    csiMasterFormat: '05 51 00',
    unitCostPerLfUsd: 42.0,
  },
  'hss-6x4x0.25': {
    stock: 'hss-6x4x0.25',
    label: 'A500 Gr.C HSS 6x4x1/4 Mono-Spine & Welded Tread Saddles',
    materialFamily: 'structural-steel',
    widthIn: 4.0,
    depthIn: 6.0,
    maxSpacingIn: 48,
    maxUnsupportedHorizontalSpanFt: 18.0,
    isNotchedCutDefault: false,
    sku: 'STR-STEEL-HSS6X4-MONO',
    csiMasterFormat: '05 51 00',
    unitCostPerLfUsd: 68.5,
  },
})

export type TreadSpeciesSpec = {
  readonly species: StairTreadSpecies
  readonly label: string
  readonly hexColor: string
  readonly skuPrefix: string
  readonly treadUnitCostPerLfUsd: number
  readonly riserUnitCostPerLfUsd: number
  readonly landingSqftCostUsd: number
}

export const TREAD_SPECIES_CATALOG: Readonly<Record<StairTreadSpecies, TreadSpeciesSpec>> = Object.freeze({
  'white-oak': {
    species: 'white-oak',
    label: 'FAS Quarter-Sawn White Oak (1-1/16" Bullnose Tread)',
    hexColor: '#c9a679',
    skuPrefix: 'WOAK',
    treadUnitCostPerLfUsd: 24.5,
    riserUnitCostPerLfUsd: 8.75,
    landingSqftCostUsd: 16.5,
  },
  'red-oak': {
    species: 'red-oak',
    label: 'Select Red Oak (1-1/16" Bullnose Tread)',
    hexColor: '#b9835a',
    skuPrefix: 'ROAK',
    treadUnitCostPerLfUsd: 18.25,
    riserUnitCostPerLfUsd: 7.5,
    landingSqftCostUsd: 13.0,
  },
  walnut: {
    species: 'walnut',
    label: 'FAS American Black Walnut (1-3/4" Butcher-Block Tread)',
    hexColor: '#5c3d2e',
    skuPrefix: 'WALN',
    treadUnitCostPerLfUsd: 44.0,
    riserUnitCostPerLfUsd: 14.0,
    landingSqftCostUsd: 26.0,
  },
  'hard-maple': {
    species: 'hard-maple',
    label: 'Select Hard Rock Maple (1-1/16" Bullnose Tread)',
    hexColor: '#dec39d',
    skuPrefix: 'MAPL',
    treadUnitCostPerLfUsd: 22.0,
    riserUnitCostPerLfUsd: 8.5,
    landingSqftCostUsd: 15.25,
  },
  'douglas-fir': {
    species: 'douglas-fir',
    label: '2x12 Incised Pressure-Treated DF-L Exterior Tread',
    hexColor: '#8d6b48',
    skuPrefix: 'PTDF',
    treadUnitCostPerLfUsd: 9.2,
    riserUnitCostPerLfUsd: 5.4,
    landingSqftCostUsd: 9.8,
  },
  concrete: {
    species: 'concrete',
    label: '4,000 PSI Architectural Cast-in-Place Concrete + Broom Nosing',
    hexColor: '#94a3b8',
    skuPrefix: 'CONC',
    treadUnitCostPerLfUsd: 31.0,
    riserUnitCostPerLfUsd: 0,
    landingSqftCostUsd: 22.0,
  },
})

export type GuardStyleSpec = {
  readonly style: StairGuardStyle
  readonly label: string
  readonly sku: string
  readonly csiMasterFormat: string
  readonly unitCostPerLfUsd: number
  readonly newelPostSku: string
  readonly newelUnitCostUsd: number
}

export const GUARD_STYLE_CATALOG: Readonly<Record<StairGuardStyle, GuardStyleSpec>> = Object.freeze({
  'square-picket': {
    style: 'square-picket',
    label: 'Powder-Coated 5/8" Square Iron Balusters + Hardwood Top Cap (<4" Sphere)',
    sku: 'GRD-IRON-SQ58',
    csiMasterFormat: '06 43 16',
    unitCostPerLfUsd: 68.0,
    newelPostSku: 'NWL-BOX-4055-OAK',
    newelUnitCostUsd: 135.0,
  },
  'turned-baluster': {
    style: 'turned-baluster',
    label: '1-3/4" Primed Pin-Top Turned Wood Balusters + 6010 Plowed Rail',
    sku: 'GRD-WOOD-TURN175',
    csiMasterFormat: '06 43 16',
    unitCostPerLfUsd: 54.0,
    newelPostSku: 'NWL-TURN-4091-OAK',
    newelUnitCostUsd: 118.0,
  },
  'stainless-cable': {
    style: 'stainless-cable',
    label: 'Type 316 1/8" Marine Stainless Horizontal Cable Guard @ 3-1/8" OC + Tensioners',
    sku: 'GRD-SS316-CABLE',
    csiMasterFormat: '05 73 16',
    unitCostPerLfUsd: 148.0,
    newelPostSku: 'NWL-STL-2X2-BLK',
    newelUnitCostUsd: 195.0,
  },
  'frameless-glass': {
    style: 'frameless-glass',
    label: '1/2" (12mm) Tempered Laminated SGP Low-Iron Glass Balustrade + Base Shoe',
    sku: 'GRD-GLASS-12MM-SGP',
    csiMasterFormat: '05 73 13',
    unitCostPerLfUsd: 265.0,
    newelPostSku: 'NWL-SHOE-ALUM-ANOD',
    newelUnitCostUsd: 160.0,
  },
  'flat-bar-modern': {
    style: 'flat-bar-modern',
    label: 'Architectural 1/2" x 1-1/2" Matte-Black Steel Bar Guardrail',
    sku: 'GRD-STEEL-FLATBAR',
    csiMasterFormat: '05 52 13',
    unitCostPerLfUsd: 124.0,
    newelPostSku: 'NWL-STL-FLAT-2X2',
    newelUnitCostUsd: 175.0,
  },
  'craftsman-panel': {
    style: 'craftsman-panel',
    label: 'Quarter-Sawn Mission Square-Slat Craftsman Balustrade + Box Newels',
    sku: 'GRD-OAK-MISSION',
    csiMasterFormat: '06 43 16',
    unitCostPerLfUsd: 92.0,
    newelPostSku: 'NWL-MISSION-6X6-OAK',
    newelUnitCostUsd: 210.0,
  },
})

export const STAIR_HARDWARE_CATALOG = Object.freeze({
  LSCZ: {
    sku: 'SIM-LSCZ',
    name: 'Simpson Strong-Tie LSCZ ZMAX Adjustable Stair-Stringer Connector',
    unitCostUsd: 6.45,
    csiMasterFormat: '06 05 23',
    codeRef: 'IRC R502.10 / DCA 6',
  },
  'LUS210-2': {
    sku: 'SIM-LUS210-2',
    name: 'Simpson Strong-Tie LUS210-2 Double-Shear 2x10/2x12 Hanger',
    unitCostUsd: 4.95,
    csiMasterFormat: '06 05 23',
    codeRef: 'IRC R502.10',
  },
  'HUS210-2': {
    sku: 'SIM-HUS210-2',
    name: 'Simpson Strong-Tie HUS210-2 Heavy Double Trimmer/Header Hanger',
    unitCostUsd: 14.8,
    csiMasterFormat: '06 05 23',
    codeRef: 'IRC R502.10',
  },
  'HHUS410': {
    sku: 'SIM-HHUS410',
    name: 'Simpson Strong-Tie HHUS410 Heavy LVL Stairwell Header Hanger',
    unitCostUsd: 24.5,
    csiMasterFormat: '06 05 23',
    codeRef: 'IRC R502.10',
  },
  WALL_HANDRAIL_BRACKET: {
    sku: 'HDW-HRB-BRZ',
    name: 'Heavy-Duty Cast Architectural Wall Handrail Bracket (1-1/2" Clear Offset)',
    unitCostUsd: 16.5,
    csiMasterFormat: '06 43 16',
    codeRef: 'IRC R311.7.8.2',
  },
  WALL_HANDRAIL_OAK: {
    sku: 'MLW-6010-HR-OAK',
    name: 'Type I Graspable 1-3/4" Round/6010 Hardwood Wall Handrail w/ Wall Returns',
    unitCostPerLfUsd: 14.5,
    csiMasterFormat: '06 43 16',
    codeRef: 'IRC R311.7.8.5',
  },
  TRIMMER_LVL_2PLY: {
    sku: 'BM-LVL-2P-1188',
    name: '(2) 1-3/4" x 11-7/8" 2.0E LVL Doubled Stairwell Trimmer / Header',
    unitCostPerLfUsd: 18.8,
    csiMasterFormat: '06 17 13',
    codeRef: 'IRC R502.10',
  },
  GYPSUM_HALF_INCH: {
    sku: 'GYP-USG-12-SOFFIT',
    name: '1/2" Gypsum Board Enclosed Under-Stair Fire Protection Soffit',
    unitCostPerSqftUsd: 2.35,
    csiMasterFormat: '09 29 00',
    codeRef: 'IRC R302.7',
  },
  GYPSUM_TYPE_X: {
    sku: 'GYP-USG-58X-SOFFIT',
    name: '5/8" Type X Fire-Rated Gypsum Under-Stair Soffit (1-Hr IBC/Garage)',
    unitCostPerSqftUsd: 2.95,
    csiMasterFormat: '09 29 00',
    codeRef: 'IRC R302.6 / R302.7',
  },
  STRINGER_FIRESTOP: {
    sku: 'FS-2X-STRINGER',
    name: '2x Solid Lumber Stair-Stringer Top & Bottom Concealed-Space Fireblocking',
    unitCostEachUsd: 18.0,
    csiMasterFormat: '07 84 00',
    codeRef: 'IRC R302.11(3)',
  },
})

export function finiteOr(val: unknown, fallback: number): number {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return fallback
  const n = Number(val)
  return Number.isFinite(n) ? n : fallback
}

export function round4(v: number): number {
  return Math.round(finiteOr(v, 0) * 10000) / 10000
}

export function round2(v: number): number {
  return Math.round(finiteOr(v, 0) * 100) / 100
}

export function resolveNodeLevelId(
  node: SceneNodeLike | undefined,
  nodes: Readonly<Record<string, SceneNodeLike>>,
): string | null {
  let cur: SceneNodeLike | undefined = node
  const visited = new Set<string>()
  for (let hop = 0; hop < 8 && cur; hop++) {
    if (cur.type === 'level') return cur.id
    if (cur.id && visited.has(cur.id)) return null
    if (cur.id) visited.add(cur.id)
    const pid = (cur.levelId ?? cur.parentId) as string | null | undefined
    if (!pid || !Object.prototype.hasOwnProperty.call(nodes, pid)) return null
    const parent = nodes[pid]
    if (!parent) return null
    if (parent.type === 'level') return parent.id
    cur = parent
  }
  return null
}
