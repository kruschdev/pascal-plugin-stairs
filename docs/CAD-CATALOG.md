# Clean-Room MIT 3D CAD Catalog (`@kruschdev/pascal-plugin-stairs`)

I built all 24 procedural, clean-room 3D CAD models in this plugin to export directly to binary `.glb` format with zero third-party meshes, photo scans, or proprietary CAD assets under the MIT license.

The catalog spans complete multi-flight stair assemblies, guardrail and balustrade systems, structural stringers and Simpson-class connectors, and code-mandated stairwell framing cutaways.

![24 Clean-Room MIT Stair CAD Models](../assets/cad-material-catalog.png)

## CAD Model Inventory (24 Models Across 4 Categories)

### 1. Complete Stair Assemblies (6 Models)

| ID | Model Name | Archetype / Style | Code Reference | Description |
|---|---|---|---|---|
| `stair-straight-oak-closed` | Straight Closed-Stringer White Oak Stair | `oak-stringer` | `IRC R311.7` | 14-riser residential closed-stringer stair with quarter-sawn white oak treads, painted risers, and box newels. |
| `stair-l-turn-housed-walnut` | Quarter-Turn L-Landing Housed Walnut Stair | `housed-box-oak` | `IRC R311.7.6` | Quarter-turn L-landing staircase with housed walnut stringers, zero riser variance across flights, and turned balusters. |
| `stair-u-turn-switchback` | Switchback U-Turn Staircase | `oak-stringer` | `IRC R311.7` | Multi-flight switchback staircase with half-space daylight landing, `R302.7` gypsum soffit, and cutaway-split guards. |
| `stair-mono-steel-open` | HSS 6x4 Mono-Steel Open-Riser Stair | `mono-steel` | `IBC 1011` | Powder-coated `A500 HSS 6x4` central steel spine with welded tread saddles and thick white-oak open treads. |
| `stair-floating-cantilever` | Cantilevered Floating Butcher-Block Stair | `floating-cantilever` | `IRC R312.1` | Concealed wall-ledger steel channel with cantilevered hardwood treads and 12mm laminated glass balustrade. |
| `stair-exterior-concrete-pt` | Cast-in-Place Hillside Concrete Entry Flight | `poured-concrete` | `IRC R311.7` | Monolithic cast-in-place architectural concrete flight and landing with shadow-reveal broom nosings. |

### 2. Guardrail & Balustrade Systems (6 Models)

| ID | Model Name | Balustrade Style | Code Reference | Description |
|---|---|---|---|---|
| `guard-square-iron-picket` | 5/8" Matte-Black Iron Picket Guard | `square-picket` | `IRC R312.1.3` | 36-inch residential guard with powder-coated square iron balusters spaced under the 4-inch sphere limit and oak cap rail. |
| `guard-turned-wood-colonial` | Colonial Turned Baluster & 6010 Rail | `turned-baluster` | `IRC R312.1.3` | Traditional balustrade with pin-top turned wood balusters, box newels, and plowed hardwood rail. |
| `guard-stainless-cable-316` | Type 316 Marine Stainless Cable Guard | `stainless-cable` | `IRC R312.1.3` | Horizontal 1/8-inch 316 stainless cables tensioned at 3-1/16 inches OC through powder-coated steel posts. |
| `guard-frameless-glass-sgp` | 12mm Laminated Low-Iron Glass Guard | `frameless-glass` | `IBC 1015` | Tempered laminated SGP low-iron glass panels seated in an anodized aluminum base shoe with stainless cap rail. |
| `guard-flat-bar-modern` | Architectural Matte-Black Steel Flat-Bar | `flat-bar-modern` | `IBC 1015` | Welded 1/2" x 1-1/2" matte-black vertical steel bar guard for contemporary mezzanines and exterior decks. |
| `guard-craftsman-mission` | Quarter-Sawn Mission Box-Newel Guard | `craftsman-panel` | `IRC R312.1` | Craftsman 6x6 collared box newels paired with wide quarter-sawn oak vertical slats. |

### 3. Stringers, Hardware & Millwork (6 Models)

