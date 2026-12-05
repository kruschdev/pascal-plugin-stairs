/**
 * Pure Zod-only Agent Tool Contracts (`@kruschdev/pascal-plugin-stairs/agent-tools`).
 * Conforms to Pascal DECISIONS.md E-016: zero Three.js, React, viewer, editor, or runtime imports.
 */

import type { PluginAgentTools } from '@pascal-app/core/agent-tools'
import { z } from 'zod'

const Vec2 = z.tuple([z.number().finite(), z.number().finite()])
const Vec3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()])

const ArchetypeEnum = z.enum(['straight', 'l-turn', 'u-turn', 'winder'])
const TurnEnum = z.enum(['left', 'right'])
const ConstructionStyleEnum = z.enum([
  'oak-stringer',
  'housed-box-oak',
  'mono-steel',
  'floating-cantilever',
  'poured-concrete',
  'pt-exterior-deck',
])
const GuardStyleEnum = z.enum([
  'square-picket',
  'turned-baluster',
  'stainless-cable',
  'frameless-glass',
  'flat-bar-modern',
  'craftsman-panel',
])
const TreadSpeciesEnum = z.enum([
  'white-oak',
  'red-oak',
  'walnut',
  'hard-maple',
  'douglas-fir',
  'concrete',
])
const StringerStockEnum = z.enum([
  '2x12',
  '2x10',
  'lvl-1.75x11.875',
  'mc12x10.6',
  'hss-6x4x0.25',
])
const SoffitKindEnum = z.enum([
  'half-inch-gypsum',
  'type-x-gypsum',
  'exposed-finished',
  'none',
])
const CodeEditionEnum = z.enum(['IRC-2024', 'IBC-2024'])
const RailSideEnum = z.enum(['left', 'right', 'both', 'none'])

