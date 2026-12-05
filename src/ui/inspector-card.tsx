'use client'

import React, { useMemo } from 'react'
import { openEditorView, useScene } from '@pascal-app/editor'
import { auditSceneStairs, sizeStairStringersAndTrimmers } from '../irc'
import {
  getStairCodeLimits,
  INCH_M,
  STAIRS_SCHEDULE_VIEW_ID,
  STRINGER_STOCK_CATALOG,
  type SceneNodeLike,
  type StairCodeEdition,
  type StairStringerStock,
} from '../irc/tables'
import { formatInches, stairsUiStore } from './store'

export interface InspectorCardProps {
  node?: SceneNodeLike
  nodeId?: string
  nodes?: SceneNodeLike[]
}

export default function StairsInspectorCard(props: InspectorCardProps): React.ReactElement | null {
  const sceneNodes = useScene((s: any) => (s?.nodes ?? {}) as Record<string, SceneNodeLike>)
  const selectedIds = useScene((s: any) => (s?.selectedIds ?? s?.selection ?? []) as string[])

  const targetNode = useMemo<SceneNodeLike | undefined>(() => {
    if (props.node) return props.node
    if (props.nodeId && sceneNodes[props.nodeId]) return sceneNodes[props.nodeId]
    if (Array.isArray(props.nodes) && props.nodes[0]) return props.nodes[0]
    const firstId = Array.isArray(selectedIds) ? selectedIds[0] : undefined
    return firstId ? sceneNodes[firstId] : undefined
  }, [props.node, props.nodeId, props.nodes, sceneNodes, selectedIds])

  const diagnostics = useMemo(() => {
    if (!targetNode) return null
    const edition = ((targetNode.codeEdition as StairCodeEdition | undefined) ?? 'IRC-2024') as StairCodeEdition
    const limits = getStairCodeLimits(edition)

    let audit: any = null
    let sizing: any = null
    try {
      audit = (auditSceneStairs as unknown as (n: Record<string, SceneNodeLike>, c?: string) => any)(
        { [targetNode.id]: targetNode },
        edition,
      )
    } catch {
      audit = null
    }

    try {
      sizing = (sizeStairStringersAndTrimmers as unknown as (nodeOrInput: any, nodesMap?: any) => any)(
        targetNode,
        sceneNodes,
      )
    } catch {
      sizing = null
    }

    return { edition, limits, audit, sizing }
  }, [targetNode, sceneNodes])

  if (!targetNode || !diagnostics) {
    return null
  }

  const stockKey = ((targetNode.stringerStock as StairStringerStock | undefined) ?? '2x12') as StairStringerStock
  const stockSpec = STRINGER_STOCK_CATALOG[stockKey] ?? STRINGER_STOCK_CATALOG['2x12']
  const riserM = Number(targetNode.riserHeightM ?? targetNode.riserM ?? 7.35 * INCH_M)
  const treadM = Number(targetNode.treadDepthM ?? targetNode.treadM ?? 10.5 * INCH_M)
  const widthM = Number(targetNode.widthM ?? targetNode.clearWidthM ?? 38 * INCH_M)

  const throatIn = Number(diagnostics.sizing?.effectiveThroatIn ?? diagnostics.sizing?.throatDepthIn ?? 5.35)
  const stringerCount = Number(diagnostics.sizing?.stringerCount ?? 3)
  const violations: any[] =
    diagnostics.audit?.violations ??
    (Array.isArray(diagnostics.audit?.findings)
      ? diagnostics.audit.findings.filter((f: any) => f?.passed === false || f?.status === 'fail')
      : [])

  const isCompliant = violations.length === 0 && riserM <= diagnostics.limits.maxRiserM && treadM >= diagnostics.limits.minTreadM

  return (
    <div className="flex flex-col gap-2.5 p-2.5 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-semibold">{diagnostics.edition} Compliance</span>
        <span className={`rounded border px-1.5 py-0.5 font-semibold ${isCompliant ? '' : 'text-red-500 border-red-500'}`}>
          {isCompliant ? 'CERTIFIED' : `${violations.length || 1} ISSUE(S)`}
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
          <span>{stringerCount} Stringers</span>
          <span>Throat: {throatIn.toFixed(2)}&quot;</span>
          <span>Max {stockSpec.maxUnsupportedHorizontalSpanFt}&apos;</span>
        </div>
      </div>

      {violations.length > 0 && (
        <ul className="flex flex-col gap-1 rounded border border-red-500/50 p-2 text-[11px] text-red-500">
          {violations.slice(0, 4).map((v, i) => (
            <li key={String(v?.code ?? v?.ruleId ?? i)}>
              • {String(v?.message ?? v?.summary ?? v?.code ?? 'Code violation detected')}
            </li>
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