| ID | Model Name | SKU | Code Reference | Description |
|---|---|---|---|---|
| `part-notched-2x12-carriage` | Notched 2x12 DF-L #1 Cut Carriage | `STR-CARR-2X12-DFL1` | `AWC DCA 6` | Notched dimensional stair carriage maintaining `>= 5.0"` minimum effective throat depth. |
| `part-lvl-engineered-stringer` | 1-3/4" x 11-7/8" 2.0E LVL Stringer | `STR-CARR-LVL-1188` | `IRC R502` | Full-depth engineered laminated veneer lumber stair stringer for long spans up to 16.5 ft. |
| `part-mc12-steel-channel` | A36 MC12x10.6 Steel Channel Stringer | `STR-STEEL-MC12X106` | `AISC 360` | Powder-coated structural steel channel stringer for commercial and open-riser flights. |
| `part-simpson-lscz-connector` | Adjustable Stair-Stringer Connector | `SIM-LSCZ` | `IRC R502.10` | Galvanized ZMAX field-adjustable connector tying stair stringers to upper headers and lowerrim joists. |
| `part-simpson-hus210-hanger` | Double-Shear Trimmer/Header Hanger | `SIM-HUS210-2` | `IRC R502.10` | Heavy double-shear galvanized hanger supporting doubled stairwell headers on doubled trimmer joists. |
| `part-graspable-handrail-return` | Type I Graspable Handrail w/ Wall Returns | `MLW-6010-HR-OAK` | `IRC R311.7.8` | 1-3/4" graspable hardwood wall handrail with cast bronze brackets (`1-1/2"` wall clearance) and 90-degree wall returns. |

### 4. Stairwell Framing & Code Cutaways (6 Models)

| ID | Model Name | Code Reference | Description |
|---|---|---|---|
| `cutaway-headroom-opening-6ft8` | 6'-8" Headroom Slab Cutout & Walk-Off | `IRC R311.7.2` | Section cutaway showing exact `2.032 m` headroom projection into `SlabNode.holes` and `+0.35 m` solid walk-off deck. |
| `cutaway-stairwell-trimmer-header` | Doubled LVL Stairwell Trimmers & Headers | `IRC R502.10` | Complete stairwell floor opening framed with `(2) 1-3/4" x 11-7/8" 2.0E LVL` trimmers, `HUS210-2` hangers, and `LSCZ` clips. |
| `cutaway-r302-gypsum-soffit` | Under-Stair Gypsum Soffit & Fireblocking | `IRC R302.7 / R302.11(3)` | Enclosed under-stair `1/2"` / `5/8" Type X` gypsum soffit protection paired with 2x top/bottom stringer firestops. |
| `cutaway-winder-walkline` | Quarter-Turn Winder Walk-Line Geometry | `IRC R311.7.5.2.1` | 3-step 90-degree winder turn verifying `>= 10"` tread depth at the 12-inch walk line and `>= 6"` narrow end. |
| `cutaway-dollhouse-rail-split` | 1F vs. 2F Cutaway-Split Balustrade | `Pascal Viewer` | Demonstrates `isUpperStairRail` split plane culling upper diagonal rails during 1F dollhouse cutaways. |
| `cutaway-2f-gallery-well` | 2F Open-Well Hallway Gallery Balustrade | `IRC R312.1.1` | Standalone `stairs:guardrail` 3-sided open-well hallway balustrade with toe-kick return around a stairwell shaft. |

---

## Programmatic Usage (`./cad`)

```ts
import { solveStairGeometry } from '@kruschdev/pascal-plugin-stairs/irc'
import {
  STAIRS_CAD_CATALOG,
  buildArchitecturalStair3D,
  buildBalustradeRun3D,
  buildTrimmerHeader3D,
} from '@kruschdev/pascal-plugin-stairs/cad'

// 1. Solve a bay-constrained U-turn switchback staircase
const plan = solveStairGeometry({
  layout: 'u-turn',
  turn: 'left',
  totalRiseM: 3.048,
  widthM: 1.0668,
})

const nodesMap: Record<string, Record<string, unknown>> = {}
const childIds = plan.segments.map((seg, i) => {
  const id = `sseg_${i + 1}`
  nodesMap[id] = { ...seg, id, type: 'stair-segment' }
  return id
})

// 2. Build cutaway-aware 3D Three.js millwork & balustrades
const built = buildArchitecturalStair3D(
  { ...plan.stair, id: 'stair_main', children: childIds },
  nodesMap,
  {
    style: 'housed-box-oak',
    guardStyle: 'square-picket',
    treadSpecies: 'white-oak',
    cutawayRailSplitY: 2.15,
  },
)
```

## Regenerating Binary `.glb` Assets & Studio Contact Sheet

```bash
bun run export:cad
bun run render:cutaways
bun run render:catalog
bun run render:social
```
