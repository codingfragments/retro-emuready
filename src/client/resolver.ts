import type {
  CpuInfo,
  DeviceInfo,
  EmulatorInfo,
  GpuInfo,
  PcOs,
  PerformanceScale,
  SocInfo,
  SystemInfo,
} from '../types.js'

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: string): boolean {
  return UUID_RE.test(value.trim())
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, ' ')
}

export function resolveSystemId(input: string, systems: SystemInfo[]): string {
  const trimmed = input.trim()
  if (isUuid(trimmed)) return trimmed

  const norm = normalize(trimmed)

  // 1. Exact key or name match
  const exact = systems.find(
    (s) => normalize(s.name) === norm || normalize(s.key) === norm || s.key.toLowerCase() === trimmed.toLowerCase(),
  )
  if (exact) return exact.id

  // 2. Substring match on name or key
  const partials = systems.filter(
    (s) => normalize(s.name).includes(norm) || normalize(s.key).includes(norm),
  )
  if (partials.length === 1) return partials[0].id
  if (partials.length > 1) {
    const names = partials.map((s) => `${s.name} (${s.key})`).join(', ')
    throw new Error(`Ambiguous system "${input}". Matches: ${names}`)
  }

  const available = systems.map((s) => s.name).join(', ')
  throw new Error(`Unknown system "${input}". Available systems: ${available}`)
}

export function resolveEmulatorId(input: string, emulators: EmulatorInfo[]): string {
  const trimmed = input.trim()
  if (isUuid(trimmed)) return trimmed

  const norm = normalize(trimmed)

  const exact = emulators.find((e) => normalize(e.name) === norm)
  if (exact) return exact.id

  const partials = emulators.filter((e) => normalize(e.name).includes(norm))
  if (partials.length === 1) return partials[0].id
  if (partials.length > 1) {
    const names = partials.map((e) => e.name).join(', ')
    throw new Error(`Ambiguous emulator "${input}". Matches: ${names}`)
  }

  const sample = emulators
    .slice(0, 15)
    .map((e) => e.name)
    .join(', ')
  throw new Error(`Unknown emulator "${input}". Examples: ${sample}`)
}

/**
 * Resolve performance inputs to numeric performanceScale IDs.
 * Supports:
 * - Numeric IDs (e.g. 49, 50)
 * - Labels (e.g. "Perfect", "Great", "Playable")
 * - Minimum-threshold ranges (e.g. ">=great", ">=playable", "great+")
 *   Lower rank = better performance (1 = Perfect, 2 = Great, ...).
 */
export function resolvePerformanceIds(
  inputs: Array<string | number>,
  scales: PerformanceScale[],
): number[] {
  const result = new Set<number>()
  const byId = new Map(scales.map((s) => [s.id, s]))

  for (const raw of inputs) {
    if (typeof raw === 'number') {
      if (Number.isInteger(raw)) {
        result.add(raw)
        continue
      }
      throw new Error(`Invalid numeric performance ID: ${raw}`)
    }

    const trimmed = raw.trim()
    if (!trimmed) continue

    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed)
      if (byId.has(num) || num >= 10) {
        result.add(num)
        continue
      }
      // Small integer 1..8 could be a rank if not an ID
      const byRank = scales.find((s) => s.rank === num)
      if (byRank) {
        result.add(byRank.id)
        continue
      }
      result.add(num)
      continue
    }

    // Range syntax: ">=great" or "great+" (all ratings at least as good as the named tier)
    const gteMatch = trimmed.match(/^>=\s*(.+)$/) ?? trimmed.match(/^(.+)\+$/)
    if (gteMatch) {
      const target = normalize(gteMatch[1])
      const matched = scales.find((s) => normalize(s.label) === target)
      if (!matched) {
        const labels = scales.map((s) => s.label).join(', ')
        throw new Error(`Unknown performance tier "${gteMatch[1]}". Valid labels: ${labels}`)
      }
      for (const s of scales) {
        if (s.rank <= matched.rank) result.add(s.id)
      }
      continue
    }

    const norm = normalize(trimmed)
    const exact = scales.find((s) => normalize(s.label) === norm)
    if (exact) {
      result.add(exact.id)
      continue
    }

    const partials = scales.filter((s) => normalize(s.label).includes(norm))
    if (partials.length === 1) {
      result.add(partials[0].id)
      continue
    }

    const labels = scales.map((s) => `${s.label} (${s.id})`).join(', ')
    throw new Error(`Unknown performance rating "${raw}". Valid values: ${labels}`)
  }

  return [...result]
}

const OS_ALIASES: Record<string, PcOs> = {
  windows: 'WINDOWS',
  win: 'WINDOWS',
  win10: 'WINDOWS',
  win11: 'WINDOWS',
  linux: 'LINUX',
  steamos: 'LINUX',
  macos: 'MACOS',
  mac: 'MACOS',
  osx: 'MACOS',
  darwin: 'MACOS',
  freebsd: 'FREEBSD',
  bsd: 'FREEBSD',
  other: 'OTHER',
}

export function resolvePcOsList(inputs: string[]): PcOs[] {
  const result = new Set<PcOs>()
  for (const raw of inputs) {
    const key = raw.trim().toLowerCase().replace(/[\s_-]+/g, '')
    const mapped = OS_ALIASES[key]
    if (!mapped) {
      throw new Error(`Unknown OS "${raw}". Valid values: WINDOWS, LINUX, MACOS, FREEBSD, OTHER`)
    }
    result.add(mapped)
  }
  return [...result]
}

export function pickHardwareMatch<T extends { id: string }>(
  kind: string,
  query: string,
  candidates: T[],
  getDisplayName: (item: T) => string,
): string {
  if (candidates.length === 0) {
    throw new Error(`No ${kind} found matching "${query}"`)
  }
  const norm = normalize(query)
  const exact = candidates.filter((c) => normalize(getDisplayName(c)) === norm)
  if (exact.length === 1) return exact[0].id

  if (candidates.length === 1) return candidates[0].id

  const preview = candidates
    .slice(0, 8)
    .map((c) => `${getDisplayName(c)} [${c.id}]`)
    .join(', ')
  throw new Error(`Multiple ${kind}s match "${query}". Be more specific or pass a UUID: ${preview}`)
}

export function formatDeviceLabel(d: DeviceInfo): string {
  const brand = d.brandName ?? d.brand?.name
  return brand ? `${brand} ${d.modelName}` : d.modelName
}

export function formatCpuLabel(c: CpuInfo): string {
  return c.brand?.name ? `${c.brand.name} ${c.modelName}` : c.modelName
}

export function formatGpuLabel(g: GpuInfo): string {
  return g.brand?.name ? `${g.brand.name} ${g.modelName}` : g.modelName
}

export function formatSocLabel(s: SocInfo): string {
  return s.manufacturer ? `${s.manufacturer} ${s.name}` : s.name
}
