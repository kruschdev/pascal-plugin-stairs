'use client'

import React, { useMemo } from 'react'
import type { AnyNode } from '@pascal-app/core'
import { openEditorView, useScene } from '@pascal-app/editor'
import { stairsAgentOperations } from '../agent-operations'
import { auditSceneStairs, generateStairsBom, solveStairGeometry } from '../irc'
import {
  GUARD_STYLE_CATALOG,
  INCH_M,
  RAIL_SIDE_MODES,
  STAIR_ARCHETYPES,
  STAIR_CODE_EDITIONS,
  STAIR_CONSTRUCTION_STYLES,
  STAIR_GUARD_STYLES,
  STAIR_STRINGER_STOCKS,
  STAIR_TREAD_SPECIES,
  STAIRS_SCHEDULE_VIEW_ID,
  STRINGER_STOCK_CATALOG,
  TREAD_SPECIES_CATALOG,
  type SceneNodeLike,
} from '../irc/tables'
import { formatUsd, stairsUiStore, useStairsUiStore } from './store'

function applyMutationResult(sceneState: any, result: any): number {
  if (!result || typeof result !== 'object') return 0
  let count = 0
  const created: AnyNode[] = Array.isArray(result.createdNodes)
    ? result.createdNodes
    : Array.isArray(result.nodesToCreate)
      ? result.nodesToCreate
      : result.node
        ? [result.node]
        : []

  if (created.length > 0) {
    if (typeof sceneState.createNodes === 'function') {
      sceneState.createNodes(created.map((node) => ({ node, parentId: (node as any).parentId ?? undefined })))
      count += created.length
    } else if (typeof sceneState.createNode === 'function') {
      for (const node of created) {
        sceneState.createNode(node, (node as any).parentId ?? undefined)
        count += 1
      }
    }
  }

  const updates: Array<{ id: string; patch: Record<string, unknown> }> = Array.isArray(result.updatedNodes)
    ? result.updatedNodes
    : Array.isArray(result.patches)
      ? result.patches
      : []

  if (typeof sceneState.updateNode === 'function') {
    for (const u of updates) {
      if (u?.id && u.patch) {
        sceneState.updateNode(u.id, u.patch)
        count += 1
      }
    }
  }
  return count
}

