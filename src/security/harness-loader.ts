import fs from 'fs'
import path from 'path'
import defaultHarness from './security-harness.json'
import { SecurityHarness } from './types'

let cachedHarness: SecurityHarness | null = null

export function loadSecurityHarness(
  override?: Partial<SecurityHarness> | string
): SecurityHarness {
  let base: SecurityHarness

  if (typeof override === 'string') {
    const resolved = path.isAbsolute(override)
      ? override
      : path.resolve(/*turbopackIgnore: true*/ process.cwd(), override)
    const raw = fs.readFileSync(/*turbopackIgnore: true*/ resolved, 'utf-8')
    base = JSON.parse(raw) as SecurityHarness
  } else {
    if (!cachedHarness) {
      cachedHarness = structuredClone(defaultHarness) as SecurityHarness
    }
    base = structuredClone(cachedHarness)
  }

  if (override && typeof override === 'object') {
    return {
      ...base,
      ...override,
      l1: { ...base.l1, ...(override.l1 ?? {}) },
      l2: { ...base.l2, ...(override.l2 ?? {}) },
      l3: { ...base.l3, ...(override.l3 ?? {}) },
      l4: { ...base.l4, ...(override.l4 ?? {}) },
    }
  }

  return base
}

export function isSecurityEnabled(harness?: SecurityHarness): boolean {
  if (process.env.ENABLE_RAG_SECURITY === 'false') return false
  if (process.env.ENABLE_RAG_SECURITY === 'true') return true
  const resolved = harness ?? loadSecurityHarness()
  return resolved.enabled === true
}

export function resetHarnessCache() {
  cachedHarness = null
}
