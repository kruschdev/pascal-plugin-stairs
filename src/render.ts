/**
 * Read-only viewer entry (`@kruschdev/pascal-plugin-stairs/render`).
 * Same plugin ID (`krusch:stairs`), contract version, schemas, defaults, 3D geometry,
 * and 2D floorplan symbols as `stairsPlugin`, with ZERO imports from `@pascal-app/editor` or `next`.
 */

import type { AnyNodeDefinition, Plugin } from '@pascal-app/core'
import { STAIRS_PLUGIN_ID, STAIRS_SCHEDULE_VIEW_ID } from './irc/tables'
import { stairsAssemblyRenderDefinition } from './nodes/assembly'
import { stairsGuardrailRenderDefinition } from './nodes/guardrail'
import { stairsTrimmerHeaderRenderDefinition } from './nodes/trimmer-header'

export { STAIRS_PLUGIN_ID, STAIRS_SCHEDULE_VIEW_ID }

export const stairsRenderPlugin: Plugin = {
  id: STAIRS_PLUGIN_ID,
  apiVersion: 1,
  nodes: [
    stairsAssemblyRenderDefinition as unknown as AnyNodeDefinition,
    stairsGuardrailRenderDefinition as unknown as AnyNodeDefinition,
    stairsTrimmerHeaderRenderDefinition as unknown as AnyNodeDefinition,
  ],
}

export {
  StairsAssemblyNode,
  stairsAssemblyRenderDefinition,
  buildStairsAssemblyGeometry,
  buildStairsAssemblyFloorplan,
  getStairsAssemblyPorts,
} from './nodes/assembly'

export {
  StairsGuardrailNode,
  stairsGuardrailRenderDefinition,
  buildStairsGuardrailGeometry,
  buildStairsGuardrailFloorplan,
  getStairsGuardrailPorts,
} from './nodes/guardrail'

export {
  StairsTrimmerHeaderNode,
  stairsTrimmerHeaderRenderDefinition,
  buildStairsTrimmerHeaderGeometry,
  buildStairsTrimmerHeaderFloorplan,
  getStairsTrimmerHeaderPorts,
} from './nodes/trimmer-header'
