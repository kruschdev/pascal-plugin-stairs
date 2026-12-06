'use client'

import React, { useMemo } from 'react'
import { useScene } from '@pascal-app/editor'
import { auditSceneStairs, generateStairsBom, generateStairsSchedulePack } from '../irc'
import { finiteOr, STAIR_CODE_EDITIONS, type SceneNodeLike } from '../irc/tables'
import { formatUsd, type ScheduleTabId, stairsUiStore, useStairsUiStore } from './store'

const EMPTY_NODES: Readonly<Record<string, SceneNodeLike>> = Object.freeze({})

const TABS: ReadonlyArray<{ id: ScheduleTabId; label: string }> = [
  { id: 'flights', label: 'Flights & Geometry' },
  { id: 'framing', label: 'Stringers & LVL Trimmers' },
  { id: 'balustrades', label: 'Handrails & Balustrades' },
  { id: 'audit', label: 'IRC / IBC Audit' },
  { id: 'bom', label: 'Priced CSI BOM' },
]

function formatCellValue(col: string, val: unknown): string {
  if (val === null || val === undefined) return '-'
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '-'
    if (col.toLowerCase().includes('usd') || col.toLowerCase().includes('cost')) {
      return formatUsd(val)
    }
    return Number.isInteger(val) ? String(val) : val.toFixed(2)
  }
  if (typeof val === 'boolean') {
    return val ? 'PASS' : 'FAIL'
  }
  if (Array.isArray(val)) {
    return val.map((item) => String(item)).join(', ')
  }
  if (typeof val === 'object') {
    return JSON.stringify(val)
  }
  return String(val)
}

function renderDynamicRows(items: readonly unknown[]): React.ReactElement {
  if (!Array.isArray(items) || items.length === 0) {
    return <div className="p-4 text-xs opacity-70">No stair items found in current scene.</div>
  }
  const first = items[0]
  if (!first || typeof first !== 'object') {
    return <div className="p-4 text-xs opacity-70">No structured rows available.</div>
  }

  const colSet = new Set<string>()
  for (const row of items) {
    if (!row || typeof row !== 'object') continue
    for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
      if (v === null || v === undefined || typeof v !== 'object' || Array.isArray(v)) {
        colSet.add(k)
      }
    }
  }
  const columns = [...colSet]

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b opacity-75">
            {columns.map((col) => (
              <th key={col} className="px-2.5 py-2 font-semibold">
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((row, idx) => {
            const rec = row as Record<string, unknown>
            const rowKey = String(rec.id ?? rec.nodeId ?? rec.stairId ?? rec.sku ?? idx)
            return (
              <tr key={`${rowKey}-${idx}`} className="border-b last:border-b-0">
                {columns.map((col) => (
                  <td key={col} className="px-2.5 py-1.5">
                    {formatCellValue(col, rec[col])}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export default function StairsScheduleView(): React.ReactElement {
  const activeTab = useStairsUiStore((s) => s.activeScheduleTab)
  const codeEdition = useStairsUiStore((s) => s.codeEdition)
  const nodes = useScene(
    (s: any) => (s?.nodes as Readonly<Record<string, SceneNodeLike>> | undefined) ?? EMPTY_NODES,
  )

  const data = useMemo(() => {
    let pack: ReturnType<typeof generateStairsSchedulePack> | null = null
    let audit: ReturnType<typeof auditSceneStairs> | null = null
    let bom: ReturnType<typeof generateStairsBom> | null = null
    try {
      pack = generateStairsSchedulePack(nodes, { codeEdition })
    } catch {
      pack = null
    }
    try {
      audit = auditSceneStairs(nodes, { codeEdition })
    } catch {
      audit = null
    }
    try {
      bom = generateStairsBom(nodes)
    } catch {
      bom = null
    }

    const headersByStairId = new Map<string, SceneNodeLike>()
    for (const n of Object.values(nodes)) {
      if (n && n.type === 'stairs:trimmer-header' && n.visible !== false && typeof n.stairId === 'string') {
        headersByStairId.set(n.stairId, n)
      }
    }

    const framingRows = (pack?.flights ?? []).map((f) => {
      const hdr = headersByStairId.get(f.stairId)
      return {
        mark: f.mark,
        stairName: f.name,
        stringerStock: f.stringerStock,
        stringerCount: f.stringerCount,
        effectiveThroatIn: f.effectiveThroatIn,
        trimmerDesignation: String(hdr?.trimmerDesignation ?? '(2) 2x12 DF-L #1'),
        headerHangerSku: String(hdr?.headerHangerSku ?? hdr?.hangerSku ?? 'SIM-HUS210-2'),
        stringerConnectorSku: String(hdr?.stringerConnectorSku ?? 'SIM-LSCZ'),
        underStairSoffit: f.underStairSoffit,
      }
    })

    return { pack, audit, bom, framingRows }
  }, [nodes, codeEdition])

  const flights = data.pack?.flights ?? []
  const framing = data.framingRows
  const balustrades = data.pack?.guards ?? []
  const findings = data.audit?.findings ?? []
  const bomLines = data.bom?.items ?? []
  const grandTotalUsd = finiteOr(data.bom?.totalMaterialCostUsd, 0)

  const copyToClipboard = (content: string | undefined) => {
    if (!content || typeof navigator === 'undefined' || !navigator.clipboard) return
    void navigator.clipboard.writeText(content).catch(() => {})
  }

  return (
    <div className="flex h-full flex-col gap-3 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div>
          <h2 className="font-semibold text-base">Stairs Engineering Schedule &amp; Millwork BOM</h2>
          <p className="opacity-70">
            CSI Div 03/05/06/09 Takeoff • {flights.length} Flight Row(s) • Total{' '}
            {formatUsd(grandTotalUsd)}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {data.pack?.csv && (
            <button
              type="button"
              onClick={() => copyToClipboard(data.pack?.csv)}
              className="rounded border px-2 py-1 hover:opacity-90"
            >
              Copy CSV
            </button>
          )}
          {data.pack?.markdown && (
            <button
              type="button"
              onClick={() => copyToClipboard(data.pack?.markdown)}
              className="rounded border px-2 py-1 hover:opacity-90"
            >
              Copy Markdown
            </button>
          )}
          <select
            aria-label="Code Edition"
            value={codeEdition}
            onChange={(e) =>
              stairsUiStore.setState({ codeEdition: e.target.value as typeof codeEdition })
            }
            className="rounded border bg-transparent px-2 py-1"
          >
            {STAIR_CODE_EDITIONS.map((ed) => (
              <option key={ed} value={ed}>
                {ed}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b pb-2">
        {TABS.map((t) => {
          const isActive = activeTab === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => stairsUiStore.setState({ activeScheduleTab: t.id })}
              className={`rounded border px-3 py-1 font-medium ${
                isActive ? 'opacity-100 underline' : 'opacity-70'
              }`}
            >
              {t.label}
            </button>
          )
        })}
      </div>

      <div className="flex-1 overflow-auto rounded border">
        {activeTab === 'flights' && renderDynamicRows(flights)}
        {activeTab === 'framing' && renderDynamicRows(framing)}
        {activeTab === 'balustrades' && renderDynamicRows(balustrades)}
        {activeTab === 'audit' && renderDynamicRows(findings)}
        {activeTab === 'bom' && (
          <div className="flex flex-col">
            {renderDynamicRows(bomLines)}
            <div className="flex items-center justify-end border-t px-3 py-2 font-semibold">
              Grand Total: {formatUsd(grandTotalUsd)}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