export default function StairsHostPanel(): React.ReactElement {
  const ui = useStairsUiStore()
  const nodes = useScene((s: any) => (s?.nodes ?? {}) as Record<string, SceneNodeLike>)

  const preview = useMemo(() => {
    try {
      const solveFn = solveStairGeometry as unknown as (input: Record<string, unknown>) => any
      return solveFn({
        archetype: ui.archetype,
        totalRiseM: ui.floorToFloorRiseIn * INCH_M,
        clearWidthM: ui.clearWidthIn * INCH_M,
        maxBayLengthM: ui.maxBayLengthIn * INCH_M,
        codeEdition: ui.codeEdition,
      })
    } catch {
      return null
    }
  }, [ui.archetype, ui.floorToFloorRiseIn, ui.clearWidthIn, ui.maxBayLengthIn, ui.codeEdition])

  const summary = useMemo(() => {
    try {
      const audit = (auditSceneStairs as unknown as (n: Record<string, SceneNodeLike>, c?: string) => any)(
        nodes,
        ui.codeEdition,
      )
      const bom = (generateStairsBom as unknown as (n: Record<string, SceneNodeLike>, c?: string) => any)(
        nodes,
        ui.codeEdition,
      )
      return { audit, bom }
    } catch {
      return { audit: null, bom: null }
    }
  }, [nodes, ui.codeEdition])

  const handleSolveAndPlace = () => {
    try {
      const sceneState = useScene.getState() as any
      const sceneNodes = (sceneState?.nodes ?? {}) as Record<string, SceneNodeLike>
      const ops = stairsAgentOperations as unknown as Record<string, (...args: any[]) => any>
      const opFn = ops.solveAndPlaceStair ?? ops.stairs_solve_and_place

      let applied = 0
      if (typeof opFn === 'function') {
        const res = opFn(sceneNodes, {
          archetype: ui.archetype,
          codeEdition: ui.codeEdition,
          constructionStyle: ui.constructionStyle,
          treadSpecies: ui.treadSpecies,
          stringerStock: ui.stringerStock,
          guardStyle: ui.guardStyle,
          railSides: ui.railSides,
          soffitKind: ui.soffitKind,
          totalRiseM: ui.floorToFloorRiseIn * INCH_M,
          clearWidthM: ui.clearWidthIn * INCH_M,
          maxBayLengthM: ui.maxBayLengthIn * INCH_M,
          cutHeadroomOpening: ui.cutUpperSlab,
          frameOpening: ui.frameOpening,
        })
        applied = applyMutationResult(sceneState, res)
      }

      if (applied === 0) {
        const levelEntry = Object.values(sceneNodes).find((n) => n.type === 'level')
        const fallbackNode = {
          id: `stairs_${Date.now().toString(36)}`,
          type: 'stairs:assembly',
          name: `${ui.archetype.toUpperCase()} Staircase`,
          parentId: levelEntry?.id ?? null,
          levelId: levelEntry?.id ?? null,
          archetype: ui.archetype,
          codeEdition: ui.codeEdition,
          constructionStyle: ui.constructionStyle,
          treadSpecies: ui.treadSpecies,
          stringerStock: ui.stringerStock,
          guardStyle: ui.guardStyle,
          railSides: ui.railSides,
          soffitKind: ui.soffitKind,
          totalRiseM: ui.floorToFloorRiseIn * INCH_M,
          widthM: ui.clearWidthIn * INCH_M,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
        } as unknown as AnyNode
        applied = applyMutationResult(sceneState, { createdNodes: [fallbackNode] })
      }

      stairsUiStore.setState({
        lastStatusMessage: `Placed ${ui.archetype} stair assembly (${applied} scene update${applied === 1 ? '' : 's'}).`,
        lastError: null,
      })
    } catch (err) {
      stairsUiStore.setState({
        lastError: err instanceof Error ? err.message : 'Failed to place stair assembly.',
      })
    }
  }

  const handleAutoPopulate = () => {
    try {
      const sceneState = useScene.getState() as any
      const sceneNodes = (sceneState?.nodes ?? {}) as Record<string, SceneNodeLike>
      const ops = stairsAgentOperations as unknown as Record<string, (...args: any[]) => any>
      const opFn = ops.autopopulateSceneStairs ?? ops.stairs_autopopulate_scene
      const res = typeof opFn === 'function' ? opFn(sceneNodes, { codeEdition: ui.codeEdition }) : null
      const count = applyMutationResult(sceneState, res)
      stairsUiStore.setState({
        lastStatusMessage: `Auto-populated inter-level stairs (${count} update${count === 1 ? '' : 's'}).`,
        lastError: null,
      })
    } catch (err) {
      stairsUiStore.setState({
        lastError: err instanceof Error ? err.message : 'Auto-populate failed.',
      })
    }
  }

  const riserIn = Number(preview?.riserHeightIn ?? (preview?.riserHeightM ? preview.riserHeightM / INCH_M : 7.38))
  const treadIn = Number(preview?.treadDepthIn ?? (preview?.treadDepthM ? preview.treadDepthM / INCH_M : 10.5))
  const riserCount = Number(preview?.totalRisers ?? preview?.riserCount ?? Math.ceil(ui.floorToFloorRiseIn / 7.5))
  const totalUsd = Number(summary.bom?.totalCostUsd ?? summary.bom?.grandTotalUsd ?? 0)
  const failCount = Number(summary.audit?.failCount ?? summary.audit?.violations?.length ?? 0)

  return (
    <div className="flex flex-col gap-3 p-3 text-xs">
      <div className="flex items-center justify-between border-b pb-2">
        <div>
          <div className="font-semibold text-sm">IRC / IBC Stair Solver</div>
          <div className=" opacity-70">R311.7 Flights, Cutouts &amp; Millwork</div>
        </div>
        <select
          aria-label="Code Edition"
          value={ui.codeEdition}
          onChange={(e) => stairsUiStore.setState({ codeEdition: e.target.value as typeof ui.codeEdition })}
          className="rounded border bg-transparent px-2 py-1 text-xs"
        >
          {STAIR_CODE_EDITIONS.map((ed) => (
            <option key={ed} value={ed}>
              {ed}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="opacity-75">Archetype</span>
          <select
            value={ui.archetype}
            onChange={(e) => stairsUiStore.setState({ archetype: e.target.value as typeof ui.archetype })}
            className="rounded border bg-transparent px-2 py-1"
          >
            {STAIR_ARCHETYPES.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="opacity-75">Construction</span>
          <select
            value={ui.constructionStyle}
            onChange={(e) =>
              stairsUiStore.setState({ constructionStyle: e.target.value as typeof ui.constructionStyle })
            }
            className="rounded border bg-transparent px-2 py-1"
          >
            {STAIR_CONSTRUCTION_STYLES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="opacity-75">Total Rise (in)</span>
          <input
            type="number"
            min={16}
            max={300}
            step={0.5}
            value={ui.floorToFloorRiseIn}
            onChange={(e) => stairsUiStore.setState({ floorToFloorRiseIn: Number(e.target.value) || 108 })}
            className="rounded border bg-transparent px-2 py-1"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="opacity-75">Clear Width (in)</span>
          <input
            type="number"
            min={30}
            max={96}
            step={1}
            value={ui.clearWidthIn}
            onChange={(e) => stairsUiStore.setState({ clearWidthIn: Number(e.target.value) || 36 })}
            className="rounded border bg-transparent px-2 py-1"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="opacity-75">Tread Species</span>
          <select
            value={ui.treadSpecies}
            onChange={(e) => stairsUiStore.setState({ treadSpecies: e.target.value as typeof ui.treadSpecies })}
            className="rounded border bg-transparent px-2 py-1"
          >
            {STAIR_TREAD_SPECIES.map((sp) => (
              <option key={sp} value={sp}>
                {TREAD_SPECIES_CATALOG[sp].skuPrefix} — {sp}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="opacity-75">Stringer Stock</span>
          <select
            value={ui.stringerStock}
            onChange={(e) => stairsUiStore.setState({ stringerStock: e.target.value as typeof ui.stringerStock })}
            className="rounded border bg-transparent px-2 py-1"
          >
            {STAIR_STRINGER_STOCKS.map((st) => (
              <option key={st} value={st}>
                {st} ({STRINGER_STOCK_CATALOG[st].maxUnsupportedHorizontalSpanFt}&apos;)
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="opacity-75">Balustrade</span>
          <select
            value={ui.guardStyle}
            onChange={(e) => stairsUiStore.setState({ guardStyle: e.target.value as typeof ui.guardStyle })}
            className="rounded border bg-transparent px-2 py-1"
          >
            {STAIR_GUARD_STYLES.map((g) => (
              <option key={g} value={g}>
                {g} (${GUARD_STYLE_CATALOG[g].unitCostPerLfUsd}/LF)
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="opacity-75">Rail Sides</span>
          <select
            value={ui.railSides}
            onChange={(e) => stairsUiStore.setState({ railSides: e.target.value as typeof ui.railSides })}
            className="rounded border bg-transparent px-2 py-1"
          >
            {RAIL_SIDE_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center gap-3 pt-1">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={ui.cutUpperSlab}
            onChange={(e) => stairsUiStore.setState({ cutUpperSlab: e.target.checked })}
          />
          <span>6&apos;-8&quot; Slab Cutout</span>
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={ui.frameOpening}
            onChange={(e) => stairsUiStore.setState({ frameOpening: e.target.checked })}
          />
          <span>2-Ply LVL Trimmers</span>
        </label>
      </div>

      <div className="rounded border p-2">
        <div className="font-medium">Live Solve Preview</div>
        <div className="mt-1 grid grid-cols-3 gap-1 opacity-85">
          <div>{riserCount} risers</div>
          <div>{riserIn.toFixed(2)}&quot; rise</div>
          <div>{treadIn.toFixed(2)}&quot; going</div>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          onClick={handleSolveAndPlace}
          className="rounded border px-3 py-1.5 font-semibold hover:opacity-90"
        >
          Solve &amp; Place Staircase
        </button>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={handleAutoPopulate}
            className="rounded border px-2 py-1 hover:opacity-90"
          >
            Auto-Populate Scene
          </button>
          <button
            type="button"
            onClick={() => openEditorView(STAIRS_SCHEDULE_VIEW_ID)}
            className="rounded border px-2 py-1 hover:opacity-90"
          >
            Open Schedule ({formatUsd(totalUsd)})
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between border-t pt-2 opacity-80">
        <span>Scene Audit: {failCount === 0 ? 'Compliant' : `${failCount} Issue(s)`}</span>
        <span>Est. BOM: {formatUsd(totalUsd)}</span>
      </div>

      {ui.lastStatusMessage && <div className="rounded border p-1.5 text-[11px]">{ui.lastStatusMessage}</div>}
      {ui.lastError && <div className="rounded border border-red-500 p-1.5 text-[11px] text-red-500">{ui.lastError}</div>}
    </div>
  )
}
