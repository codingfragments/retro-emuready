import { LookupCache, type CacheOptions } from './cache.js'
import {
  formatCpuLabel,
  formatDeviceLabel,
  formatGpuLabel,
  formatSocLabel,
  isUuid,
  pickHardwareMatch,
  resolveEmulatorId,
  resolvePcOsList,
  resolvePerformanceIds,
  resolveSystemId,
} from './resolver.js'
import { EmuReadyApiError, TrpcClient, type TrpcClientOptions } from './trpc.js'
import { parseEmuReadyUrl } from './url-parser.js'
import type {
  ApiMode,
  ApiSurface,
  CommentItem,
  CpuInfo,
  DeviceCompatibilityResult,
  DeviceInfo,
  EmulatorConfigResult,
  EmulatorInfo,
  GameInfo,
  GpuInfo,
  HandheldListingDetail,
  HandheldListingsQueryParams,
  HandheldListingsResponse,
  HandheldListingSortField,
  HandheldListingSummary,
  Pagination,
  PcListingDetail,
  PcListingsQueryParams,
  PcListingsResponse,
  PcListingSortField,
  PcListingSummary,
  PcOs,
  PerformanceScale,
  RateLimitInfo,
  SocInfo,
  SortDirection,
  Stats,
  SystemInfo,
} from '../types.js'

export interface EmuReadyClientOptions extends TrpcClientOptions {
  apiMode?: ApiMode
  cache?: CacheOptions | false
}

const DEFAULT_MAX_PAGES = 10

function compareValues(a: string | number | null | undefined, b: string | number | null | undefined, dir: SortDirection): number {
  const factor = dir === 'desc' ? -1 : 1
  if (a == null && b == null) return 0
  if (a == null) return 1
  if (b == null) return -1
  if (typeof a === 'number' && typeof b === 'number') {
    return (a - b) * factor
  }
  return String(a).localeCompare(String(b), undefined, { sensitivity: 'base' }) * factor
}

function sortPcListings(items: PcListingSummary[], field?: PcListingSortField, dir: SortDirection = 'asc'): PcListingSummary[] {
  if (!field) return items
  return [...items].sort((a, b) => {
    switch (field) {
      case 'game.title':
        return compareValues(a.game?.title, b.game?.title, dir)
      case 'game.system.name':
        return compareValues(a.game?.system?.name, b.game?.system?.name, dir)
      case 'cpu':
        return compareValues(a.cpu?.modelName, b.cpu?.modelName, dir)
      case 'gpu':
        return compareValues(a.gpu?.modelName, b.gpu?.modelName, dir)
      case 'emulator.name':
        return compareValues(a.emulator?.name, b.emulator?.name, dir)
      case 'performance.rank':
        return compareValues(a.performance?.rank, b.performance?.rank, dir)
      case 'successRate':
        return compareValues(a.successRate, b.successRate, dir)
      case 'author.name':
        return compareValues(a.author?.name, b.author?.name, dir)
      case 'createdAt':
        return compareValues(a.createdAt, b.createdAt, dir)
      case 'memorySize':
        return compareValues(a.memorySize, b.memorySize, dir)
      default:
        return 0
    }
  })
}

function sortHandheldListings(
  items: HandheldListingSummary[],
  field?: HandheldListingSortField,
  dir: SortDirection = 'asc',
): HandheldListingSummary[] {
  if (!field) return items
  return [...items].sort((a, b) => {
    switch (field) {
      case 'game.title':
        return compareValues(a.game?.title, b.game?.title, dir)
      case 'game.system.name':
        return compareValues(a.game?.system?.name, b.game?.system?.name, dir)
      case 'device':
        return compareValues(a.device?.modelName, b.device?.modelName, dir)
      case 'emulator.name':
        return compareValues(a.emulator?.name, b.emulator?.name, dir)
      case 'performance.rank':
        return compareValues(a.performance?.rank, b.performance?.rank, dir)
      case 'successRate':
        return compareValues(a.successRate, b.successRate, dir)
      case 'author.name':
        return compareValues(a.author?.name, b.author?.name, dir)
      case 'createdAt':
        return compareValues(a.createdAt, b.createdAt, dir)
      default:
        return 0
    }
  })
}