export const stairsAgentTools: PluginAgentTools = {
  pluginId: 'krusch:stairs',
  apiVersion: 1,
  version: '0.1.0',
  skills: [
    {
      name: 'pascal-stairs-engineering',
      summary:
        'Solve bay-constrained IRC R311.7 / IBC 1011 multi-flight stairs, project 6\'-8" slab cutouts, frame R502.10 LVL trimmers, and export CSI Div 05/06 BOMs.',
      body: [
        '## Architectural Stairs, Balustrades & Stairwell Framing (`krusch:stairs`)',
        '',
        '1. Measure stairwell bay `(bayLengthM, bayWidthM)` and floor-to-floor `totalRiseM` before placing stairs.',
        '2. Call `stairs_solve_and_place` (`straight`, `l-turn`, `u-turn`, `winder`) with `cutHeadroomOpening: true` to solve zero-variance risers, cut `SlabNode.holes`, and frame `stairs:trimmer-header`.',
        '3. Call `stairs_place_balcony_guard` to protect open 2F stairwell galleries (`IRC R312.1`).',
        '4. Always run `stairs_audit_irc` and resolve any `STR-IRC-00..11` findings before finalizing.',
      ].join('\n'),
    },
  ],
  tools: [
    {
      name: 'stairs_solve_and_place',
      title: 'Solve & place IRC/IBC multi-flight staircase',
      description:
        'Deterministically solve riser/tread/landing geometry for straight, L-turn, U-turn switchback, or winder stairs, place StairNode + StairSegmentNode[] + stairs:assembly, and optionally cut the 6\'-8" upper slab headroom opening with doubled LVL trimmer/header framing.',
      runsIn: 'operation',
      input: {
        levelId: z.string().optional(),
        upperLevelId: z.string().optional(),
        name: z.string().optional(),
        layout: ArchetypeEnum.optional(),
        turn: TurnEnum.optional(),
        totalRiseM: z.number().positive(),
        widthM: z.number().positive().optional(),
        position: Vec3.optional(),
        rotation: z.number().finite().optional(),
        constructionStyle: ConstructionStyleEnum.optional(),
        guardStyle: GuardStyleEnum.optional(),
        treadSpecies: TreadSpeciesEnum.optional(),
        codeEdition: CodeEditionEnum.optional(),
        cutHeadroomOpening: z.boolean().optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    {
      name: 'stairs_autopopulate_scene',
      title: 'Auto-populate & certify building stairs, cutouts & gallery guards',
      description:
        'Scan multi-storey buildings in the scene, synthesize or upgrade compliant multi-flight stairs, project 6\'-8" upper SlabNode.holes & CeilingNode.holes cutouts, frame R502.10 LVL trimmer headers, and add 2F open-well gallery balustrades.',
      runsIn: 'operation',
      input: {
        codeEdition: CodeEditionEnum.optional(),
        constructionStyle: ConstructionStyleEnum.optional(),
        guardStyle: GuardStyleEnum.optional(),
        treadSpecies: TreadSpeciesEnum.optional(),
        underStairSoffit: SoffitKindEnum.optional(),
        cutUpperSlabOpenings: z.boolean().optional(),
        includeGalleryGuard: z.boolean().optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    {
      name: 'stairs_cut_headroom_opening',
      title: 'Project 6\'-8" headroom cutout into upper floor slab & ceiling',
      description:
        'Compute exact IRC R311.7.2 (2.032 m) vertical headroom clearance envelope along a stair and patch destination SlabNode.holes and CeilingNode.holes while preserving solid arrival walk-off slab.',
      runsIn: 'operation',
      input: {
        stairId: z.string().min(1),
        upperLevelId: z.string().optional(),
        slabThicknessM: z.number().positive().optional(),
        marginM: z.number().min(0).max(0.5).optional(),
        includeTrimmerHeader: z.boolean().optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    {
      name: 'stairs_place_balcony_guard',
      title: 'Place 2F open-well gallery or mezzanine guardrail',
      description:
        'Place a standalone stairs:guardrail balustrade run along open stairwell edges, mezzanines, or balconies with IRC R312.1 / IBC 1015 height and <4" sphere spacing.',
      runsIn: 'operation',
      input: {
        levelId: z.string().optional(),
        stairId: z.string().optional(),
        points: z.array(Vec2).min(2),
        elevationY: z.number().finite().optional(),
        heightM: z.number().min(0.86).max(1.5).optional(),
        guardStyle: GuardStyleEnum.optional(),
        treadSpecies: TreadSpeciesEnum.optional(),
        hasToeKick: z.boolean().optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    {
      name: 'stairs_configure_assembly',
      title: 'Configure stair construction, balustrade, species & soffit',
      description:
        'Update constructionStyle, guardStyle, treadSpecies, stringerStock, handrail/guard sides, cutaway split height, or R302.7 gypsum under-stair soffit on an existing stair.',
      runsIn: 'operation',
      input: {
        stairId: z.string().min(1),
        constructionStyle: ConstructionStyleEnum.optional(),
        guardStyle: GuardStyleEnum.optional(),
        treadSpecies: TreadSpeciesEnum.optional(),
        stringerStock: StringerStockEnum.optional(),
        openGuardSide: RailSideEnum.optional(),
        wallHandrailSide: RailSideEnum.optional(),
        underStairSoffit: SoffitKindEnum.optional(),
        codeEdition: CodeEditionEnum.optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    {
      name: 'stairs_audit_irc',
      title: 'Run 12-rule IRC R311.7 / R312.1 / IBC 1011 stair & envelope audit',
      description:
        'Deterministically audit all stairs and stairwell envelopes across STR-IRC-00..11 (egress presence, riser/tread bounds & uniformity, 6\'-8" headroom cutouts, walk-off slab, wall-slice collisions, handrails, guards, stringer throat depth, and R302.7 soffits).',
      runsIn: 'operation',
      input: {
        codeEdition: CodeEditionEnum.optional(),
        includeEnvelopeAudit: z.boolean().optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    {
      name: 'stairs_generate_schedule',
      title: 'Generate 5-table stair engineering schedule',
      description:
        'Generate complete Flight Geometry, Stringer & LVL Trimmer Framing, Handrails & Balustrades, 12-Rule Code Audit, and Priced BOM schedules.',
      runsIn: 'operation',
      rendersView: true,
      input: {
        codeEdition: CodeEditionEnum.optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    {
      name: 'stairs_export_bom',
      title: 'Export CSI Div 05/06/09 stair BOM (CSV, Markdown & pascal-bom/1.2)',
      description:
        'Compute itemized stair stringer, hardwood tread/riser, newel/balustrade, Simpson LSCZ/HUS210-2 hardware, and R302.7 gypsum soffit BOMs in CSV, Markdown, and PascalBomFragment format.',
      runsIn: 'operation',
      input: {
        format: z.enum(['all', 'csv', 'markdown', 'pascal-bom']).optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
  ],
}
