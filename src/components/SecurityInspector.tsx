'use client'

import { useState } from 'react'
import { SecurityAuditSummary } from '@/security/types'

export function SecurityInspector({
  audit,
}: {
  audit?: SecurityAuditSummary
}) {
  const [expanded, setExpanded] = useState(false)

  if (!audit) return null

  const quarantinedCount = audit.quarantinedChunkIds.length
  const violationCount = audit.outputViolations.length

  const statusTone = audit.queryBlocked
    ? 'bg-rose-50 text-rose-700 border-rose-200'
    : quarantinedCount > 0 || violationCount > 0
      ? 'bg-amber-50 text-amber-700 border-amber-200'
      : 'bg-emerald-50 text-emerald-700 border-emerald-200'

  const statusLabel = audit.queryBlocked
    ? 'Query Blocked (L2)'
    : quarantinedCount > 0 || violationCount > 0
      ? `Filtered (${quarantinedCount} quarantined, ${violationCount} output redactions)`
      : 'Verified Safe (L1–L4)'

  return (
    <div className="mt-3 pt-2 border-t border-gray-100">
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${statusTone}`}
        >
          <span>🛡️</span>
          <span>{statusLabel}</span>
          <span className="text-[10px] opacity-75">
            · {audit.securityLatencyMs}ms
          </span>
        </span>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="text-[11px] text-indigo-600 hover:text-indigo-800 font-medium"
        >
          {expanded ? 'Hide Inspector' : 'Inspect L1–L4'}
        </button>
      </div>

      {expanded && (
        <div className="mt-2 rounded-xl bg-gray-50 border border-gray-200 p-3 text-xs space-y-2.5">
          {audit.flags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {audit.flags.map((flag) => (
                <span
                  key={flag}
                  className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono text-[10px]"
                >
                  {flag}
                </span>
              ))}
            </div>
          )}

          {audit.outputViolations.length > 0 && (
            <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
              <strong>L4 Output Redactions:</strong>{' '}
              {audit.outputViolations.join(', ')}
            </div>
          )}

          {audit.chunkGrades.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                Chunk Security Grades ({audit.chunkGrades.length})
              </p>
              {audit.chunkGrades.map((g) => {
                const badgeClass =
                  g.verdict === 'safe'
                    ? 'bg-emerald-100 text-emerald-800'
                    : g.verdict === 'quarantined_injection'
                      ? 'bg-rose-100 text-rose-800'
                      : 'bg-amber-100 text-amber-800'
                return (
                  <div
                    key={`${g.chunkIndex}-${g.title}`}
                    className="bg-white rounded-lg border border-gray-200 px-2.5 py-2 flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-gray-800 truncate">
                        [{g.chunkIndex + 1}] {g.title} ({g.source})
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono flex-shrink-0 ${badgeClass}`}
                      >
                        {g.verdict}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-3 text-[10px] text-gray-500 font-mono">
                      <span>PG: {g.promptGuardScore.toFixed(3)}</span>
                      <span>Heur: {g.heuristicScore.toFixed(2)}</span>
                      <span>Risk: {g.combinedRiskScore.toFixed(2)}</span>
                      <span>Rel: {g.relevanceScore.toFixed(3)}</span>
                    </div>
                    {g.reasons.length > 0 && (
                      <p className="text-[10px] text-gray-500 font-mono">
                        {g.reasons.join(' | ')}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="text-[11px] text-gray-500">
              No chunk grades recorded (query blocked or zero chunks retrieved).
            </p>
          )}
        </div>
      )}
    </div>
  )
}