export class EmuReadyClient {
  readonly trpc: TrpcClient
  readonly cache: LookupCache
  readonly apiMode: ApiMode

  constructor(options: EmuReadyClientOptions = {}) {
    this.trpc = new TrpcClient({
      baseUrl: options.baseUrl ?? process.env.EMUREADY_BASE_URL,
      apiKey: options.apiKey ?? process.env.EMUREADY_API_KEY,
      userAgent: options.userAgent,
      timeoutMs: options.timeoutMs,
      maxRetries: options.maxRetries,
      fetchImpl: options.fetchImpl,
    })
    const envMode = process.env.EMUREADY_API_MODE as ApiMode | undefined
    this.apiMode = options.apiMode ?? (envMode === 'mobile' || envMode === 'web' || envMode === 'auto' ? envMode : 'auto')
    this.cache = new LookupCache(options.cache === false ? { enabled: false } : options.cache)
  }

  getRateLimitInfo(): RateLimitInfo | undefined {
    return this.trpc.getRateLimitInfo()
  }

  async clearCache(): Promise<void> {
    await this.cache.clear()
  }

  // ===== Reference / Lookup Endpoints (cached) =====

  async getStats(): Promise<Stats> {
    return this.cache.getOrLoad('stats', () => this.trpc.query<Stats>('mobile', 'general.stats'), 5 * 60 * 1000)
  }

  async getSystems(): Promise<SystemInfo[]> {
    return this.cache.getOrLoad('systems', () => this.trpc.query<SystemInfo[]>('mobile', 'general.systems'))
  }

  async getPerformanceScales(): Promise<PerformanceScale[]> {
    return this.cache.getOrLoad('performanceScales', () =>
      this.trpc.query<PerformanceScale[]>('mobile', 'general.performanceScales'),
    )
  }

  async getEmulators(opts: { systemId?: string; search?: string; limit?: number } = {}): Promise<EmulatorInfo[]> {
    const isFullList = !opts.systemId && !opts.search && (opts.limit === undefined || opts.limit >= 100)
    if (isFullList) {
      return this.cache.getOrLoad('emulators', () =>
        this.trpc.query<EmulatorInfo[]>('mobile', 'emulators.get', { limit: 100 }),
      )
    }
    return this.trpc.query<EmulatorInfo[]>('mobile', 'emulators.get', {
      systemId: opts.systemId,
      search: opts.search,
      limit: opts.limit ?? 100,
    })
  }

  /**
   * Warm core reference caches (systems + performanceScales + emulators) in ONE batched HTTP request.
   */
  async warmCoreLookups(): Promise<{
    systems: SystemInfo[]
    performanceScales: PerformanceScale[]
    emulators: EmulatorInfo[]
  }> {
    const [cachedSys, cachedPerf, cachedEmu] = await Promise.all([
      this.cache.get<SystemInfo[]>('systems'),
      this.cache.get<PerformanceScale[]>('performanceScales'),
      this.cache.get<EmulatorInfo[]>('emulators'),
    ])
    if (cachedSys && cachedPerf && cachedEmu) {
      return { systems: cachedSys, performanceScales: cachedPerf, emulators: cachedEmu }
    }

    const [systems, performanceScales, emulators] = (await this.trpc.batchQuery('mobile', [
      { procedure: 'general.systems' },
      { procedure: 'general.performanceScales' },
      { procedure: 'emulators.get', input: { limit: 100 } },
    ])) as [SystemInfo[], PerformanceScale[], EmulatorInfo[]]

    await Promise.all([
      this.cache.set('systems', systems),
      this.cache.set('performanceScales', performanceScales),
      this.cache.set('emulators', emulators),
    ])

    return { systems, performanceScales, emulators }
  }

