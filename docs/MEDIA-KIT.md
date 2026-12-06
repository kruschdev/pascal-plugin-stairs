# Media Kit and Launch Package (`@kruschdev/pascal-plugin-stairs`)

Ready-to-share high-resolution visual assets, CAD contact sheets, and launch copy for [`@kruschdev/pascal-plugin-stairs`](https://github.com/kruschdev/pascal-plugin-stairs).

## Included Visual Assets

| Asset | Resolution / Format | Primary Use |
|---|---|---|
| [`assets/pascal-stairs-x-launch.mp4`](../assets/pascal-stairs-x-launch.mp4) | `1280 x 720` 24fps H.264 + EBU R128 AAC | Narrated 6-beat X, LinkedIn, Discord & GitHub Discussions launch video. |
| [`assets/demo-walkthrough.gif`](../assets/demo-walkthrough.gif) | `800 x 450` 10fps Looping GIF | Inline README & PR showcase loop across 3D turntables, cutaways, and BOM dashboard. |
| [`assets/social-preview.png`](../assets/social-preview.png) | `1280 x 640` PNG | GitHub Social Preview, OpenGraph card, X/LinkedIn link card. |
| [`assets/demo-stair-cutaways.png`](../assets/demo-stair-cutaways.png) | `1920 x 780` PNG | 4-panel studio 3D stair & stairwell engineering cutaways (U-Turn Switchback, 6'-8" Headroom Cutout, LVL Trimmer/Header Framing, HSS Mono-Steel). |
| [`assets/cad-material-catalog.png`](../assets/cad-material-catalog.png) | `1920 x 1320` PNG | Complete 24-model clean-room MIT Stair, Balustrade & Simpson Hardware CAD contact sheet. |

## Project Facts

- **Repository**: `https://github.com/kruschdev/pascal-plugin-stairs`
- **npm Package**: `@kruschdev/pascal-plugin-stairs`
- **License**: MIT (clean-room procedural Three.js geometry, zero proprietary CAD meshes)
- **Plugin Architecture**: Pascal Editor Plugin API v1 (`pluginId: krusch:stairs`)
- **Key Standards**: IRC 2021/2024 (R311.7, R312.1, R302.7, R302.11, R502.10), IBC 2024 (1011, 1015), AWC DCA 6
- **Subpath Boundary Gates**: 5 clean subpaths (`.`, `./render`, `./irc`, `./cad`, `./agent-tools`, `./agent-operations`)

---

## Ready-to-Post Launch Copy

### Pascal GitHub Discussions (`pascalorg/editor` -> `Show and tell`)

**Title**: `Deterministic IRC/IBC Multi-Flight Stair & Balustrade Engineering Plugin (@kruschdev/pascal-plugin-stairs): 6'-8" Headroom Slab Cutouts, R502.10 Trimmer Framing, and 24 MIT .glb CAD Models`

**Body**:

I built an open-source, MIT-licensed stair and balustrade engineering plugin for Pascal Editor: `@kruschdev/pascal-plugin-stairs` (`pluginId: krusch:stairs`).

While working on multi-trade coordination across 246 Pascal buildings, stairs stood out as a recurring architectural and structural challenge. Standard CAD tools often treat stairs as basic decorative ramps. When modeling two-story homes, this led to upper floor slabs blocking stair headroom, flight-to-flight riser height variations, missing stairwell trimmer headers, second-floor handrails floating in mid-air during cutaways, and thousands of dollars in high-finish stair millwork omitted from project estimates.

**What this plugin provides:**

1. **Bay-Constrained Multi-Flight Sizing**: A deterministic solver for straight, L-turn, U-turn (switchback with daylight well gap), and winder configurations that guarantees zero riser variance (under 3/8 inch across all flights) to meet IRC R311.7.5.
2. **Headless 6'-8" Headroom Slab Cutouts & Trimmer Framing**: Automatically projects the 2.032 m vertical clearance envelope and updates destination `SlabNode.holes` and `CeilingNode.holes`, while inserting an `IRC R502.10` doubled LVL stairwell trimmer and header assembly (`stairs:trimmer-header`).
3. **12-Rule Code Gate (`STR-IRC-00` through `STR-IRC-11`)**: Audits whole scenes against riser maximums, tread minimums, riser/tread uniformity, 4-inch sphere baluster rules, DCA 6 stringer throat depth, and IRC R302.7 under-stair gypsum fire protection.
4. **Cutaway-Clean 3D Millwork**: Generates procedural meshes across 6 construction styles and 6 guard systems. Upper-level handrail segments are flagged and suppressed during 1F dollhouse cutaways so rails never hover in empty space.
5. **CSI Division 05/06 Priced BOM**: Generates detailed cost rollups for hardwood treads, risers, stringers, newels, hardware, and under-stair drywall (`$7,948` to `$15,871` per multi-storey home across the Pascal Community Homes benchmark) using `pascal-bom/1.2` + `CallerInjectedPart` per-node swaps.
6. **24 Clean-Room MIT `.glb` CAD Models & 8 Pure Zod Agent Tools**: Includes a complete catalog of binary `.glb` components and headless tools for automation.

**Installation & Quick Start:**

```bash
npm install @kruschdev/pascal-plugin-stairs
```

```ts
import { extendPluginDiscovery } from '@pascal-app/core'
import { registerEditorHostPanel, registerEditorHostView } from '@pascal-app/editor'
import {
  stairsPlugin,
  stairsHostPanel,
  stairsScheduleView,
} from '@kruschdev/pascal-plugin-stairs'

extendPluginDiscovery(async () => [stairsPlugin])
registerEditorHostPanel(stairsHostPanel)
registerEditorHostView(stairsScheduleView)
```

GitHub: https://github.com/kruschdev/pascal-plugin-stairs
npm: https://www.npmjs.com/package/@kruschdev/pascal-plugin-stairs

I would welcome feedback on complex stairwell boundary conditions, winder geometry, or commercial IBC railing requirements.

---

### Pascal Discord (`#plugins` or `#showcase`)

I just released an open-source MIT stair and balustrade engineering plugin for Pascal Editor (`@kruschdev/pascal-plugin-stairs`).

It solves the common problems with multi-story stairs in web CAD: it fits straight, L-turn, switchback, and winder stairs inside bounded bays with zero riser variance, projects exact 6'-8" headroom cutouts into upper floor slabs, models IRC R502.10 doubled trimmer headers, splits handrails cleanly during dollhouse cutaways, audits 12 IRC/IBC rules, prices CSI Div 05/06 millwork in the BOM, and includes 24 procedural MIT .glb models plus 8 Zod agent tools.

GitHub: https://github.com/kruschdev/pascal-plugin-stairs
npm: https://www.npmjs.com/package/@kruschdev/pascal-plugin-stairs

---

### X / Twitter

I built an open-source MIT stair engineering plugin for Pascal Editor: @kruschdev/pascal-plugin-stairs

It solves the hard architectural details of stairs: bay-constrained switchbacks and winders with zero riser variance, automatic 6'-8" headroom slab cutouts, doubled trimmer framing, cutaway-clean 3D millwork, and CSI Div 05/06 priced BOMs.

Includes 24 clean-room MIT .glb CAD models and 8 pure Zod agent tools for headless generation.

https://github.com/kruschdev/pascal-plugin-stairs

---

### LinkedIn

I have released an open-source MIT stair and balustrade engineering plugin for Pascal Editor (`@kruschdev/pascal-plugin-stairs`).

In architectural modeling, stairs are often drawn as basic 2D ramps or simple visual placeholders. In actual construction, vertical circulation is heavily regulated and expensive. When testing multi-story designs, I frequently found upper floor slabs blocking headroom, riser heights varying between flights, stairwell floor openings left unframed, and thousands of dollars in finish woodwork missing from project cost estimates.

This plugin introduces a complete, code-certified engineering workflow:

1. Multi-flight solver for straight, L-turn, U-turn switchback, and quarter-turn winder stairs that guarantees riser variance under 3/8 inch across all flights.
2. Automated 6'-8" (2.032 m) vertical clearance projection that punches accurate polygonal holes in upper floor slabs and ceilings.
3. IRC R502.10 stairwell trimmer and header structural framing with Simpson Strong-Tie connector schedules.
4. Cutaway-aware 3D millwork rendering that automatically hides upper-level handrails during first-floor dollhouse views.
5. Deterministic 12-rule IRC/IBC compliance auditor covering risers, treads, handrail graspability, DCA 6 stringer throat depth, and under-stair fire protection.
6. Granular CSI Division 05/06 priced bill of materials.
7. 24 clean-room MIT .glb CAD models and 8 headless Zod agent tools for autonomous pipelines.

Repository (MIT): https://github.com/kruschdev/pascal-plugin-stairs
npm: https://www.npmjs.com/package/@kruschdev/pascal-plugin-stairs

---

### OSArch Community

**Title**: `Open-source MIT Deterministic Stair & Balustrade Engineering Plugin for Pascal Editor`

I recently published `@kruschdev/pascal-plugin-stairs`, an open-source MIT vertical circulation engineering plugin for Pascal Editor.

A few technical details that may interest open BIM developers:
- Mathematical multi-flight solver that calculates landing positions, daylight well gaps, and uniform riser distributions inside bounded stairwell bays.
- Automated headroom clearance projection that calculates the 2.032 m (6'-8") vertical plane from tread nosings and modifies upper slab polygons.
- 12-rule whole-scene compliance engine covering IRC R311.7, R312.1, R302.7, R502.10, and IBC 1011.
- Framework-free `./irc` engineering subpath with zero React or Three.js dependencies.
- 24 procedural Three.js binary `.glb` components covering assemblies, balustrades, Simpson hardware, and code details.
- 8 pure Zod agent tools for headless geometry solving and floorplan generation.

Repository: https://github.com/kruschdev/pascal-plugin-stairs
Documentation: https://github.com/kruschdev/pascal-plugin-stairs/tree/main/docs
