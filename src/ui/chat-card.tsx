'use client'

import React from 'react'
import { type ChatToolCardProps, openEditorView } from '@pascal-app/editor'
import { STAIRS_PLUGIN_ID, STAIRS_SCHEDULE_VIEW_ID } from '../irc/tables'
import { formatUsd, type ScheduleTabId, stairsUiStore } from './store'

const TOOL_LABELS: Readonly<Record<string, { title: string; tab: ScheduleTabId }>> = {
  stairs_solve_and_place: { title: 'Staircase Solved & Placed', tab: 'flights' },
  stairs_autopopulate_scene: { title: 'Scene Stairs Auto-Populated', tab: 'flights' },
  stairs_cut_headroom_opening: { title: '6\'-8" Headroom Slab Opening Cut', tab: 'framing' },
  stairs_place_balcony_guard: { title: 'Balcony Guardrail Placed', tab: 'balustrades' },
  stairs_configure_assembly: { title: 'Stair Assembly Configured', tab: 'flights' },
  stairs_audit_irc: { title: 'IRC / IBC Stair Code Audit', tab: 'audit' },
  stairs_generate_schedule: { title: 'Stair Engineering Schedule', tab: 'flights' },
  stairs_export_bom: { title: 'CSI Millwork & Framing BOM', tab: 'bom' },
}

function extractResultObject(props: Record<string, unknown>): Record<string, unknown> {
  const raw = props.result ?? props.output ?? props.data ?? {}
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : { text: raw }
    } catch {
      return { text: raw }
    }
  }
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
}

export default function StairsChatCard(props: ChatToolCardProps): React.ReactElement {
  const rawProps = props as unknown as Record<string, unknown>
  const toolName = String(rawProps.toolName ?? rawProps.name ?? 'stairs_solve_and_place')
  const meta = Object.prototype.hasOwnProperty.call(TOOL_LABELS, toolName)
    ? TOOL_LABELS[toolName]!
    : { title: 'Stairs Engineering Result', tab: 'flights' as ScheduleTabId }

  const payload = extractResultObject(rawProps)
  const inner =
    payload.data && typeof payload.data === 'object'
      ? (payload.data as Record<string, unknown>)
      : payload

  const summaryText =
    typeof payload.text === 'string'
      ? payload.text
      : typeof payload.summary === 'string'
        ? payload.summary
        : typeof payload.message === 'string'
          ? payload.message
          : null

  const rawCost =
    inner.totalMaterialCostUsd ??
    inner.totalCostUsd ??
    inner.grandTotalUsd ??
    payload.totalMaterialCostUsd ??
    payload.totalCostUsd
  const totalCost = typeof rawCost === 'number' && Number.isFinite(rawCost) ? rawCost : null

  const passStatus =
    typeof inner.passed === 'boolean'
      ? inner.passed
      : typeof inner.compliant === 'boolean'
        ? inner.compliant
        : typeof inner.errorCount === 'number'
          ? inner.errorCount === 0
          : typeof inner.auditErrorCount === 'number'
            ? inner.auditErrorCount === 0
            : typeof payload.passed === 'boolean'
              ? payload.passed
              : null

  const metrics: Array<{ label: string; value: string }> = []
  const archetype = inner.archetype ?? inner.layout
  if (typeof archetype === 'string') {
    metrics.push({ label: 'Archetype', value: archetype })
  }
  const risers = inner.totalSteps ?? inner.totalRisers
  if (typeof risers === 'number' && Number.isFinite(risers)) {
    metrics.push({ label: 'Risers', value: String(risers) })
  }
  const stepRiseIn = inner.stepRiseIn ?? inner.riserHeightIn
  if (typeof stepRiseIn === 'number' && Number.isFinite(stepRiseIn)) {
    metrics.push({ label: 'Riser', value: `${stepRiseIn.toFixed(2)}"` })
  }
  const treadDepthIn = inner.treadDepthIn
  if (typeof treadDepthIn === 'number' && Number.isFinite(treadDepthIn)) {
    metrics.push({ label: 'Going', value: `${treadDepthIn.toFixed(2)}"` })
  }
  if (totalCost !== null) {
    metrics.push({ label: 'Est. BOM', value: formatUsd(totalCost) })
  }

  return (
    <div data-plugin-id={STAIRS_PLUGIN_ID} className="flex flex-col gap-2 rounded border p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold">{meta.title}</div>
        {passStatus !== null && (
          <span
            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
              passStatus ? '' : 'border-red-500 text-red-500'
            }`}
          >
            {passStatus ? 'IRC/IBC PASS' : 'NEEDS REVIEW'}
          </span>
        )}
      </div>

      {summaryText && <p className="opacity-85">{summaryText}</p>}

      {metrics.length > 0 && (
        <div className="grid grid-cols-3 gap-1.5 rounded border p-2">
          {metrics.map((m) => (
            <div key={m.label}>
              <div className="text-[10px] opacity-65">{m.label}</div>
              <div className="font-medium">{m.value}</div>
            </div>
          ))}
        </div>
      )}

      <div className="flex justify-end pt-0.5">
        <button
          type="button"
          onClick={() => {
            stairsUiStore.setState({ activeScheduleTab: meta.tab })
            openEditorView(STAIRS_SCHEDULE_VIEW_ID)
          }}
          className="rounded border px-2.5 py-1 font-medium hover:opacity-90"
        >
          Open Stairs Schedule
        </button>
      </div>
    </div>
  )
}