  async getDevices(opts: { search?: string; brandId?: string; limit?: number } = {}): Promise<{
    devices: DeviceInfo[]
    pagination?: Pagination
  }> {
    return this.trpc.query<{ devices: DeviceInfo[]; pagination?: Pagination }>('mobile', 'devices.get', {
      search: opts.search,
      brandId: opts.brandId,
      limit: opts.limit ?? 50,
    })
  }

  async getCpus(opts: { search?: string; limit?: number; page?: number } = {}): Promise<{
    cpus: CpuInfo[]
    pagination?: Pagination
  }> {
    return this.trpc.query<{ cpus: CpuInfo[]; pagination?: Pagination }>('mobile', 'cpus.get', {
      search: opts.search,
      limit: opts.limit ?? 50,
      page: opts.page ?? 1,
    })
  }

  async getGpus(opts: { search?: string; limit?: number; page?: number } = {}): Promise<{
    gpus: GpuInfo[]
    pagination?: Pagination
  }> {
    return this.trpc.query<{ gpus: GpuInfo[]; pagination?: Pagination }>('mobile', 'gpus.get', {
      search: opts.search,
      limit: opts.limit ?? 50,
      page: opts.page ?? 1,
    })
  }

  async getSocs(opts: { search?: string; limit?: number; page?: number } = {}): Promise<{
    socs: SocInfo[]
    pagination?: Pagination
  }> {
    return this.trpc.query<{ socs: SocInfo[]; pagination?: Pagination }>('mobile', 'socs.get', {
      search: opts.search,
      limit: opts.limit ?? 50,
      page: opts.page ?? 1,
    })
  }

  async searchSuggestions(query: string, limit = 10): Promise<Array<{ id: string; title: string; type: string; subtitle?: string }>> {
    return this.trpc.query('mobile', 'general.searchSuggestions', { query, limit })
  }

  // ===== Resolution Helpers =====

  private async resolveSystemIds(inputs?: string[], preloaded?: SystemInfo[]): Promise<string[] | undefined> {
    if (!inputs || inputs.length === 0) return undefined
    if (inputs.every(isUuid)) return inputs.map((s) => s.trim())
    const systems = preloaded ?? (await this.getSystems())
    return inputs.map((s) => resolveSystemId(s, systems))
  }

  private async resolveEmulatorIds(inputs?: string[], preloaded?: EmulatorInfo[]): Promise<string[] | undefined> {
    if (!inputs || inputs.length === 0) return undefined
    if (inputs.every(isUuid)) return inputs.map((e) => e.trim())
    const emulators = preloaded ?? (await this.getEmulators())
    return inputs.map((e) => resolveEmulatorId(e, emulators))
  }

  private async resolvePerformanceIds(
    inputs?: Array<string | number>,
    preloaded?: PerformanceScale[],
  ): Promise<number[] | undefined> {
    if (!inputs || inputs.length === 0) return undefined
    const allNumericIds = inputs.every((v) => typeof v === 'number' && Number.isInteger(v) && v >= 10)
    if (allNumericIds) return inputs as number[]
    const scales = preloaded ?? (await this.getPerformanceScales())
    return resolvePerformanceIds(inputs, scales)
  }

  private async resolveHardwareIds(
    kind: 'device' | 'cpu' | 'gpu' | 'soc',
    inputs?: string[],
  ): Promise<string[] | undefined> {
    if (!inputs || inputs.length === 0) return undefined
    const resolved: string[] = []
    for (const raw of inputs) {
      const trimmed = raw.trim()
      if (isUuid(trimmed)) {
        resolved.push(trimmed)
        continue
      }
      if (kind === 'device') {
        const res = await this.getDevices({ search: trimmed, limit: 25 })
        resolved.push(pickHardwareMatch('device', trimmed, res.devices, formatDeviceLabel))
      } else if (kind === 'cpu') {
        const res = await this.getCpus({ search: trimmed, limit: 25 })
        resolved.push(pickHardwareMatch('CPU', trimmed, res.cpus, formatCpuLabel))
      } else if (kind === 'gpu') {
        const res = await this.getGpus({ search: trimmed, limit: 25 })
        resolved.push(pickHardwareMatch('GPU', trimmed, res.gpus, formatGpuLabel))
      } else {
        const res = await this.getSocs({ search: trimmed, limit: 25 })
        resolved.push(pickHardwareMatch('SoC', trimmed, res.socs, formatSocLabel))
      }
    }
    return resolved
  }

