'use client'

import React, { useMemo } from 'react'
import { useScene } from '@pascal-app/editor'
import { auditSceneStairs, generateStairsBom, generateStairsSchedulePack } from '../irc'
import { STAIR_CODE_EDITIONS, type SceneNodeLike } from '../irc/tables'
import { formatUsd, type ScheduleTabId, stairsUiStore, useStairsUiStore } from './store'

const TABS: ReadonlyArray<{ id: ScheduleTabId; label: string }> = [
  { id: 'flights', label: 'Flights & Geometry' },
  { id: 'framing', label: 'Stringers & LVL Trimmers' },
  { id: 'balustrades', label: 'Handrails & Balustrades' },
  { id: 'audit', label: 'IRC / IBC Audit' },
  { id: 'bom', label: 'Priced CSI BOM' },
]

function renderDynamicRows(items: unknown[]): React.ReactElement {
  if (!Array.isArray(items) || items.length === 0) {
    return <div className="p-4 text-xs opacity-70">No stair items found in current scene.</div>
  }
  const first = items[0]
  if (!first || typeof first !== 'object') {
    return <div className="p-4 text-xs opacity-70">No structured rows available.</div>
  }
  const columns = Object.keys(first as Record<string, unknown>).filter(
    (k) => typeof (first as Record<string, unknown>)[k] !== 'object',
  )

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
            return (
              <tr key={String(rec.id ?? rec.sku ?? idx)} className="border-b last:border-b-0">
                {columns.map((col) => {
                  const val = rec[col]
                  const text =
                    typeof val === 'number'
                      ? col.toLowerCase().includes('usd') || col.toLowerCase().includes('cost')
                        ? formatUsd(val)
                        : Number.isInteger(val)
                          ? String(val)
                          : val.toFixed(2)
                      : typeof val === 'boolean'
                        ? val
                          ? 'PASS'
                          : 'FAIL'
                        : String(val ?? '—')
                  return (
                    <td key={col} className="px-2.5 py-1.5">
                      {text}
                    </td>
                  )
                })}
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
  const nodes = useScene((s: any) => (s?.nodes ?? {}) as Record<string, SceneNodeLike>)

  const data = useMemo(() => {
    try {
      const pack = (generateStairsSchedulePack as unknown as (n: Record<string, SceneNodeLike>, c?: string) => any)(
        nodes,
        codeEdition,
      )
      const audit = (auditSceneStairs as unknown as (n: Record<string, SceneNodeLike>, c?: string) => any)(
        nodes,
        codeEdition,
      )
      const bom = (generateStairsBom as unknown as (n: Record<string, SceneNodeLike>, c?: string) => any)(
        nodes,
        codeEdition,
      )
      return { pack, audit, bom }
    } catch {
      return { pack: null, audit: null, bom: null }
    }
  }, [nodes, codeEdition])

  const flights: unknown[] = data.pack?.flights ?? data.pack?.stairFlights ?? data.pack?.assemblies ?? []
  const framing: unknown[] = data.pack?.framing ?? data.pack?.stringersAndTrimmers ?? data.pack?.stringers ?? []
  const balustrades: unknown[] = data.pack?.balustrades ?? data.pack?.guardsAndRails ?? data.pack?.guardrails ?? []
  const findings: unknown[] = data.audit?.findings ?? data.audit?.checks ?? data.audit?.results ?? []
  const bomLines: unknown[] = data.bom?.lines ?? data.bom?.items ?? data.bom?.lineItems ?? []
  const grandTotalUsd = Number(data.bom?.totalCostUsd ?? data.bom?.grandTotalUsd ?? 0)

  return (
    <div className="flex h-full flex-col gap-3 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div>
          <h2 className="font-semibold text-base">Stairs Engineering Schedule &amp; Millwork BOM</h2>
          <p className="opacity-70">
            CSI Div 03/05/06/09 Takeoff • {flights.length} Flight Row(s) • Total {formatUsd(grandTotalUsd)}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Code Edition"
            value={codeEdition}
            onChange={(e) => stairsUiStore.setState({ codeEdition: e.target.value as typeof codeEdition })}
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
              className={`rounded border px-3 py-1 font-medium ${isActive ? 'opacity-100 underline' : 'opacity-70'}`}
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
