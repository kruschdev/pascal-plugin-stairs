# Architectural Design Note: Why a Dedicated Stair Plugin?

Stairs occupy a deceptive position in computer-aided architectural design. In basic 2D drafting and surface modeling, a staircase is often drawn as a simple rectangle with parallel hatching and an arrow. In physical construction, however, stairs represent one of the highest-liability structural and life-safety systems in a building.

During automated building audits across 246 public Pascal residential models and 14 multi-trade test homes, vertical circulation consistently caused major modeling breakdowns. While `@pascal-app/core` provides flexible `StairNode` and `StairSegmentNode` scene-graph primitives, its built-in generator (`planStairCreation`) was intentionally designed as an unconstrained single-flight geometry placeholder. Its documentation explicitly warns:

> *"optional riser, going and headroom preferences in metres, not code certification"*

I built `@kruschdev/pascal-plugin-stairs` to bridge the gap between basic visual placeholders and certified, code-compliant architectural millwork and structural framing.

---

## 1. The Six Core Architectural Failures in Standard Web CAD

### Failure 1: The Multi-Flight Bay Constraint Problem
Real multi-story floorplans rarely accommodate an uninterrupted straight run. Straight stairs requiring 9 to 10 feet of total rise consume 12 to 14 feet of horizontal run, which typically conflicts with interior partitions, circulation corridors, and structural shear walls.

Standard tools generate single straight flights (`children: [flight.id]`). When a designer attempts to model an L-shaped staircase or a switchback U-turn manually, they must guess the intermediate landing height, the daylight well gap between parallel flights, and the remaining riser counts. In practice, this leads to unequal riser heights across flights, violating IRC R311.7.5.1 and creating severe tripping hazards.

`@kruschdev/pascal-plugin-stairs` includes a deterministic multi-flight solver that takes total rise and bounding stairwell bay dimensions as inputs. It analytically computes:
- Exact landing elevation and coordinates.
- Equal riser counts across all flights (guaranteeing riser variance `<= 3/8"` / `0.0095 m`).
- Correct landing length measured in the direction of travel (`IRC R311.7.6`, minimum equal to flight width).
- Daylight well gaps between switchback runs (`0.05 m` to `0.15 m`) to allow continuous handrail transitions.

### Failure 2: Code Certification vs. Advisory Preferences
Code compliance in vertical circulation is governed by hard mathematical limits:
1. **IRC R311.7.5.1 Maximum Rise**: Maximum unit riser height is 7-3/4 inches (`0.1969 m`).
2. **IRC R311.7.5.2 Minimum Tread**: Minimum unit tread depth is 10 inches (`0.254 m`) with nosing, or 11 inches (`0.2794 m`) commercial (IBC 1011.5.2).
3. **IRC R311.7.5.1 Uniformity**: The greatest riser height within any flight must not exceed the smallest by more than 3/8 inch (`0.0095 m`). Tread run variation is subject to the same 3/8-inch limit.

Upstream scene nodes accept arbitrary numbers for `riser` and `going`. In contrast, this plugin runs a deterministic 12-rule auditor (`STR-IRC-00` through `STR-IRC-11`) directly against the scene graph, flagging non-compliant slopes, dangerous riser variations, narrow walklines on winder stairs, and missing landing clearances.

### Failure 3: Uncut Upper Floor Slabs and Headroom Violations
In many web-based CAD systems, when a stair is placed between Level 1 and Level 2, the Level 2 floor slab remains a continuous solid polygon. The stair rises directly into the underside of the upper floor ceiling, rendering the model physically unusable for cutaways, walkthroughs, or code checks.

Furthermore, calculating where the ceiling opening must begin is geometrically complex. Under **IRC R311.7.2**, minimum headroom in all parts of the stairway must not be less than 6 feet 8 inches (`2.032 m`), measured vertically from the sloped plane adjoining the tread nosing to the ceiling or soffit overhead:

$$H_{\text{clearance}} = y_{\text{soffit}} - y_{\text{tread\_nosing}} \ge 2.032\text{ m}$$

`@kruschdev/pascal-plugin-stairs` projects this clearance envelope upward and cuts exact polygonal holes into upper `SlabNode.holes` and `CeilingNode.holes`. It also generates the structural trimmer and header framing (`stairs:trimmer-header`) required around the perimeter of that floor opening per **IRC R502.10**.

### Failure 4: Cutaway Rendering Artifacts ("Floating Rails")
Pascal Editor supports architectural dollhouse views where upper levels are peeled back to view lower floors. However, a conventional two-story staircase has continuous diagonal handrails and balusters that extend into the second story.

In naive renderers, peeling the second floor leaves the upper half of the stair railing floating in empty space above the cut plane. This plugin solves the issue by calculating the exact boundary intersection elevation (`cutawayRailSplitY`) and tagging upper railing meshes with `isUpperStairRail`. When lower floors are rendered in isolation, upper railing segments are automatically culled, producing clean, presentation-ready architectural cutaways.

### Failure 5: Stringer Structural Throat and Framing Failures
A common structural failure in residential carpentry is over-notching wood stair stringers (carriages). Per **AWC DCA 6** (Prescriptive Residential Wood Deck Construction Guide) and IRC R502, cut stringers must maintain a minimum effective throat depth ($d_{\text{eff}}$) of at least 5.0 inches (`127 mm`):

$$d_{\text{eff}} = d - \frac{R \cdot G}{\sqrt{R^2 + G^2}} \ge 5.0\text{ in } (127\text{ mm})$$

Where:
- $d$ is the actual lumber depth (e.g., 11.25 inches for a 2x12).
- $R$ is unit riser height.
- $G$ is unit tread run (going).

Standard CAD models treat stringers as visual solids without checking whether the remaining lumber throat can support design live loads ($40\text{ psf}$ residential uniform load or $300\text{ lb}$ concentrated point load per IBC Table 1607.1). This plugin mathematically checks stringer stock against span tables and selects tripled LVL or structural steel HSS channels when spans exceed dimensional lumber limits.

### Failure 6: The CSI Division 05/06 BOM Blind Spot
In residential and commercial estimation, vertical circulation is expensive:
- Custom hardwood treads and risers (white oak, walnut, maple).
- Turned or square newel posts, balusters, and continuous wall handrails with mounting brackets.
- Structural cut stringers and heavy timber or steel carriages.
- Simpson Strong-Tie stringer hanger connectors (`LSCZ`, `LUS210-2`).
- Code-mandated 1/2-inch gypsum board under-stair fire protection (**IRC R302.7**).

Stairs routinely represent between $4,500 and $25,000+ in labor and materials. Without a specialized plugin, this entire cost is missing from the project bill of materials. This plugin integrates directly with `pascal-bom/1.2`, outputting granular trade-ready line items with support for per-node cost overrides via `@kruschdev/pascal-mep-kernel` (`CallerInjectedPart`).

---

## 2. Summary

By handling bay-constrained multi-flight geometry, deterministic code audits, automatic slab cutting, cutaway-clean millwork rendering, structural stringer throat calculations, and granular BOM quantification, `@kruschdev/pascal-plugin-stairs` transforms stairs from simple decorative meshes into fully coordinated architectural and structural assemblies.