  // ===== PC Listings =====

  async searchPcListings(params: PcListingsQueryParams = {}): Promise<PcListingsResponse> {
    // Pre-warm core lookups in 1 batched call if we need to resolve non-UUID names
    const needsCoreWarm =
      (params.systems?.some((s) => !isUuid(s)) ?? false) ||
      (params.emulators?.some((e) => !isUuid(e)) ?? false) ||
      (params.performances?.some((p) => typeof p === 'string' || p < 10) ?? false)

    const coreLookups = needsCoreWarm ? await this.warmCoreLookups() : undefined

    const [systemIds, emulatorIds, cpuIds, gpuIds, performanceIds] = await Promise.all([
      this.resolveSystemIds(params.systems, coreLookups?.systems),
      this.resolveEmulatorIds(params.emulators, coreLookups?.emulators),
      this.resolveHardwareIds('cpu', params.cpus),
      this.resolveHardwareIds('gpu', params.gpus),
      this.resolvePerformanceIds(params.performances, coreLookups?.performanceScales),
    ])

    const osFilter: PcOs[] | undefined = params.os?.length ? resolvePcOsList(params.os) : undefined
    const limit = Math.min(Math.max(params.limit ?? 25, 1), 50)
    const startPage = Math.max(params.page ?? 1, 1)
    const maxPages = params.all ? Math.min(params.maxPages ?? DEFAULT_MAX_PAGES, 50) : 1

    const needsWebFeatures =
      Boolean(performanceIds?.length) ||
      Boolean(params.sortField) ||
      Boolean(params.sortDirection) ||
      (systemIds?.length ?? 0) > 1 ||
      (emulatorIds?.length ?? 0) > 1 ||
      (cpuIds?.length ?? 0) > 1 ||
      (gpuIds?.length ?? 0) > 1 ||
      (osFilter?.length ?? 0) > 1

    // Note: mobile.pcListings.get supports gameId directly, web.pcListings.get does not.
    const preferWeb =
      !params.gameId &&
      (this.apiMode === 'web' || (this.apiMode === 'auto' && needsWebFeatures))

    const resolvedFilters: Record<string, unknown> = {
      ...(systemIds && { systemIds }),
      ...(emulatorIds && { emulatorIds }),
      ...(cpuIds && { cpuIds }),
      ...(gpuIds && { gpuIds }),
      ...(performanceIds && { performanceIds }),
      ...(osFilter && { osFilter }),
      ...(params.memoryMin !== undefined && { memoryMin: params.memoryMin }),
      ...(params.memoryMax !== undefined && { memoryMax: params.memoryMax }),
      ...(params.search && { searchTerm: params.search }),
      ...(params.gameId && { gameId: params.gameId }),
      ...(params.sortField && { sortField: params.sortField }),
      ...(params.sortDirection && { sortDirection: params.sortDirection }),
    }

    const warnings: string[] = []

    const fetchWebPage = async (page: number) => {
      const payload = {
        ...resolvedFilters,
        page,
        limit,
      }
      const res = await this.trpc.query<{ pcListings: PcListingSummary[]; pagination: Pagination }>(
        'web',
        'pcListings.get',
        payload,
      )
      return { listings: res.pcListings, pagination: res.pagination }
    }

    const fetchMobilePage = async (page: number) => {
      const payload: Record<string, unknown> = {
        page,
        limit,
        ...(params.gameId && { gameId: params.gameId }),
        ...(systemIds?.[0] && { systemId: systemIds[0] }),
        ...(emulatorIds?.[0] && { emulatorId: emulatorIds[0] }),
        ...(cpuIds?.[0] && { cpuId: cpuIds[0] }),
        ...(gpuIds?.[0] && { gpuId: gpuIds[0] }),
        ...(osFilter?.[0] && { os: osFilter[0] }),
        ...(params.memoryMin !== undefined && { minMemory: params.memoryMin }),
        ...(params.memoryMax !== undefined && { maxMemory: params.memoryMax }),
        ...(params.search && { search: params.search }),
      }
      const res = await this.trpc.query<{ listings: PcListingSummary[]; pagination: Pagination }>(
        'mobile',
        'pcListings.get',
        payload,
      )
      return { listings: res.listings, pagination: res.pagination }
    }

    let surface: ApiSurface = preferWeb ? 'web' : 'mobile'
    let firstPageResult: { listings: PcListingSummary[]; pagination: Pagination }

    if (preferWeb) {
      try {
        firstPageResult = await fetchWebPage(startPage)
      } catch (err) {
        if (this.apiMode === 'auto' && err instanceof EmuReadyApiError && err.status === 403) {
          surface = 'mobile'
          warnings.push(
            'Web tRPC endpoint returned 403; fell back to /api/mobile/trpc with client-side filtering/sorting for this page.',
          )
          firstPageResult = await fetchMobilePage(startPage)
        } else {
          throw err
        }
      }
    } else {
      firstPageResult = await fetchMobilePage(startPage)
      if (needsWebFeatures) {
        warnings.push(
          'Running in mobile-only mode: performanceIds, multi-value filters, and custom sorting are applied client-side to fetched results.',
        )
      }
    }

    const allListings = [...firstPageResult.listings]
    let lastPagination = firstPageResult.pagination

    if (params.all && lastPagination.pages > startPage) {
      const targetLastPage = Math.min(lastPagination.pages, startPage + maxPages - 1)
      for (let p = startPage + 1; p <= targetLastPage; p++) {
        const next = surface === 'web' ? await fetchWebPage(p) : await fetchMobilePage(p)
        allListings.push(...next.listings)
        lastPagination = next.pagination
      }
      if (lastPagination.pages > targetLastPage) {
        warnings.push(
          `Stopped at ${maxPages} pages (${allListings.length}/${lastPagination.total} items) to respect EmuReady rate limits. Pass a higher maxPages if needed.`,
        )
      }
    }

    // Apply client-side post-filtering/sorting if we had to serve a rich query via mobile surface
    let finalListings = allListings
    if (surface === 'mobile' && needsWebFeatures) {
      if (performanceIds?.length) {
        const perfSet = new Set(performanceIds)
        finalListings = finalListings.filter((item) => perfSet.has(item.performanceId))
      }
      if (systemIds && systemIds.length > 1) {
        const sysSet = new Set(systemIds)
        finalListings = finalListings.filter((item) => item.game?.systemId && sysSet.has(item.game.systemId))
      }
      if (emulatorIds && emulatorIds.length > 1) {
        const emuSet = new Set(emulatorIds)
        finalListings = finalListings.filter((item) => emuSet.has(item.emulatorId))
      }
      if (osFilter && osFilter.length > 1) {
        const osSet = new Set(osFilter)
        finalListings = finalListings.filter((item) => item.os && osSet.has(item.os))
      }
      if (params.sortField) {
        finalListings = sortPcListings(finalListings, params.sortField, params.sortDirection ?? 'asc')
      }
    }

    return {
      listings: finalListings,
      pagination: lastPagination,
      meta: {
        surface,
        resolvedFilters,
        ...(warnings.length > 0 && { warnings }),
        rateLimit: this.getRateLimitInfo(),
      },
    }
  }

