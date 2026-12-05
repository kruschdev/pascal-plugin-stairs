# Specification: `@kruschdev/pascal-plugin-stairs` (`v0.1.0`)

> **STATUS**: `FROZEN` (`2026-12-05T15:21:00-08:00`)
> **Plugin ID**: `krusch:stairs`
> **Schedule View ID**: `krusch:stairs:schedule`
> **License**: MIT (`kruschdev <kruschdev@users.noreply.github.com>`)

## 1. Purpose & Architectural Rationale ("Why a Dedicated Stair Plugin?")

Even though `@pascal-app/core` provides foundational `StairNode` and `StairSegmentNode` primitives, six critical AECO gaps require a dedicated first-class external plugin (`@kruschdev/pascal-plugin-stairs`):

1. **Bay-Constrained Multi-Flight Solver (`straight`, `l-turn`, `u-turn`, `winder`, exterior hillside)**: Upstream `planStairCreation` only sizes a single straight flight (`children: [flight.id]`). Real multi-story residential and light-commercial plans require deterministic segment chains fitted inside bounded stairwell bays with zero riser variance (`<= 3/8"`) across flights.
2. **Code Certification vs. Advisory Design Targets (`IRC R311.7`, `R312.1`, `R302.7`, `R302.11(3)`, `AWC DCA 6`, `IBC 1011`)**: Upstream `StairNode.designTargets` explicitly documents *"optional riser, going and headroom preferences in metres, not code certification"*. This plugin enforces a deterministic 12-rule whole-scene code auditor (`STR-IRC-00` through `STR-IRC-11`) plus building-envelope checks (`ENV-*`).
3. **Headless `6'-8"` (`2.032 m`) Slab & Ceiling Cutouts + `IRC R502.10` Stairwell Trimmer/Header Framing**: Projects exact `SlabNode.holes` and `CeilingNode.holes` wherever `soffitY - treadTopY < 2.032 m`, and sizes doubled LVL/dimensional stairwell trimmers, headers, `LSCZ` stringer connectors, and `HUS210-2` hangers (`stairs:trimmer-header`).
4. **Cutaway-Aware Multi-Flight 3D Millwork & 24 Clean-Room MIT `.glb` CAD Models**: Renders all chained flights/landings across 6 construction styles and 6 guardrail systems, splitting upper-storey rails (`isUpperStairRail`) so `1F` Dollhouse Cutaway views never leave 2F rails floating in mid-air, plus standalone `stairs:guardrail` 2F gallery/mezzanine guards.
5. **Closing the CSI Div `06 43 00` / `05 51 00` / `03 30 00` BOM Blind Spot (`pascal-bom/1.2` + `CallerInjectedPart`)**: Quantifies stringers, hardwood treads/risers/nosings, steel spines, newels, balusters/cable/glass guards, wall handrail brackets, Simpson `LSCZ`/`HUS` hardware, and `R302.7` `1/2"`/`5/8"` gypsum under-stair soffits with full `@kruschdev/pascal-mep-kernel` `CallerInjectedPart` per-node override & timestamped soft-supersession parity.
6. **Headless `E-016` Agent Tools & 2D Architectural Symbols**: Exposes 8 pure Zod tools for MCP/autonomous house pipelines (`pascal-build-kernel`, `/build-stairs`) and renders `UP NR ->` diagonal cut-lines in 2D floorplans.

---

## 2. Core Invariants (`MUST` / `MUST NOT`)

- **`INV-STR-01` (5/5 Entrypoint Purity)**:
  - `./irc` (and `./solver`): ZERO imports from `three`, `react`, `react-dom`, `next`, `@pascal-app/*`, `node:*`, or `bun:*` (only `@kruschdev/pascal-mep-kernel/bom` allowed).
  - `./cad`: ZERO imports from `react`, `react-dom`, `@pascal-app/editor`, or `next`.
  - `./render`: ZERO imports from `@pascal-app/editor` or `next`.
  - `./agent-tools`: ZERO imports from `three`, `react`, `@pascal-app/viewer`, `@pascal-app/editor`, `node:*`, or `bun:*`.
  - `./agent-operations`: ZERO imports from `three`, `react`, `@pascal-app/viewer`, `@pascal-app/editor`, `node:*`, or `bun:*`.
  - `.` (root): Reaches `@pascal-app/editor` (verified via negative probe).
