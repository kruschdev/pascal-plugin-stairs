/**
 * Auto-derived Pascal Inspector Parametrics for all 3 `stairs:*` node kinds.
 *
 * Render-safe module (`INV-STR-01`): zero `@pascal-app/editor`, React, or Next.js imports.
 */

import type { ParametricDescriptor } from '@pascal-app/core'
import { getStairCodeLimits } from '../irc/tables'
import {
  RailSideModeEnum,
  StairArchetypeEnum,
  StairCodeEditionEnum,
  StairConstructionStyleEnum,
  StairGuardStyleEnum,
  StairStringerStockEnum,
  StairTreadSpeciesEnum,
  type StairsAssemblyNode,
  UnderStairSoffitKindEnum,
} from './assembly'
import { GuardrailSpeciesEnum, GuardrailStyleEnum, type StairsGuardrailNode } from './guardrail'
import {
  HeaderHangerSkuEnum,
  type StairsTrimmerHeaderNode,
  StringerConnectorSkuEnum,
  TrimmerHeaderDesignationEnum,
} from './trimmer-header'

export const stairsAssemblyParametrics: ParametricDescriptor<StairsAssemblyNode> = {
  groups: [
    {
      label: 'Archetype & Millwork System',
      fields: [
        { key: 'codeEdition', kind: 'enum', options: [...StairCodeEditionEnum.options], display: 'segmented' },
        { key: 'archetype', kind: 'enum', options: [...StairArchetypeEnum.options] },
        { key: 'constructionStyle', kind: 'enum', options: [...StairConstructionStyleEnum.options] },
        { key: 'treadSpecies', kind: 'enum', options: [...StairTreadSpeciesEnum.options] },
        { key: 'stringerStock', kind: 'enum', options: [...StairStringerStockEnum.options] },
        {
          key: 'underStairSoffit',
          kind: 'enum',
          label: 'Under-Stair Soffit (R302.7)',
          options: [...UnderStairSoffitKindEnum.options],
        },
      ],
    },
    {
      label: 'Handrails, Guards & Cutaway',
      fields: [
        { key: 'guardStyle', kind: 'enum', options: [...StairGuardStyleEnum.options] },
        { key: 'openGuardSide', kind: 'enum', options: [...RailSideModeEnum.options] },
        { key: 'wallHandrailSide', kind: 'enum', options: [...RailSideModeEnum.options] },
        { key: 'guardHeightM', kind: 'number', label: 'Guard Height', unit: 'm', min: 0.86, max: 1.5, step: 0.01 },
        { key: 'handrailHeightM', kind: 'number', label: 'Handrail Height', unit: 'm', min: 0.8636, max: 0.9652, step: 0.005 },
        { key: 'cutawayRailSplitY', kind: 'number', label: 'Cutaway Split Y', unit: 'm', min: 0.5, max: 5.0, step: 0.05 },
      ],
    },
  ],
  derive: (next, patch) => {
    const derived: Partial<StairsAssemblyNode> = {}
    if (patch.codeEdition !== undefined) {
      const lim = getStairCodeLimits(next.codeEdition)
      if (next.guardHeightM < lim.minGuardHeightM) {
        derived.guardHeightM = lim.minGuardHeightM
      }
    }
    if (patch.constructionStyle === 'poured-concrete' && patch.treadSpecies === undefined) {
      derived.treadSpecies = 'concrete'
    }
    return derived
  },
}

export const stairsGuardrailParametrics: ParametricDescriptor<StairsGuardrailNode> = {
  groups: [
    {
      label: '2F Gallery / Balcony Balustrade (IRC R312.1)',
      fields: [
        { key: 'guardStyle', kind: 'enum', options: [...GuardrailStyleEnum.options] },
        { key: 'treadSpecies', kind: 'enum', options: [...GuardrailSpeciesEnum.options] },
        { key: 'heightM', kind: 'number', label: 'Guard Height', unit: 'm', min: 0.86, max: 1.4, step: 0.01 },
        { key: 'postSpacingM', kind: 'number', label: 'Newel Post Spacing', unit: 'm', min: 0.6, max: 2.4, step: 0.05 },
        { key: 'elevationY', kind: 'number', label: 'Base Elev Y', unit: 'm', min: -4, max: 12, step: 0.05 },
      ],
    },
  ],
}

export const stairsTrimmerHeaderParametrics: ParametricDescriptor<StairsTrimmerHeaderNode> = {
  groups: [
    {
      label: 'Stairwell Opening Framing (IRC R502.10)',
      fields: [
        { key: 'trimmerDesignation', kind: 'enum', options: [...TrimmerHeaderDesignationEnum.options] },
        { key: 'headerDesignation', kind: 'enum', options: [...TrimmerHeaderDesignationEnum.options] },
        { key: 'stringerConnectorSku', kind: 'enum', options: [...StringerConnectorSkuEnum.options], display: 'segmented' },
        { key: 'headerHangerSku', kind: 'enum', options: [...HeaderHangerSkuEnum.options], display: 'segmented' },
        { key: 'stringerCount', kind: 'number', min: 1, max: 8, step: 1 },
        { key: 'slabThicknessM', kind: 'number', unit: 'm', min: 0.1, max: 0.8, step: 0.01 },
      ],
    },
  ],
}