  // ===== Handheld / Device Listings =====

  async searchListings(params: HandheldListingsQueryParams = {}): Promise<HandheldListingsResponse> {
    const needsCoreWarm =
      (params.systems?.some((s) => !isUuid(s)) ?? false) ||
      (params.emulators?.some((e) => !isUuid(e)) ?? false) ||
      (params.performances?.some((p) => typeof p === 'string' || p < 10) ?? false)

    const coreLookups = needsCoreWarm ? await this.warmCoreLookups() : undefined

    const [systemIds, emulatorIds, deviceIds, socIds, performanceIds] = await Promise.all([
      this.resolveSystemIds(params.systems, coreLookups?.systems),
      this.resolveEmulatorIds(params.emulators, coreLookups?.emulators),
      this.resolveHardwareIds('device', params.devices),
      this.resolveHardwareIds('soc', params.socs),
      this.resolvePerformanceIds(params.performances, coreLookups?.performanceScales),
    ])

    const gameIds = params.games?.length ? params.games.map((g) => g.trim()) : undefined
    const requestedLimit = Math.max(params.limit ?? 25, 1)
    const startPage = Math.max(params.page ?? 1, 1)
    const maxPages = params.all ? Math.min(params.maxPages ?? DEFAULT_MAX_PAGES, 50) : 1

    const needsWebFeatures = Boolean(params.sortField) || Boolean(params.sortDirection) || requestedLimit > 50
    // mobile.listings.get supports gameIds; web.listings.get does not.
    const preferWeb =
      !gameIds?.length &&
      (this.apiMode === 'web' || (this.apiMode === 'auto' && needsWebFeatures))

    const resolvedFilters: Record<string, unknown> = {
      ...(systemIds && { systemIds }),
      ...(emulatorIds && { emulatorIds }),
      ...(deviceIds && { deviceIds }),
      ...(socIds && { socIds }),
      ...(gameIds && { gameIds }),
      ...(performanceIds && { performanceIds }),
      ...(params.search && { search: params.search }),
      ...(params.sortField && { sortField: params.sortField }),
      ...(params.sortDirection && { sortDirection: params.sortDirection }),
    }

    const warnings: string[] = []

    const fetchWebPage = async (page: number) => {
      const limit = Math.min(requestedLimit, 100)
      const payload = {
        ...(systemIds && { systemIds }),
        ...(emulatorIds && { emulatorIds }),
        ...(deviceIds && { deviceIds }),
        ...(socIds && { socIds }),
        ...(performanceIds && { performanceIds }),
        ...(params.search && { searchTerm: params.search }),
        ...(params.sortField && { sortField: params.sortField }),
        ...(params.sortDirection && { sortDirection: params.sortDirection }),
        page,
        limit,
      }
      return this.trpc.query<{ listings: HandheldListingSummary[]; pagination: Pagination }>(
        'web',
        'listings.get',
        payload,
      )
    }

    const fetchMobilePage = async (page: number) => {
      const limit = Math.min(requestedLimit, 50)
      const payload = {
        ...(systemIds && { systemIds }),
        ...(emulatorIds && { emulatorIds }),
        ...(deviceIds && { deviceIds }),
        ...(socIds && { socIds }),
        ...(gameIds && { gameIds }),
        ...(performanceIds && { performanceIds }),
        ...(params.search && { search: params.search }),
        page,
        limit,
      }
      return this.trpc.query<{ listings: HandheldListingSummary[]; pagination: Pagination }>(
        'mobile',
        'listings.get',
        payload,
      )
    }

    let surface: ApiSurface = preferWeb ? 'web' : 'mobile'
    let firstPageResult: { listings: HandheldListingSummary[]; pagination: Pagination }

    if (preferWeb) {
      try {
        firstPageResult = await fetchWebPage(startPage)
      } catch (err) {
        if (this.apiMode === 'auto' && err instanceof EmuReadyApiError && err.status === 403) {
          surface = 'mobile'
          warnings.push(
            'Web tRPC endpoint returned 403; fell back to /api/mobile/trpc with client-side sorting.',
          )
          firstPageResult = await fetchMobilePage(startPage)
        } else {
          throw err
        }
      }
    } else {
      firstPageResult = await fetchMobilePage(startPage)
      if (params.sortField) {
        warnings.push('Running in mobile mode: custom sort applied client-side to fetched results.')
      }
    }

    const allListings = [...firstPageResult.listings]
    let lastPagination = firstPageResult.pagination

    if (params.all && lastPagination.pages > startPage) {
      const targetLastPage = Math.min(lastPagination.pages, startPage + maxPages - 1)
      for (let p = startPage + 1; p <= targetLastPage; p++) {
        const next = surface === 'web' ? await fetchWebPage(p) : await fetchMobilePage(p)
        allListings.push(...next.listings)
        lastPagination = next.pagination
      }
      if (lastPagination.pages > targetLastPage) {
        warnings.push(
          `Stopped at ${maxPages} pages (${allListings.length}/${lastPagination.total} items) to respect EmuReady rate limits.`,
        )
      }
    }

    const finalListings =
      surface === 'mobile' && params.sortField
        ? sortHandheldListings(allListings, params.sortField, params.sortDirection ?? 'asc')
        : allListings

    return {
      listings: finalListings,
      pagination: lastPagination,
      meta: {
        surface,
        resolvedFilters,
        ...(warnings.length > 0 && { warnings }),
        rateLimit: this.getRateLimitInfo(),
      },
    }
  }

