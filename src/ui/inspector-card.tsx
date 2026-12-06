'use client'

import React, { useMemo } from 'react'
import { openEditorView, useScene } from '@pascal-app/editor'
import {
  auditSceneStairs,
  collectOrderedStairSegments,
  computeWorldSegmentFootprints,
  sizeStairStringersAndTrimmers,
} from '../irc'
import {
  finiteOr,
  getStairCodeLimits,
  INCH_M,
  STAIR_CODE_EDITIONS,
  STAIRS_SCHEDULE_VIEW_ID,
  STRINGER_STOCK_CATALOG,
  type SceneNodeLike,
  type StairCodeEdition,
  type StairStringerStock,
} from '../irc/tables'
import { formatInches, stairsUiStore } from './store'

const EMPTY_NODES: Readonly<Record<string, SceneNodeLike>> = Object.freeze({})
const EMPTY_IDS: readonly string[] = Object.freeze([])

export interface InspectorCardProps {
  node?: SceneNodeLike
  nodeId?: string
  nodes?: SceneNodeLike[]
}

export default function StairsInspectorCard(props: InspectorCardProps): React.ReactElement | null {
  const sceneNodes = useScene(
    (s: any) => (s?.nodes as Readonly<Record<string, SceneNodeLike>> | undefined) ?? EMPTY_NODES,
  )
  const selectedIds = useScene(
    (s: any) => ((s?.selectedIds ?? s?.selection) as readonly string[] | undefined) ?? EMPTY_IDS,
  )

  const targetNode = useMemo<SceneNodeLike | undefined>(() => {
    if (props.node) return props.node
    if (
      typeof props.nodeId === 'string' &&
      Object.prototype.hasOwnProperty.call(sceneNodes, props.nodeId)
    ) {
      return sceneNodes[props.nodeId]
    }
    if (Array.isArray(props.nodes) && props.nodes[0]) return props.nodes[0]
    const firstId = Array.isArray(selectedIds) ? selectedIds[0] : undefined
    return typeof firstId === 'string' && Object.prototype.hasOwnProperty.call(sceneNodes, firstId)
      ? sceneNodes[firstId]
      : undefined
  }, [props.node, props.nodeId, props.nodes, sceneNodes, selectedIds])

  const diagnostics = useMemo(() => {
    if (!targetNode) return null
    const edition: StairCodeEdition =
      typeof targetNode.codeEdition === 'string' &&
      (STAIR_CODE_EDITIONS as readonly string[]).includes(targetNode.codeEdition)
        ? (targetNode.codeEdition as StairCodeEdition)
        : 'IRC-2024'
    const limits = getStairCodeLimits(edition)

    const linkedId =
      targetNode.type === 'stair'
        ? targetNode.id
        : typeof targetNode.targetStairId === 'string' && targetNode.targetStairId.length > 0
          ? targetNode.targetStairId
          : typeof targetNode.stairId === 'string' && targetNode.stairId.length > 0
            ? targetNode.stairId
            : ''
    const stairNode =
      targetNode.type === 'stair'
        ? targetNode
        : linkedId && Object.prototype.hasOwnProperty.call(sceneNodes, linkedId)
          ? sceneNodes[linkedId]
          : undefined

    const segs = stairNode ? collectOrderedStairSegments(stairNode, sceneNodes) : []
    const worldSegs =
      stairNode && segs.length > 0 ? computeWorldSegmentFootprints(stairNode, segs, 0) : []
    const flightSegs = worldSegs.filter((s) => s.segmentType !== 'landing')

    const riserM =
      flightSegs.length > 0
        ? Math.max(...flightSegs.map((s) => s.stepRiseM))
        : finiteOr(targetNode.stepRiseM ?? targetNode.riserHeightM, 7.35 * INCH_M)
    const treadM =
      flightSegs.length > 0
        ? Math.min(...flightSegs.map((s) => s.stepRunM))
        : finiteOr(targetNode.treadDepthM, 10.5 * INCH_M)
    const widthM =
      worldSegs.length > 0
        ? Math.min(...worldSegs.map((s) => s.width))
        : finiteOr(
            targetNode.width ?? targetNode.widthM ?? stairNode?.width,
            38 * INCH_M,
          )

    const rawStock = targetNode.stringerStock ?? stairNode?.stringerStock
    const preferredStock =
      typeof rawStock === 'string' &&
      Object.prototype.hasOwnProperty.call(STRINGER_STOCK_CATALOG, rawStock)
        ? (rawStock as StairStringerStock)
        : undefined

    let audit: ReturnType<typeof auditSceneStairs> | null = null
    try {
      const mergedNodes = Object.prototype.hasOwnProperty.call(sceneNodes, targetNode.id)
        ? sceneNodes
        : { ...sceneNodes, [targetNode.id]: targetNode }
      audit = auditSceneStairs(mergedNodes, { codeEdition: edition })
    } catch {
      audit = null
    }

    let sizing: ReturnType<typeof sizeStairStringersAndTrimmers> | null = null
    try {
      sizing = sizeStairStringersAndTrimmers({
        stairId: linkedId || targetNode.id,
        widthM,
        stepRiseM: riserM,
        treadDepthM: treadM,
        flights:
          flightSegs.length > 0
            ? flightSegs.map((f) => ({ lengthM: f.length, heightM: f.height }))
            : [{ lengthM: 3.5, heightM: 2.7432 }],
        ...(preferredStock ? { preferredStock } : {}),
      })
    } catch {
      sizing = null
    }

    const relevantFindings =
      audit?.findings.filter(
        (f) =>
          (linkedId && f.stairId === linkedId) ||
          f.nodeId === targetNode.id ||
          f.stairId === targetNode.id,
      ) ?? []

    return {
      edition,
      limits,
      audit,
      sizing,
      riserM,
      treadM,
      widthM,
      preferredStock,
      relevantFindings,
    }
  }, [targetNode, sceneNodes])

  if (!targetNode || !diagnostics) {
    return null
  }

  const stockKey: StairStringerStock =
    diagnostics.sizing?.stringerStock ?? diagnostics.preferredStock ?? '2x12'
  const stockSpec = Object.prototype.hasOwnProperty.call(STRINGER_STOCK_CATALOG, stockKey)
    ? STRINGER_STOCK_CATALOG[stockKey]
    : STRINGER_STOCK_CATALOG['2x12']
  const { riserM, treadM, widthM } = diagnostics
  const throatIn = finiteOr(diagnostics.sizing?.effectiveThroatIn, 5.35)
  const stringerCount = Math.max(1, Math.round(finiteOr(diagnostics.sizing?.stringerCount, 3)))
  const violations = diagnostics.relevantFindings.filter((f) => f.severity === 'error')

  const isFlightNode = targetNode.type === 'stair' || targetNode.type === 'stairs:assembly'
  const isCompliant =
    diagnostics.audit !== null &&
    violations.length === 0 &&
    (!isFlightNode ||
      (riserM <= diagnostics.limits.maxRiserM + 5e-4 &&
        riserM >= diagnostics.limits.minRiserM - 5e-4 &&
        treadM >= diagnostics.limits.minTreadM - 1e-3 &&
        widthM >= diagnostics.limits.minWidthM - 1e-3))

  const badgeLabel =
    diagnostics.audit === null
      ? 'AUDIT ERROR'
      : isCompliant
        ? 'CERTIFIED'
        : `${Math.max(1, violations.length)} ISSUE(S)`

  return (
    <div className="flex flex-col gap-2.5 p-2.5 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-semibold">{diagnostics.edition} Compliance</span>
        <span
          className={`rounded border px-1.5 py-0.5 font-semibold ${
            isCompliant ? '' : 'border-red-500 text-red-500'
          }`}
        >
          {badgeLabel}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-1.5 rounded border p-2">
        <div>
          <div className="opacity-65">Riser</div>
          <div className="font-medium">{formatInches(riserM)}</div>
          <div className="text-[10px] opacity-60">≤ {formatInches(diagnostics.limits.maxRiserM)}</div>
        </div>
        <div>
          <div className="opacity-65">Going</div>
          <div className="font-medium">{formatInches(treadM)}</div>
          <div className="text-[10px] opacity-60">≥ {formatInches(diagnostics.limits.minTreadM)}</div>
        </div>
        <div>
          <div className="opacity-65">Clear Width</div>
          <div className="font-medium">{formatInches(widthM)}</div>
          <div className="text-[10px] opacity-60">≥ {formatInches(diagnostics.limits.minWidthM)}</div>
        </div>
      </div>

      <div className="rounded border p-2">
        <div className="font-medium">Carriage &amp; Framing ({stockSpec.stock})</div>
        <div className="mt-1 flex items-center justify-between opacity-85">
          <span>{stringerCount} Stringer{stringerCount === 1 ? '' : 's'}</span>
          <span>Throat: {throatIn.toFixed(2)}&quot;</span>
          <span>Max {stockSpec.maxUnsupportedHorizontalSpanFt}&apos;</span>
        </div>
      </div>

      {violations.length > 0 && (
        <ul className="flex flex-col gap-1 rounded border border-red-500/50 p-2 text-[11px] text-red-500">
          {violations.slice(0, 4).map((v, i) => (
            <li key={`${v.code}-${i}`}>• {v.message}</li>
          ))}
        </ul>
      )}

      <button
        type="button"
        onClick={() => {
          stairsUiStore.setState({ activeScheduleTab: violations.length > 0 ? 'audit' : 'flights' })
          openEditorView(STAIRS_SCHEDULE_VIEW_ID)
        }}
        className="rounded border px-2.5 py-1 font-medium hover:opacity-90"
      >
        Inspect in Stairs Schedule
      </button>
    </div>
  )
}
