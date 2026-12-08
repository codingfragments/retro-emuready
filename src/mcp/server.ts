import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { EmuReadyClient, type EmuReadyClientOptions } from '../client/emuready-client.js'
import { EmuReadyApiError } from '../client/trpc.js'
import type {
  HandheldListingDetail,
  HandheldListingSummary,
  PcListingDetail,
  PcListingSummary,
} from '../types.js'

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const

function okJson(data: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  }
}

function errText(err: unknown) {
  const message = err instanceof Error ? err.message : String(err)
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: `Error: ${message}`,
      },
    ],
  }
}

function summarizePcListing(it: PcListingSummary) {
  return {
    id: it.id,
    url: `https://www.emuready.com/pc-listings/${it.id}`,
    game: {
      id: it.game?.id ?? it.gameId,
      title: it.game?.title,
      system: it.game?.system?.name,
    },
    emulator: it.emulator?.name,
    performance: it.performance
      ? { id: it.performance.id, label: it.performance.label, rank: it.performance.rank }
      : { id: it.performanceId },
    cpu: it.cpu ? `${it.cpu.brand?.name ? it.cpu.brand.name + ' ' : ''}${it.cpu.modelName}` : null,
    gpu: it.gpu ? `${it.gpu.brand?.name ? it.gpu.brand.name + ' ' : ''}${it.gpu.modelName}` : null,
    os: it.os ?? null,
    osVersion: it.osVersion ?? null,
    memoryGb: it.memorySize ?? null,
    successRate: it.successRate ?? null,
    upVotes: it.upVotes ?? it.upvoteCount ?? 0,
    downVotes: it.downVotes ?? it.downvoteCount ?? 0,
    verifiedByDeveloper: Boolean(it.isVerifiedDeveloper || (it.verificationCount ?? 0) > 0),
    notes: it.notes ?? null,
    author: it.author?.name ?? null,
    createdAt: it.createdAt,
  }
}

function summarizeHandheldListing(it: HandheldListingSummary) {
  return {
    id: it.id,
    url: `https://www.emuready.com/listings/${it.id}`,
    game: {
      id: it.game?.id ?? it.gameId,
      title: it.game?.title,
      system: it.game?.system?.name,
    },
    device: it.device
      ? `${it.device.brand?.name ? it.device.brand.name + ' ' : ''}${it.device.modelName}`
      : null,
    soc: it.device?.soc?.name ?? null,
    emulator: it.emulator?.name,
    performance: it.performance
      ? { id: it.performance.id, label: it.performance.label, rank: it.performance.rank }
      : { id: it.performanceId },
    successRate: it.successRate ?? null,
    upVotes: it.upVotes ?? it.upvoteCount ?? 0,
    downVotes: it.downVotes ?? it.downvoteCount ?? 0,
    verifiedByDeveloper: Boolean(it.isVerifiedDeveloper),
    notes: it.notes ?? null,
    author: it.author?.name ?? null,
    createdAt: it.createdAt,
  }
}

function formatDetailPayload(detail: PcListingDetail | HandheldListingDetail, type: 'pc' | 'handheld') {
  const base = type === 'pc' ? summarizePcListing(detail as PcListingSummary) : summarizeHandheldListing(detail as HandheldListingSummary)
  const settings = (detail.customFieldValues ?? []).map((cfv) => ({
    category: cfv.customFieldDefinition.category?.name ?? 'General',
    name: cfv.customFieldDefinition.name,
    label: cfv.customFieldDefinition.label,
    value: cfv.value,
    ...(cfv.customFieldDefinition.rangeUnit ? { unit: cfv.customFieldDefinition.rangeUnit } : {}),
  }))
  return {
    type,
    ...base,
    developerVerifications: (detail.developerVerifications ?? []).map((v) => ({
      developer: v.developer?.name ?? null,
      verifiedAt: v.verifiedAt ?? null,
      notes: v.notes ?? null,
    })),
    emulatorSettings: settings,
    ...(detail.comments
      ? {
          comments: detail.comments.map((c) => ({
            id: c.id,
            author: c.user?.name ?? null,
            createdAt: c.createdAt,
            content: c.content,
          })),
        }
      : {}),
  }
}

