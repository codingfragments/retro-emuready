import type {
  AggregatedHandheldGame,
  AggregatedHandheldListingsResponse,
  AggregatedPcGame,
  AggregatedPcListingsResponse,
  HandheldListingsResponse,
  HandheldListingSummary,
  Pagination,
  PcListingsResponse,
  PcListingSummary,
  QueryMeta,
} from '../types.js'

const DEFAULT_MAX_PAGES = 10

function normalizeTitle(raw?: string | null): string {
  if (!raw) return ''
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

function gameGroupKey(listing: PcListingSummary | HandheldListingSummary): string {
  const systemKey = listing.game?.system?.id ?? listing.game?.systemId ?? ''
  const titleKey = normalizeTitle(listing.game?.normalizedTitle ?? listing.game?.title)
  return `${systemKey}::${titleKey || listing.gameId}`
}

function formatBrandModel(part?: { modelName: string; brand?: { name: string } } | null): string | null {
  if (!part) return null
  const brand = part.brand?.name?.trim() ?? ''
  const model = part.modelName?.trim() ?? ''
  if (!brand && !model) return null
  if (brand && model && !model.toLowerCase().startsWith(brand.toLowerCase())) {
    return `${brand} ${model}`
  }
  return model || brand
}

function getUpVotes(it: PcListingSummary | HandheldListingSummary): number {
  return it.upVotes ?? it.upvoteCount ?? 0
}

function getDownVotes(it: PcListingSummary | HandheldListingSummary): number {
  return it.downVotes ?? it.downvoteCount ?? 0
}

function compareCommon(a: PcListingSummary | HandheldListingSummary, b: PcListingSummary | HandheldListingSummary): number {
  const rankA = a.performance?.rank ?? Number.POSITIVE_INFINITY
  const rankB = b.performance?.rank ?? Number.POSITIVE_INFINITY
  if (rankA !== rankB) return rankA < rankB ? 1 : -1

  const rateA = a.successRate ?? -1
  const rateB = b.successRate ?? -1
  if (rateA !== rateB) return rateA > rateB ? 1 : -1

  const netA = getUpVotes(a) - getDownVotes(a)
  const netB = getUpVotes(b) - getDownVotes(b)
  if (netA !== netB) return netA > netB ? 1 : -1

  return 0
}

function compareTimestamps(a: PcListingSummary | HandheldListingSummary, b: PcListingSummary | HandheldListingSummary): number {
  const tsA = a.updatedAt ?? a.createdAt ?? ''
  const tsB = b.updatedAt ?? b.createdAt ?? ''
  if (tsA === tsB) return 0
  return tsA > tsB ? 1 : -1
}

function isBetterPcListing(candidate: PcListingSummary, current: PcListingSummary): boolean {
  const common = compareCommon(candidate, current)
  if (common !== 0) return common > 0

  const candHasGpu = candidate.gpu ? 1 : 0
  const currHasGpu = current.gpu ? 1 : 0
  if (candHasGpu !== currHasGpu) return candHasGpu > currHasGpu

  const candHasCpu = candidate.cpu ? 1 : 0
  const currHasCpu = current.cpu ? 1 : 0
  if (candHasCpu !== currHasCpu) return candHasCpu > currHasCpu

  return compareTimestamps(candidate, current) > 0
}

function isBetterHandheldListing(candidate: HandheldListingSummary, current: HandheldListingSummary): boolean {
  const common = compareCommon(candidate, current)
  if (common !== 0) return common > 0

  const candHasDev = candidate.device ? 1 : 0
  const currHasDev = current.device ? 1 : 0
  if (candHasDev !== currHasDev) return candHasDev > currHasDev

  const candHasSoc = candidate.device?.soc?.name ? 1 : 0
  const currHasSoc = current.device?.soc?.name ? 1 : 0
  if (candHasSoc !== currHasSoc) return candHasSoc > currHasSoc

  return compareTimestamps(candidate, current) > 0
}

function buildPartialMeta(
  fetchedCount: number,
  pagination: Pagination,
  meta: QueryMeta,
): { partial: boolean; meta: QueryMeta } {
  const partial =
    pagination.total > 0 && (Boolean(pagination.hasNextPage) || fetchedCount < pagination.total)

  const warnings = [...(meta.warnings ?? [])]
  if (partial) {
    const flagHint =
      pagination.pages > DEFAULT_MAX_PAGES
        ? `--all --max-pages ${pagination.pages}`
        : '--all'
    warnings.push(
      `Aggregated ${fetchedCount} of ${pagination.total} matching listings (page ${pagination.page}/${pagination.pages}). Re-run with ${flagHint} to include all pages.`,
    )
  }

  return {
    partial,
    meta: {
      ...meta,
      ...(warnings.length ? { warnings } : {}),
    },
  }
}

function sortAggregatedGames<T extends { performanceRank: number | null; game: string; system: string | null }>(
  items: T[],
): T[] {
  return items.sort((a, b) => {
    const rA = a.performanceRank ?? Number.POSITIVE_INFINITY
    const rB = b.performanceRank ?? Number.POSITIVE_INFINITY
    if (rA !== rB) return rA - rB
    const titleCmp = a.game.localeCompare(b.game, undefined, { sensitivity: 'base' })
    if (titleCmp !== 0) return titleCmp
    return (a.system ?? '').localeCompare(b.system ?? '', undefined, { sensitivity: 'base' })
  })
}

export function aggregatePcListingsByGame(res: PcListingsResponse): AggregatedPcListingsResponse {
  const groups = new Map<string, { best: PcListingSummary; count: number }>()

  for (const listing of res.listings) {
    const key = gameGroupKey(listing)
    const existing = groups.get(key)
    if (!existing) {
      groups.set(key, { best: listing, count: 1 })
    } else {
      existing.count += 1
      if (isBetterPcListing(listing, existing.best)) {
        existing.best = listing
      }
    }
  }

  const games: AggregatedPcGame[] = []
  for (const { best, count } of groups.values()) {
    const osVersion = best.osVersion?.trim() || null
    games.push({
      game: best.game?.title?.trim() ?? best.gameId,
      gameId: best.game?.id ?? best.gameId,
      system: best.game?.system?.name ?? null,
      bestPerformance: best.performance?.label ?? String(best.performanceId),
      performanceId: best.performanceId,
      performanceRank: best.performance?.rank ?? null,
      reportCount: count,
      emulator: best.emulator?.name ?? best.emulatorId,
      os: best.os ?? null,
      osVersion,
      cpu: formatBrandModel(best.cpu),
      gpu: formatBrandModel(best.gpu),
      memorySizeGb: best.memorySize ?? null,
      successRate: best.successRate ?? null,
      upVotes: getUpVotes(best),
      downVotes: getDownVotes(best),
      listingId: best.id,
      createdAt: best.createdAt,
      updatedAt: best.updatedAt ?? null,
    })
  }

  sortAggregatedGames(games)

  const { partial, meta } = buildPartialMeta(res.listings.length, res.pagination, res.meta)

  return {
    games,
    summary: {
      uniqueGames: games.length,
      totalListingsProcessed: res.listings.length,
      totalListingsAvailable: res.pagination.total,
      partial,
    },
    pagination: res.pagination,
    meta,
  }
}

export function aggregateHandheldListingsByGame(
  res: HandheldListingsResponse,
): AggregatedHandheldListingsResponse {
  const groups = new Map<string, { best: HandheldListingSummary; count: number }>()

  for (const listing of res.listings) {
    const key = gameGroupKey(listing)
    const existing = groups.get(key)
    if (!existing) {
      groups.set(key, { best: listing, count: 1 })
    } else {
      existing.count += 1
      if (isBetterHandheldListing(listing, existing.best)) {
        existing.best = listing
      }
    }
  }

  const games: AggregatedHandheldGame[] = []
  for (const { best, count } of groups.values()) {
    const socName = best.device?.soc?.name
      ? best.device.soc.manufacturer &&
        !best.device.soc.name.toLowerCase().startsWith(best.device.soc.manufacturer.toLowerCase())
        ? `${best.device.soc.manufacturer} ${best.device.soc.name}`
        : best.device.soc.name
      : null

    games.push({
      game: best.game?.title?.trim() ?? best.gameId,
      gameId: best.game?.id ?? best.gameId,
      system: best.game?.system?.name ?? null,
      bestPerformance: best.performance?.label ?? String(best.performanceId),
      performanceId: best.performanceId,
      performanceRank: best.performance?.rank ?? null,
      reportCount: count,
      emulator: best.emulator?.name ?? best.emulatorId,
      device: formatBrandModel(best.device),
      soc: socName,
      successRate: best.successRate ?? null,
      upVotes: getUpVotes(best),
      downVotes: getDownVotes(best),
      listingId: best.id,
      createdAt: best.createdAt,
      updatedAt: best.updatedAt ?? null,
    })
  }

  sortAggregatedGames(games)

  const { partial, meta } = buildPartialMeta(res.listings.length, res.pagination, res.meta)

  return {
    games,
    summary: {
      uniqueGames: games.length,
      totalListingsProcessed: res.listings.length,
      totalListingsAvailable: res.pagination.total,
      partial,
    },
    pagination: res.pagination,
    meta,
  }
}