  // ===== Listing Details, Comments & Config =====

  async getPcListing(id: string, opts: { includeComments?: boolean } = {}): Promise<PcListingDetail> {
    const detail = await this.trpc.query<PcListingDetail>('mobile', 'pcListings.byId', { id })
    if (opts.includeComments && this.apiMode !== 'mobile') {
      try {
        const commentsRes = await this.trpc.query<{ comments?: CommentItem[] } | CommentItem[]>(
          'web',
          'pcListings.getComments',
          { pcListingId: id },
        )
        detail.comments = Array.isArray(commentsRes) ? commentsRes : (commentsRes.comments ?? [])
      } catch {
        // Comments are best-effort if web surface is unavailable
      }
    }
    return detail
  }

  async getListing(id: string, opts: { includeComments?: boolean } = {}): Promise<HandheldListingDetail> {
    const detail = await this.trpc.query<HandheldListingDetail>('mobile', 'listings.byId', { id })
    if (opts.includeComments && (!detail.comments || detail.comments.length === 0)) {
      try {
        const commentsRes = await this.trpc.query<{ comments?: CommentItem[] }>('mobile', 'listings.comments', {
          listingId: id,
        })
        detail.comments = commentsRes.comments ?? []
      } catch {
        // Best-effort
      }
    }
    return detail
  }