- **`INV-STR-02` (Zero Private Info / `INV-LEGO-26`)**: Zero private hostnames, LAN/Tailscale IPs, `/home/...` paths, or private residential client identifiers anywhere in code, tests, comments, or docs.
- **`INV-STR-03` (Singular First-Person & No Em-Dash Copy)**: All `README.md` and `docs/MEDIA-KIT.md` prose uses singular first-person (`I`, `my`, `me`) and zero em-dashes in social/launch copy.
- **`INV-STR-04` (`pascal-stair-engine` Superset Parity)**: Preserves 100% compatibility with `solveStairGeometry`, `computeSegmentTransforms`, `computeWorldSegmentFootprints`, `computeStairwellOpening`, `auditSceneStairs` (`STR-IRC-00..07` + extended `STR-IRC-08..11`), `auditSceneEnvelope`, and `buildArchitecturalStair3D`.
- **`INV-STR-05` (`pascal-bom/1.2` + `CallerInjectedPart` Parity)**: `buildStairsPascalBom(nodes, options)` produces valid `PascalBomFragment` lines (`sourcePlugin: 'pascal-plugin-stairs'`, `trade: 'structural'`) with `nodeIds` populated and `applyCallerInjectedPartsToFragment` wired.
- **`INV-STR-06` (Hardware-EGL Anti-Orphan Browser Renders)**: All headless Chrome render scripts enforce `--use-gl=angle --use-angle=gl-egl`, bounded `setTimeout` + `try/finally` `SIGKILL` teardown, and zero orphan processes.

---

## 3. Data Schemas & Exact Contracts

### 3.1 Enumerations (`src/irc/tables.ts`)
- `StairArchetype`: `'straight' | 'l-turn' | 'u-turn' | 'winder'`
- `StairConstructionStyle`: `'oak-stringer' | 'housed-box-oak' | 'mono-steel' | 'floating-cantilever' | 'poured-concrete' | 'pt-exterior-deck'`
- `StairGuardStyle`: `'square-picket' | 'turned-baluster' | 'stainless-cable' | 'frameless-glass' | 'flat-bar-modern' | 'craftsman-panel'`
- `StairTreadSpecies`: `'white-oak' | 'red-oak' | 'walnut' | 'hard-maple' | 'douglas-fir' | 'concrete'`
- `StairStringerStock`: `'2x12' | '2x10' | 'lvl-1.75x11.875' | 'mc12x10.6' | 'hss-6x4x0.25'`
- `UnderStairSoffitKind`: `'half-inch-gypsum' | 'type-x-gypsum' | 'exposed-finished' | 'none'`
- `StairCodeEdition`: `'IRC-2024' | 'IBC-2024'`

### 3.2 Plugin Scene Nodes (`src/nodes/`)
1. `StairsAssemblyNode` (`type: 'stairs:assembly'`, `id: objectId('strasm')`):
   - `targetStairId: string`
   - `position: [number, number, number]`
   - `rotation: number`
   - `archetype: StairArchetype`
   - `constructionStyle: StairConstructionStyle`
   - `guardStyle: StairGuardStyle`
   - `treadSpecies: StairTreadSpecies`
   - `stringerStock: StairStringerStock`
   - `openGuardSide: 'left' | 'right' | 'both' | 'none'`
   - `wallHandrailSide: 'left' | 'right' | 'both' | 'none'`
   - `guardHeightM: number` (`0.9144` IRC `36"` or `1.0668` IBC `42"`)
   - `handrailHeightM: number` (`0.9144` `36"`)
   - `underStairSoffit: UnderStairSoffitKind`
   - `cutawayRailSplitY: number`
   - `codeEdition: StairCodeEdition`
   - `renderDetailedMillwork: boolean`
2. `StairsGuardrailNode` (`type: 'stairs:guardrail'`, `id: objectId('strgrd')`):
   - `position: [number, number, number]`
   - `points: Array<[number, number]>`
   - `elevationY: number`
   - `heightM: number`
   - `guardStyle: StairGuardStyle`
   - `treadSpecies: StairTreadSpecies`
   - `postSpacingM: number`
   - `hasToeKick: boolean`
   - `stairId?: string`
3. `StairsTrimmerHeaderNode` (`type: 'stairs:trimmer-header'`, `id: objectId('strhdr')`):
   - `position: [number, number, number]`
   - `stairId: string`
   - `openingPolygon: Array<[number, number]>`
   - `elevationY: number`
   - `slabThicknessM: number`
   - `trimmerDesignation: string`
   - `headerDesignation: string`
   - `stringerCount: number`
   - `stringerConnectorSku: string` (`'LSCZ'` | `'LUS210-2'`)
   - `headerHangerSku: string` (`'HUS210-2'` | `'HHUS410'`)
   - `firestopTopBottom: boolean`

### 3.3 Agent Operation Return Contract (`src/agent-operations.ts`)
Every operation returns:
```ts
export type AgentOperationResult = {
  ok: boolean
  tool: string
  text: string
  createdNodes?: SceneNodeLike[]
  updatedNodes?: Array<{ id: string; patch: Record<string, unknown> }>
  changes?: {
    delete?: string[]
    create?: Array<{ node: SceneNodeLike; parentId: string | null }>
    update?: Array<{ id: string; patch: Record<string, unknown> }>
  }
  data: Record<string, unknown>
}
```