export function createEmuReadyMcpServer(clientOrOptions?: EmuReadyClient | EmuReadyClientOptions): McpServer {
  const client =
    clientOrOptions instanceof EmuReadyClient
      ? clientOrOptions
      : new EmuReadyClient(clientOrOptions)

  const server = new McpServer({
    name: 'emuready-mcp',
    version: '0.1.0',
  })

  // 1. search_pc_listings
  server.tool(
    'search_pc_listings',
    'Search PC emulation compatibility reports on EmuReady (full website query parity). Accepts human-readable names (e.g. "Nintendo Switch", "Eden", "Perfect", ">=great") OR raw UUIDs/IDs.',
    {
      systems: z.array(z.string()).optional().describe('System names, keys, or UUIDs (e.g. ["Nintendo Switch"])'),
      emulators: z.array(z.string()).optional().describe('Emulator names or UUIDs (e.g. ["Eden"])'),
      cpus: z.array(z.string()).optional().describe('CPU model names or UUIDs (e.g. ["Ryzen 9 7950X"])'),
      gpus: z.array(z.string()).optional().describe('GPU model names or UUIDs (e.g. ["RTX 4090"])'),
      performances: z
        .array(z.union([z.string(), z.number()]))
        .optional()
        .describe('Performance labels ("Perfect", "Great"), ranges (">=great", ">=playable"), or numeric IDs (49, 50)'),
      os: z
        .array(z.string())
        .optional()
        .describe('Operating systems: WINDOWS, LINUX, MACOS, FREEBSD, OTHER'),
      memoryMin: z.number().int().positive().optional().describe('Minimum RAM in GB'),
      memoryMax: z.number().int().positive().optional().describe('Maximum RAM in GB'),
      search: z.string().optional().describe('Free-text search (game title, notes, hardware)'),
      gameId: z.string().uuid().optional().describe('Filter by specific game UUID'),
      sortField: z
        .enum([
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
        .optional()
        .describe('Sort field'),
      sortDirection: z.enum(['asc', 'desc']).optional().describe('Sort direction'),
      page: z.number().int().min(1).default(1).describe('Page number (1-indexed)'),
      limit: z.number().int().min(1).max(50).default(25).describe('Results per page (1-50)'),
    },
    READ_ONLY_ANNOTATIONS,
    async (args) => {
      try {
        const res = await client.searchPcListings(args)
        return okJson({
          pagination: res.pagination,
          meta: res.meta,
          listings: res.listings.map(summarizePcListing),
        })
      } catch (err) {
        return errText(err)
      }
    },
  )

  // 2. search_listings (handheld / mobile devices)
  server.tool(
    'search_listings',
    'Search handheld / mobile device emulation compatibility reports on EmuReady (e.g. Retroid, Odin, Steam Deck, Android phones). Accepts human-readable names or UUIDs.',
    {
      systems: z.array(z.string()).optional().describe('System names, keys, or UUIDs'),
      emulators: z.array(z.string()).optional().describe('Emulator names or UUIDs'),
      devices: z.array(z.string()).optional().describe('Device names or UUIDs (e.g. ["Retroid Pocket 5"])'),
      socs: z.array(z.string()).optional().describe('SoC names or UUIDs (e.g. ["Snapdragon 8 Gen 2"])'),
      games: z.array(z.string().uuid()).optional().describe('Game UUIDs'),
      performances: z
        .array(z.union([z.string(), z.number()]))
        .optional()
        .describe('Performance labels, ranges (">=great"), or numeric IDs'),
      search: z.string().optional().describe('Search by game title'),
      sortField: z
        .enum([
          'game.title',
          'game.system.name',
          'device',
          'emulator.name',
          'performance.rank',
          'successRate',
          'author.name',
          'createdAt',
        ])
        .optional()
        .describe('Sort field'),
      sortDirection: z.enum(['asc', 'desc']).optional().describe('Sort direction'),
      page: z.number().int().min(1).default(1).describe('Page number'),
      limit: z.number().int().min(1).max(100).default(25).describe('Results per page (up to 50 mobile / 100 web)'),
    },
    READ_ONLY_ANNOTATIONS,
    async (args) => {
      try {
        const res = await client.searchListings(args)
        return okJson({
          pagination: res.pagination,
          meta: res.meta,
          listings: res.listings.map(summarizeHandheldListing),
        })
      } catch (err) {
        return errText(err)
      }
    },
  )

  // 3. get_listing_details
  server.tool(
    'get_listing_details',
    'Get full details of a specific PC or handheld listing by UUID, including all emulator settings (customFieldValues), notes, developer verifications, and optional comments.',
    {
      id: z.string().uuid().describe('Listing UUID'),
      type: z
        .enum(['auto', 'pc', 'handheld'])
        .default('auto')
        .describe('Listing type ("auto" tries PC first, then handheld)'),
      includeComments: z.boolean().default(false).describe('Include user comments'),
    },
    READ_ONLY_ANNOTATIONS,
    async ({ id, type, includeComments }) => {
      try {
        if (type === 'pc') {
          const detail = await client.getPcListing(id, { includeComments })
          return okJson(formatDetailPayload(detail, 'pc'))
        }
        if (type === 'handheld') {
          const detail = await client.getListing(id, { includeComments })
          return okJson(formatDetailPayload(detail, 'handheld'))
        }
        try {
          const detail = await client.getPcListing(id, { includeComments })
          return okJson(formatDetailPayload(detail, 'pc'))
        } catch (err) {
          if (err instanceof EmuReadyApiError && err.status === 404) {
            const detail = await client.getListing(id, { includeComments })
            return okJson(formatDetailPayload(detail, 'handheld'))
          }
          throw err
        }
      } catch (err) {
        return errText(err)
      }
    },
  )

  // 4. get_emulator_config
  server.tool(
    'get_emulator_config',
    'Generate a ready-to-use emulator configuration file (.ini) from a handheld listing ID (supported for emulators like Eden, Azahar, GameNative).',
    {
      listingId: z.string().uuid().describe('Handheld listing UUID'),
      emulatorType: z.enum(['azahar', 'eden', 'gamenative']).optional().describe('Optional emulator config format override'),
      packageName: z.string().optional().describe('Optional Android package name override'),
    },
    READ_ONLY_ANNOTATIONS,
    async ({ listingId, emulatorType, packageName }) => {
      try {
        const res = await client.getEmulatorConfig(listingId, { emulatorType, packageName })
        return okJson(res)
      } catch (err) {
        return errText(err)
      }
    },
  )

  // 5. get_device_compatibility
  server.tool(
    'get_device_compatibility',
    'Get aggregated compatibility scores (0-100) by system and emulator for a handheld device (same engine as RetroCatalog integration). Provide deviceId OR both deviceBrandName and deviceModelName.',
    {
      deviceId: z.string().uuid().optional().describe('Device UUID'),
      deviceBrandName: z.string().optional().describe('Device brand (e.g. "Retroid")'),
      deviceModelName: z.string().optional().describe('Device model (e.g. "Pocket 5")'),
      systems: z.array(z.string()).optional().describe('Optional system filter (names or UUIDs)'),
      includeEmulatorBreakdown: z.boolean().default(true).describe('Include per-emulator scores'),
      minListingCount: z.number().int().min(0).default(1).describe('Minimum listings required per system'),
    },
    READ_ONLY_ANNOTATIONS,
    async (args) => {
      try {
        if (!args.deviceId && !(args.deviceBrandName && args.deviceModelName)) {
          throw new Error('Provide either deviceId or both deviceBrandName and deviceModelName.')
        }
        const res = await client.getDeviceCompatibility(args)
        return okJson(res)
      } catch (err) {
        return errText(err)
      }
    },
  )

  // 6. search_games
  server.tool(
    'search_games',
    'Search games in the EmuReady catalog, list popular games, or fetch a single game by UUID.',
    {
      gameId: z.string().uuid().optional().describe('If provided, fetch full details for this game UUID'),
      popular: z.boolean().default(false).describe('Return popular games list'),
      search: z.string().optional().describe('Search by game title'),
      system: z.string().optional().describe('Filter by system name, key, or UUID'),
      page: z.number().int().min(1).default(1),
      limit: z.number().int().min(1).max(50).default(20),
    },
    READ_ONLY_ANNOTATIONS,
    async ({ gameId, popular, search, system, page, limit }) => {
      try {
        if (gameId) {
          return okJson(await client.getGame(gameId))
        }
        if (popular) {
          return okJson(await client.getPopularGames())
        }
        return okJson(await client.searchGames({ search, system, page, limit }))
      } catch (err) {
        return errText(err)
      }
    },
  )

  // 7. lookup_game_ids
  server.tool(
    'lookup_game_ids',
    'Resolve Nintendo Switch Title ID, 3DS Title ID, or Steam App ID from a game name, OR batch-lookup EmuReady compatibility by Steam App IDs.',
    {
      platform: z
        .enum(['switch', '3ds', 'steam', 'steam-batch'])
        .describe('Lookup mode: switch/3ds/steam by gameName, or steam-batch by steamAppIds'),
      gameName: z.string().optional().describe('Game title (for switch, 3ds, steam)'),
      steamAppIds: z.array(z.string()).optional().describe('List of Steam App IDs (for steam-batch, up to 1000)'),
      emulatorName: z.string().optional().describe('Optional emulator filter for steam-batch'),
      maxListingsPerGame: z.number().int().min(1).max(50).default(1).describe('Max listings per game for steam-batch'),
      minimal: z.boolean().default(true).describe('Compact response for steam-batch'),
    },
    READ_ONLY_ANNOTATIONS,
    async (args) => {
      try {
        if (args.platform === 'steam-batch') {
          if (!args.steamAppIds?.length) {
            throw new Error('steamAppIds is required for platform="steam-batch"')
          }
          return okJson(
            await client.batchLookupSteamAppIds({
              steamAppIds: args.steamAppIds,
              emulatorName: args.emulatorName,
              maxListingsPerGame: args.maxListingsPerGame,
              minimal: args.minimal,
            }),
          )
        }
        if (!args.gameName) {
          throw new Error(`gameName is required for platform="${args.platform}"`)
        }
        return okJson(await client.lookupTitleId(args.platform, args.gameName))
      } catch (err) {
        return errText(err)
      }
    },
  )

  // 8. list_reference_data
  server.tool(
    'list_reference_data',
    'List or search EmuReady reference data: systems, emulators, performanceScales, devices, cpus, gpus, socs, or global stats.',
    {
      kind: z
        .enum(['stats', 'systems', 'emulators', 'performanceScales', 'devices', 'cpus', 'gpus', 'socs'])
        .describe('Which reference table to query'),
      search: z.string().optional().describe('Optional search string (for emulators, devices, cpus, gpus, socs)'),
      limit: z.number().int().min(1).max(100).default(50).describe('Max rows to return'),
      page: z.number().int().min(1).default(1).describe('Page number (for cpus, gpus, socs)'),
    },
    READ_ONLY_ANNOTATIONS,
    async ({ kind, search, limit, page }) => {
      try {
        switch (kind) {
          case 'stats':
            return okJson(await client.getStats())
          case 'systems':
            return okJson(await client.getSystems())
          case 'performanceScales':
            return okJson(await client.getPerformanceScales())
          case 'emulators':
            return okJson(await client.getEmulators({ search, limit }))
          case 'devices':
            return okJson(await client.getDevices({ search, limit }))
          case 'cpus':
            return okJson(await client.getCpus({ search, limit, page }))
          case 'gpus':
            return okJson(await client.getGpus({ search, limit, page }))
          case 'socs':
            return okJson(await client.getSocs({ search, limit, page }))
        }
      } catch (err) {
        return errText(err)
      }
    },
  )

  // 9. query_from_url
  server.tool(
    'query_from_url',
    'Parse and execute any EmuReady website URL directly (e.g. https://www.emuready.com/pc-listings?... or /listings?... or a listing/game detail URL).',
    {
      url: z.string().describe('Full EmuReady URL or path+query'),
      limit: z.number().int().min(1).max(100).optional().describe('Optional limit override'),
      page: z.number().int().min(1).optional().describe('Optional page override'),
    },
    READ_ONLY_ANNOTATIONS,
    async ({ url, limit, page }) => {
      try {
        const out = await client.queryFromUrl(url, { limit, page })
        if (out.kind === 'pc-listings') {
          return okJson({
            kind: out.kind,
            pagination: out.result.pagination,
            meta: out.result.meta,
            listings: out.result.listings.map(summarizePcListing),
          })
        }
        if (out.kind === 'listings') {
          return okJson({
            kind: out.kind,
            pagination: out.result.pagination,
            meta: out.result.meta,
            listings: out.result.listings.map(summarizeHandheldListing),
          })
        }
        if (out.kind === 'pc-listing-detail') {
          return okJson(formatDetailPayload(out.result, 'pc'))
        }
        if (out.kind === 'listing-detail') {
          return okJson(formatDetailPayload(out.result, 'handheld'))
        }
        return okJson(out)
      } catch (err) {
        return errText(err)
      }
    },
  )

  return server
}