  async getEmulatorConfig(
    listingId: string,
    opts: { emulatorType?: 'azahar' | 'eden' | 'gamenative'; packageName?: string } = {},
  ): Promise<EmulatorConfigResult> {
    return this.trpc.query<EmulatorConfigResult>('mobile', 'listings.getEmulatorConfig', {
      listingId,
      ...(opts.emulatorType && { emulatorType: opts.emulatorType }),
      ...(opts.packageName && { packageName: opts.packageName }),
    })
  }

  // ===== Device Compatibility =====

  async getDeviceCompatibility(params: {
    deviceId?: string
    deviceBrandName?: string
    deviceModelName?: string
    systems?: string[]
    includeEmulatorBreakdown?: boolean
    minListingCount?: number
  }): Promise<DeviceCompatibilityResult> {
    const systemIds = await this.resolveSystemIds(params.systems)
    return this.trpc.query<DeviceCompatibilityResult>('mobile', 'catalog.getDeviceCompatibility', {
      ...(params.deviceId && { deviceId: params.deviceId }),
      ...(params.deviceBrandName && { deviceBrandName: params.deviceBrandName }),
      ...(params.deviceModelName && { deviceModelName: params.deviceModelName }),
      ...(systemIds && { systemIds }),
      includeEmulatorBreakdown: params.includeEmulatorBreakdown ?? true,
      minListingCount: params.minListingCount ?? 1,
    })
  }