### 3.4 8 Pure Zod Agent Tools (`src/agent-tools.ts`)
1. `stairs_solve_and_place`: Solve IRC/IBC multi-flight `StairNode` + `StairSegmentNode[]` + `stairs:assembly` + optional `6'-8"` upper `SlabNode.holes` cutout & `stairs:trimmer-header`.
2. `stairs_autopopulate_scene`: Scan multi-storey buildings in a scene, upgrade or author compliant stairs, project upper slab/ceiling cutouts, add 2F stairwell gallery `stairs:guardrail`, and attach `stairs:assembly` + `stairs:trimmer-header`.
3. `stairs_cut_headroom_opening`: Compute and patch exact `IRC R311.7.2` (`6'-8"`) `SlabNode.holes` and `CeilingNode.holes` on destination levels.
4. `stairs_place_balcony_guard`: Place a `stairs:guardrail` open-well gallery/mezzanine balustrade run.
5. `stairs_configure_assembly`: Update `constructionStyle`, `guardStyle`, `treadSpecies`, `stringerStock`, `underStairSoffit`, or `codeEdition` on an existing stair.
6. `stairs_audit_irc`: Run the deterministic 12-rule `STR-IRC-00..11` stair + `ENV-*` envelope audit.
7. `stairs_generate_schedule`: Generate the 5-table engineering schedule pack (Flight Geometry, Framing & Stringers, Handrails & Guards, IRC/IBC Code Audit, Priced BOM).
8. `stairs_export_bom`: Export `StairsBomSummary` (CSV/Markdown) and `PascalBomFragment` (`pascal-bom/1.2` with `CallerInjectedPart` support).

---

## 4. Partitioned Module Ownership

### Disjoint Subagent Modules
- **Subagent 1 (`src/irc/`)**:
  - `src/irc/tables.ts` (IRC R311.7 / R312.1 / R302.7 / R302.11(3) / DCA 6 / IBC 1011 constants, lumber/steel stringer span & throat tables, hardwood/millwork/balustrade/hardware SKU pricing catalog)
  - `src/irc/solver.ts` (`solveStairGeometry` supporting `'straight' | 'l-turn' | 'u-turn' | 'winder'`, `computeSegmentTransforms`, `computeWorldSegmentFootprints`, `computeStairwellOpening`, `sizeStairStringersAndTrimmers`, `autopopulateStairsScene`)
  - `src/irc/audit.ts` (`auditSceneStairs` `STR-IRC-00..11`, `auditSceneEnvelope` `ENV-*`)
  - `src/irc/pricing.ts` (`generateStairsBom`, `toStairsPascalBom`, `buildStairsPascalBom` w/ `applyCallerInjectedPartsToFragment`, `generateStairsSchedulePack`)
  - `src/irc/index.ts`
- **Subagent 2 (`src/cad/`)**:
  - `src/cad/materials.ts` (Clean-room procedural Three.js PBR materials: white oak, walnut, maple, brushed stainless, powder-coated architectural steel, architectural concrete, laminated low-iron glass, galvanized Simpson steel, gypsum soffit)
  - `src/cad/three-stair.ts` (`buildArchitecturalStair3D` across all 6 construction styles + 6 guard styles + `isUpperStairRail` cutaway split + `R302.7` gypsum soffit, `buildBalustradeRun3D`, `buildTrimmerHeader3D`)
  - `src/cad/catalog.ts` (`STAIRS_CAD_CATALOG`: 24 clean-room MIT `.glb` models across 4 categories: 6 Complete Stair Assemblies, 6 Guardrail & Handrail Systems, 6 Stringers & Simpson Connectors, 6 Stairwell Framing & Cutaway Details)
  - `src/cad/three-roof-framing.ts` (Re-exports/ports `buildRoofSegment3D` & `buildSceneTimberFraming3D` for `pascal-stair-engine` compatibility)
  - `src/cad/index.ts`
- **Subagent 3 (`src/nodes/` & `src/agent-*`)**:
  - `src/nodes/assembly.ts`, `src/nodes/guardrail.ts`, `src/nodes/trimmer-header.ts`, `src/nodes/parametrics.ts`
  - `src/agent-tools.ts`, `src/agent-operations.ts`
- **Subagent 4 (`src/ui/`)**:
  - `src/ui/store.ts`, `src/ui/stairs-panel.tsx`, `src/ui/schedule-view.tsx`, `src/ui/inspector-card.tsx`, `src/ui/chat-card.tsx`

### Orchestrator Choke Points
- `package.json`, `tsconfig.json`, `tsconfig.build.json`, `.github/workflows/ci.yml`
- `src/render.ts`, `src/index.ts`
- `scripts/check-render-entry.ts`, `scripts/build-dist.ts`, `scripts/export-cad-catalog.ts`, `scripts/render-stair-cutaways.ts`, `scripts/render-cad-contact-sheet.ts`, `scripts/render-social-preview.ts`
- `src/__tests__/stairs-plugin.test.ts`
- `README.md`, `docs/WHY-STAIRS-PLUGIN.md`, `docs/MEDIA-KIT.md`, `docs/CAD-CATALOG.md`
