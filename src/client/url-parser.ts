import type {
  HandheldListingSortField,
  HandheldListingsQueryParams,
  ParsedEmuReadyUrl,
  PcListingSortField,
  PcListingsQueryParams,
  SortDirection,
} from '../types.js'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const PC_SORT_FIELDS = new Set<PcListingSortField>([
  'game.title',
  'game.system.name',
  'cpu',
  'gpu',
  'emulator.name',
  'performance.rank',
  'successRate',
  'author.name',
  'createdAt',
  'memorySize',
])

const HANDHELD_SORT_FIELDS = new Set<HandheldListingSortField>([
  'game.title',
  'game.system.name',
  'device',
  'emulator.name',
  'performance.rank',
  'successRate',
  'author.name',
  'createdAt',
])

function parseStringArrayParam(raw: string | null): string[] | undefined {
  if (!raw || !raw.trim()) return undefined
  const trimmed = raw.trim()
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (Array.isArray(parsed)) {
        const items = parsed.map((v) => String(v).trim()).filter(Boolean)
        return items.length > 0 ? items : undefined
      }
    } catch {
      // Fall back to comma split below
    }
  }
  const items = trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return items.length > 0 ? items : undefined
}

function parseNumberOrStringArrayParam(raw: string | null): Array<string | number> | undefined {
  if (!raw || !raw.trim()) return undefined
  const trimmed = raw.trim()
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (Array.isArray(parsed)) {
        const items = parsed
          .map((v) => (typeof v === 'number' ? v : /^\d+$/.test(String(v).trim()) ? Number(v) : String(v).trim()))
          .filter((v) => v !== '')
        return items.length > 0 ? items : undefined
      }
    } catch {
      // Fall back to comma split
    }
  }
  const items = trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (/^\d+$/.test(s) ? Number(s) : s))
  return items.length > 0 ? items : undefined
}

function parsePositiveInt(raw: string | null): number | undefined {
  if (!raw) return undefined
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : undefined
}

function parseSortDirection(raw: string | null): SortDirection | undefined {
  if (!raw) return undefined
  const lower = raw.toLowerCase()
  return lower === 'asc' || lower === 'desc' ? lower : undefined
}

export function parseEmuReadyUrl(rawUrl: string): ParsedEmuReadyUrl {
  let url: URL
  try {
    url = new URL(rawUrl.startsWith('http') ? rawUrl : `https://www.emuready.com${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`)
  } catch {
    throw new Error(`Invalid EmuReady URL: ${rawUrl}`)
  }

  const pathname = url.pathname.replace(/\/+$/, '') || '/'
  const segments = pathname.split('/').filter(Boolean)
  const sp = url.searchParams

  // Detail pages: /pc-listings/<uuid>, /listings/<uuid>, /games/<uuid>
  if (segments.length === 2 && UUID_RE.test(segments[1])) {
    const [section, id] = segments
    if (section === 'pc-listings') {
      return { kind: 'pc-listing-detail', id }
    }
    if (section === 'listings') {
      return { kind: 'listing-detail', id }
    }
    if (section === 'games') {
      return { kind: 'game-detail', id }
    }
  }

  // PC listings search page: /pc-listings?...
  if (segments[0] === 'pc-listings') {
    const sortFieldRaw = sp.get('sortField')
    const params: PcListingsQueryParams = {
      systems: parseStringArrayParam(sp.get('systemIds') ?? sp.get('systemId')),
      emulators: parseStringArrayParam(sp.get('emulatorIds') ?? sp.get('emulatorId')),
      cpus: parseStringArrayParam(sp.get('cpuIds') ?? sp.get('cpuId')),
      gpus: parseStringArrayParam(sp.get('gpuIds') ?? sp.get('gpuId')),
      performances: parseNumberOrStringArrayParam(sp.get('performanceIds') ?? sp.get('performanceId')),
      os: parseStringArrayParam(sp.get('osFilter') ?? sp.get('os')),
      memoryMin: parsePositiveInt(sp.get('memoryMin') ?? sp.get('minMemory')),
      memoryMax: parsePositiveInt(sp.get('memoryMax') ?? sp.get('maxMemory')),
      search: (sp.get('searchTerm') ?? sp.get('search') ?? undefined) || undefined,
      gameId: sp.get('gameId') ?? undefined,
      sortField:
        sortFieldRaw && PC_SORT_FIELDS.has(sortFieldRaw as PcListingSortField)
          ? (sortFieldRaw as PcListingSortField)
          : undefined,
      sortDirection: parseSortDirection(sp.get('sortDirection')),
      page: parsePositiveInt(sp.get('page')),
      limit: parsePositiveInt(sp.get('limit')),
    }
    return { kind: 'pc-listings', params }
  }

  // Handheld/device listings search page: /listings?...
  if (segments[0] === 'listings') {
    const sortFieldRaw = sp.get('sortField')
    const params: HandheldListingsQueryParams = {
      systems: parseStringArrayParam(sp.get('systemIds') ?? sp.get('systemId')),
      emulators: parseStringArrayParam(sp.get('emulatorIds') ?? sp.get('emulatorId')),
      devices: parseStringArrayParam(sp.get('deviceIds') ?? sp.get('deviceId')),
      socs: parseStringArrayParam(sp.get('socIds') ?? sp.get('socId')),
      games: parseStringArrayParam(sp.get('gameIds') ?? sp.get('gameId')),
      performances: parseNumberOrStringArrayParam(sp.get('performanceIds') ?? sp.get('performanceId')),
      search: (sp.get('searchTerm') ?? sp.get('search') ?? undefined) || undefined,
      sortField:
        sortFieldRaw && HANDHELD_SORT_FIELDS.has(sortFieldRaw as HandheldListingSortField)
          ? (sortFieldRaw as HandheldListingSortField)
          : undefined,
      sortDirection: parseSortDirection(sp.get('sortDirection')),
      page: parsePositiveInt(sp.get('page')),
      limit: parsePositiveInt(sp.get('limit')),
    }
    return { kind: 'listings', params }
  }

  throw new Error(
    `Unsupported EmuReady URL path "${pathname}". Supported paths: /pc-listings, /pc-listings/<id>, /listings, /listings/<id>, /games/<id>.`,
  )
}