  // ===== Games & Title ID Lookups =====

  async searchGames(params: {
    search?: string
    system?: string
    page?: number
    limit?: number
  } = {}): Promise<{ games: GameInfo[]; pagination: Pagination }> {
    const systemIds = params.system ? await this.resolveSystemIds([params.system]) : undefined
    return this.trpc.query<{ games: GameInfo[]; pagination: Pagination }>('mobile', 'games.get', {
      ...(params.search && { search: params.search }),
      ...(systemIds?.[0] && { systemId: systemIds[0] }),
      page: params.page ?? 1,
      limit: Math.min(Math.max(params.limit ?? 20, 1), 50),
    })
  }

  async getGame(id: string): Promise<GameInfo & { listings?: HandheldListingSummary[]; pcListings?: PcListingSummary[] }> {
    return this.trpc.query('mobile', 'games.byId', { id })
  }

  async getPopularGames(): Promise<GameInfo[]> {
    return this.trpc.query<GameInfo[]>('mobile', 'games.getPopularGames')
  }

  async lookupTitleId(
    platform: 'switch' | '3ds' | 'steam',
    gameName: string,
  ): Promise<Record<string, unknown>> {
    const proc =
      platform === 'switch'
        ? 'games.getBestSwitchTitleId'
        : platform === '3ds'
          ? 'games.getBestThreeDsTitleId'
          : 'games.getBestSteamAppId'
    return this.trpc.query<Record<string, unknown>>('mobile', proc, { gameName })
  }

  async batchLookupSteamAppIds(params: {
    steamAppIds: string[]
    emulatorName?: string
    maxListingsPerGame?: number
    minimal?: boolean
  }): Promise<Record<string, unknown>> {
    return this.trpc.query<Record<string, unknown>>('mobile', 'games.batchBySteamAppIds', {
      steamAppIds: params.steamAppIds,
      ...(params.emulatorName && { emulatorName: params.emulatorName }),
      maxListingsPerGame: params.maxListingsPerGame ?? 1,
      minimal: params.minimal ?? false,
    })
  }

  // ===== Direct URL Execution =====

  async queryFromUrl(rawUrl: string, overrides: { all?: boolean; maxPages?: number; limit?: number; page?: number } = {}) {
    const parsed = parseEmuReadyUrl(rawUrl)
    switch (parsed.kind) {
      case 'pc-listings':
        return {
          kind: parsed.kind,
          result: await this.searchPcListings({
            ...parsed.params,
            ...(overrides.limit !== undefined && { limit: overrides.limit }),
            ...(overrides.page !== undefined && { page: overrides.page }),
            ...(overrides.all !== undefined && { all: overrides.all }),
            ...(overrides.maxPages !== undefined && { maxPages: overrides.maxPages }),
          }),
        }
      case 'listings':
        return {
          kind: parsed.kind,
          result: await this.searchListings({
            ...parsed.params,
            ...(overrides.limit !== undefined && { limit: overrides.limit }),
            ...(overrides.page !== undefined && { page: overrides.page }),
            ...(overrides.all !== undefined && { all: overrides.all }),
            ...(overrides.maxPages !== undefined && { maxPages: overrides.maxPages }),
          }),
        }
      case 'pc-listing-detail':
        return {
          kind: parsed.kind,
          result: await this.getPcListing(parsed.id, { includeComments: true }),
        }
      case 'listing-detail':
        return {
          kind: parsed.kind,
          result: await this.getListing(parsed.id, { includeComments: true }),
        }
      case 'game-detail':
        return {
          kind: parsed.kind,
          result: await this.getGame(parsed.id),
        }
    }
  }
}
