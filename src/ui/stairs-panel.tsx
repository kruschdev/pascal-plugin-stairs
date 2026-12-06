'use client'

import React, { useMemo } from 'react'
import type { AnyNode } from '@pascal-app/core'
import { openEditorView, useScene } from '@pascal-app/editor'
import { type AgentOperationResult, stairsAgentOperations } from '../agent-operations'
import { auditSceneStairs, generateStairsBom, solveStairGeometry } from '../irc'
import {
  finiteOr,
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

const EMPTY_NODES: Readonly<Record<string, SceneNodeLike>> = Object.freeze({})

function applyMutationResult(sceneState: any, result: AgentOperationResult | null): number {
  if (!result || !result.ok) return 0
  let count = 0

  const deletedIds = result.deletedNodeIds ?? result.changes?.delete ?? []
  if (deletedIds.length > 0) {
    if (typeof sceneState?.deleteNodes === 'function') {
      sceneState.deleteNodes(deletedIds)
      count += deletedIds.length
    } else if (typeof sceneState?.deleteNode === 'function') {
      for (const id of deletedIds) {
        sceneState.deleteNode(id)
        count += 1
      }
    }
  }

  const created = (result.createdNodes ?? result.changes?.create ?? []) as unknown as AnyNode[]
  if (created.length > 0) {
    if (typeof sceneState?.createNodes === 'function') {
      sceneState.createNodes(
        created.map((node) => ({ node, parentId: (node as any).parentId ?? undefined })),
      )
      count += created.length
    } else if (typeof sceneState?.createNode === 'function') {
      for (const node of created) {
        sceneState.createNode(node, (node as any).parentId ?? undefined)
        count += 1
      }
    }
  }

  const updates = result.updatedNodes ?? result.changes?.update ?? []
  if (typeof sceneState?.updateNode === 'function') {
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
  const nodes = useScene(
    (s: any) => (s?.nodes as Readonly<Record<string, SceneNodeLike>> | undefined) ?? EMPTY_NODES,
  )

  const preview = useMemo(() => {
    try {
      return solveStairGeometry({
        layout: ui.archetype,
        totalRiseM: ui.floorToFloorRiseIn * INCH_M,
        widthM: ui.clearWidthIn * INCH_M,
        codeEdition: ui.codeEdition,
      })
    } catch {
      return null
    }
  }, [ui.archetype, ui.floorToFloorRiseIn, ui.clearWidthIn, ui.codeEdition])

  const summary = useMemo(() => {
    let audit: ReturnType<typeof auditSceneStairs> | null = null
    let bom: ReturnType<typeof generateStairsBom> | null = null
    try {
      audit = auditSceneStairs(nodes, { codeEdition: ui.codeEdition })
    } catch {
      audit = null
    }
    try {
      bom = generateStairsBom(nodes)
    } catch {
      bom = null
    }
    return { audit, bom }
  }, [nodes, ui.codeEdition])

  const handleSolveAndPlace = () => {
    try {
      const sceneState = useScene.getState() as any
      const sceneNodes = (sceneState?.nodes ?? EMPTY_NODES) as Readonly<Record<string, SceneNodeLike>>
      const res = stairsAgentOperations.stairs_solve_and_place(sceneNodes, {
        layout: ui.archetype,
        codeEdition: ui.codeEdition,
        constructionStyle: ui.constructionStyle,
        treadSpecies: ui.treadSpecies,
        stringerStock: ui.stringerStock,
        guardStyle: ui.guardStyle,
        openGuardSide: ui.railSides,
        underStairSoffit: ui.soffitKind,
        totalRiseM: ui.floorToFloorRiseIn * INCH_M,
        widthM: ui.clearWidthIn * INCH_M,
        cutHeadroomOpening: ui.cutUpperSlab,
        includeTrimmerHeader: ui.frameOpening,
      })

      if (!res.ok) {
        stairsUiStore.setState({
          lastError: res.error ?? res.text,
          lastStatusMessage: null,
        })
        return
      }

      const applied = applyMutationResult(sceneState, res)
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
      const sceneNodes = (sceneState?.nodes ?? EMPTY_NODES) as Readonly<Record<string, SceneNodeLike>>
      const res = stairsAgentOperations.stairs_autopopulate_scene(sceneNodes, {
        codeEdition: ui.codeEdition,
        constructionStyle: ui.constructionStyle,
        guardStyle: ui.guardStyle,
        treadSpecies: ui.treadSpecies,
        underStairSoffit: ui.soffitKind,
        cutUpperSlabOpenings: ui.cutUpperSlab,
      })
      if (!res.ok) {
        stairsUiStore.setState({
          lastError: res.error ?? res.text,
          lastStatusMessage: null,
        })
        return
      }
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

  const riserIn = finiteOr(preview?.stepRiseIn, 7.38)
  const treadIn = finiteOr(preview?.treadDepthIn, 10.5)
  const riserCount = preview?.totalSteps ?? Math.max(1, Math.ceil(ui.floorToFloorRiseIn / 7.5))
  const totalUsd = finiteOr(summary.bom?.totalMaterialCostUsd, 0)
  const auditStatusText =
    summary.audit === null
      ? 'Audit Error'
      : summary.audit.errorCount === 0
        ? 'Compliant'
        : `${summary.audit.errorCount} Issue(s)`

  return (
    <div className="flex flex-col gap-3 p-3 text-xs">
      <div className="flex items-center justify-between border-b pb-2">
        <div>
          <div className="font-semibold text-sm">IRC / IBC Stair Solver</div>
          <div className="opacity-70">R311.7 Flights, Cutouts &amp; Millwork</div>
        </div>
        <select
          aria-label="Code Edition"
          value={ui.codeEdition}
          onChange={(e) =>
            stairsUiStore.setState({ codeEdition: e.target.value as typeof ui.codeEdition })
          }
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
            onChange={(e) =>
              stairsUiStore.setState({ archetype: e.target.value as typeof ui.archetype })
            }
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
            onChange={(e) => {
              const nextStyle = e.target.value as typeof ui.constructionStyle
              const nextStock: typeof ui.stringerStock =
                nextStyle === 'mono-steel' || nextStyle === 'floating-cantilever'
                  ? 'hss-6x4x0.25'
                  : nextStyle === 'poured-concrete'
                    ? 'mc12x10.6'
                    : nextStyle === 'housed-box-oak'
                      ? 'lvl-1.75x11.875'
                      : '2x12'
              const nextSpecies: typeof ui.treadSpecies =
                nextStyle === 'poured-concrete'
                  ? 'concrete'
                  : nextStyle === 'pt-exterior-deck'
                    ? 'douglas-fir'
                    : ui.treadSpecies === 'concrete'
                      ? 'white-oak'
                      : ui.treadSpecies
              stairsUiStore.setState({
                constructionStyle: nextStyle,
                stringerStock: nextStock,
                treadSpecies: nextSpecies,
              })
            }}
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
            onChange={(e) => {
              const raw = Number(e.target.value)
              const clamped = Number.isFinite(raw) ? Math.max(16, Math.min(300, raw)) : 108
              stairsUiStore.setState({ floorToFloorRiseIn: clamped })
            }}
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
            onChange={(e) => {
              const raw = Number(e.target.value)
              const clamped = Number.isFinite(raw) ? Math.max(30, Math.min(96, raw)) : 38
              stairsUiStore.setState({ clearWidthIn: clamped })
            }}
            className="rounded border bg-transparent px-2 py-1"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="opacity-75">Tread Species</span>
          <select
            value={ui.treadSpecies}
            onChange={(e) =>
              stairsUiStore.setState({ treadSpecies: e.target.value as typeof ui.treadSpecies })
            }
            className="rounded border bg-transparent px-2 py-1"
          >
            {STAIR_TREAD_SPECIES.map((sp) => (
              <option key={sp} value={sp}>
                {TREAD_SPECIES_CATALOG[sp].skuPrefix} - {sp}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="opacity-75">Stringer Stock</span>
          <select
            value={ui.stringerStock}
            onChange={(e) =>
              stairsUiStore.setState({ stringerStock: e.target.value as typeof ui.stringerStock })
            }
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
            onChange={(e) =>
              stairsUiStore.setState({ guardStyle: e.target.value as typeof ui.guardStyle })
            }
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
          <span className="opacity-75">Open Guard Side</span>
          <select
            value={ui.railSides}
            onChange={(e) =>
              stairsUiStore.setState({ railSides: e.target.value as typeof ui.railSides })
            }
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
        <span>Scene Audit: {auditStatusText}</span>
        <span>Est. BOM: {formatUsd(totalUsd)}</span>
      </div>

      {ui.lastStatusMessage && (
        <div className="rounded border p-1.5 text-[11px]">{ui.lastStatusMessage}</div>
      )}
      {ui.lastError && (
        <div className="rounded border border-red-500 p-1.5 text-[11px] text-red-500">
          {ui.lastError}
        </div>
      )}
    </div>
  )
}
