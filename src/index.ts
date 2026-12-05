/**
 * Main browser entry (`@kruschdev/pascal-plugin-stairs`).
 *
 * Exports the full Pascal Plugin API v1 surface (`pluginId: 'krusch:stairs'`):
 * - `stairsPlugin`: Core `Plugin` manifest (`apiVersion: 1`, 3 `stairs:*` node kinds + `InspectorExtension`)
 * - `stairsHostPanel`: Left-rail `EditorHostPanel`
 * - `stairsScheduleView`: Full-pane `EditorHostView` (Flights, Framing & Stringers, Balustrades, IRC/IBC Audit, Priced BOM)
 * - `stairsChatExtension`: `PluginChatExtension` (`/` actions + lazy tool result cards)
 */

import type { AnyNodeDefinition, InspectorExtension, Plugin } from '@pascal-app/core'
import type { EditorHostPanel, EditorHostView, PluginChatExtension } from '@pascal-app/editor'
import { stairsAssemblyRenderDefinition } from './nodes/assembly'
import { stairsGuardrailRenderDefinition } from './nodes/guardrail'
import {
  stairsAssemblyParametrics,
  stairsGuardrailParametrics,
  stairsTrimmerHeaderParametrics,
} from './nodes/parametrics'
import { stairsTrimmerHeaderRenderDefinition } from './nodes/trimmer-header'
import { STAIRS_PLUGIN_ID, STAIRS_SCHEDULE_VIEW_ID, stairsRenderPlugin } from './render'

export const stairsInspectorExtensions: InspectorExtension[] = [
  {
    id: `${STAIRS_PLUGIN_ID}:irc-diagnostics`,
    pluginId: STAIRS_PLUGIN_ID,
    kinds: ['stairs:assembly', 'stairs:guardrail', 'stairs:trimmer-header', 'stair'],
    icon: { kind: 'iconify', name: 'lucide:footprints' },
    title: 'IRC R311.7 / R312.1 Stair Engineering',
    component: () => import('./ui/inspector-card'),
  },
]

export const stairsAssemblyDefinition: AnyNodeDefinition = {
  ...stairsAssemblyRenderDefinition,
  snapProfile: 'structural' as const,
  parametrics: stairsAssemblyParametrics,
} as unknown as AnyNodeDefinition

export const stairsGuardrailDefinition: AnyNodeDefinition = {
  ...stairsGuardrailRenderDefinition,
  snapProfile: 'structural' as const,
  parametrics: stairsGuardrailParametrics,
} as unknown as AnyNodeDefinition

export const stairsTrimmerHeaderDefinition: AnyNodeDefinition = {
  ...stairsTrimmerHeaderRenderDefinition,
  snapProfile: 'structural' as const,
  parametrics: stairsTrimmerHeaderParametrics,
} as unknown as AnyNodeDefinition

export const stairsPlugin: Plugin = {
  ...stairsRenderPlugin,
  nodes: [
    stairsAssemblyDefinition,
    stairsGuardrailDefinition,
    stairsTrimmerHeaderDefinition,
  ],
  inspectorExtensions: stairsInspectorExtensions,
}

export const stairsHostPanel: EditorHostPanel = {
  id: `${STAIRS_PLUGIN_ID}:panel`,
  pluginId: STAIRS_PLUGIN_ID,
  label: 'Stairs',
  summary:
    'Bay-constrained IRC R311.7 / IBC 1011 multi-flight stair solver, 6\'-8" headroom cutouts, LVL stairwell trimmers, and priced millwork BOMs.',
  description:
    'Solve and certify straight, L-turn, U-turn switchback, and quarter-turn winder staircases with zero flight-to-flight riser variance, project exact 6\'-8" upper SlabNode.holes cutouts, frame stairwell openings with doubled LVL trimmers & Simpson LSCZ/HUS hardware, render cutaway-clean 3D balustrades across 6 architectural styles, and export CSI Div 05/06 priced BOMs.',
  category: 'MEP & Engineering',
  creator: {
    name: '@kruschdev',
    url: 'https://github.com/kruschdev',
  },
  pluginUrl: 'https://github.com/kruschdev/pascal-plugin-stairs',
  icon: { kind: 'iconify', name: 'lucide:footprints' },
  component: () => import('./ui/stairs-panel'),
  defaultInstalled: false,
}

export const stairsScheduleView: EditorHostView = {
  id: STAIRS_SCHEDULE_VIEW_ID,
  pluginId: STAIRS_PLUGIN_ID,
  label: 'Stairs Schedule',
  description:
    'Flights & Bay Geometry, Stringers & LVL Trimmer Headers, Handrails & Balustrades, 12-Rule IRC/IBC Code Audit, and Priced BOM.',
  icon: { kind: 'iconify', name: 'lucide:table' },
  component: () => import('./ui/schedule-view'),
  workspaces: ['edit'],
  defaultPinned: false,
}

export const stairsChatExtension: PluginChatExtension = {
  pluginId: STAIRS_PLUGIN_ID,
  cards: {
    stairs_solve_and_place: () => import('./ui/chat-card'),
    stairs_autopopulate_scene: () => import('./ui/chat-card'),
    stairs_cut_headroom_opening: () => import('./ui/chat-card'),
    stairs_place_balcony_guard: () => import('./ui/chat-card'),
    stairs_configure_assembly: () => import('./ui/chat-card'),
    stairs_audit_irc: () => import('./ui/chat-card'),
    stairs_generate_schedule: () => import('./ui/chat-card'),
    stairs_export_bom: () => import('./ui/chat-card'),
  },
}

export * from './render'
export * from './irc'
export {
  createStairsMaterialPool,
  getTreadMaterialForSpecies,
  type StairsMaterialPool,
  buildArchitecturalStair3D,
  buildBalustradeRun3D,
  buildTrimmerHeader3D,
  buildConnectorHardwareCad,
  type BuildArchitecturalStairOptions,
  type BuiltArchitecturalStair3D,
  STAIRS_CAD_CATALOG,
  type StairsCadCatalogEntry,
  buildArchitecturalRoofSegment3D,
  type RoofValleyClipConfig,
  type RoofMaterialSet,
  buildSceneTimberFraming3D,
  type CrawlspaceGirderSpec,
  type FramingBuildOptions,
  type TimberFramingResult,
} from './cad'
export { stairsAgentTools } from './agent-tools'
export { stairsAgentOperations } from './agent-operations'
