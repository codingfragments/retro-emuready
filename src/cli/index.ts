#!/usr/bin/env node
import { writeFile } from 'node:fs/promises'
import { Command } from 'commander'
import { aggregateHandheldListingsByGame, aggregatePcListingsByGame } from '../client/aggregate.js'
import { EmuReadyClient } from '../client/emuready-client.js'
import { EmuReadyApiError } from '../client/trpc.js'
import {
  formatAggregatedHandheldCsv,
  formatAggregatedHandheldTable,
  formatAggregatedPcCsv,
  formatAggregatedPcTable,
  formatDeviceCompatibility,
  formatHandheldListingsCsv,
  formatHandheldListingsTable,
  formatListingDetail,
  formatPcListingsCsv,
  formatPcListingsTable,
  renderTable,
} from './format.js'
import type {
  ApiMode,
  HandheldListingDetail,
  HandheldListingsResponse,
  HandheldListingSortField,
  PcListingDetail,
  PcListingsResponse,
  PcListingSortField,
  SortDirection,
} from '../types.js'

function collectList(value: string, prev: string[] = []): string[] {
  const parts = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return [...prev, ...parts]
}

interface GlobalOpts {
  json?: boolean
  jsonl?: boolean
  csv?: boolean
  mode?: ApiMode
  apiKey?: string
  baseUrl?: string
  cache?: boolean
}

function createClient(globals: GlobalOpts): EmuReadyClient {
  return new EmuReadyClient({
    apiMode: globals.mode,
    apiKey: globals.apiKey,
    baseUrl: globals.baseUrl,
    cache: globals.cache === false ? false : undefined,
  })
}

function outputJsonOrJsonl(data: unknown, globals: GlobalOpts, listItems?: unknown[]): boolean {
  if (globals.json) {
    console.log(JSON.stringify(data, null, 2))
    return true
  }
  if (globals.jsonl) {
    const items = listItems ?? (Array.isArray(data) ? data : [data])
    for (const item of items) {
      console.log(JSON.stringify(item))
    }
    return true
  }
  return false
}

function warnOnStderr(warnings?: string[]): void {
  if (!warnings?.length) return
  for (const w of warnings) {
    console.error(`Warning: ${w}`)
  }
}

function outputPcListings(res: PcListingsResponse, globals: GlobalOpts, aggregated?: boolean): void {
  if (aggregated) {
    const agg = aggregatePcListingsByGame(res)
    if (outputJsonOrJsonl(agg, globals, agg.games)) {
      if (agg.summary.partial) warnOnStderr(agg.meta.warnings)
      return
    }
    if (globals.csv) {
      console.log(formatAggregatedPcCsv(agg))
      if (agg.summary.partial) warnOnStderr(agg.meta.warnings)
      return
    }
    console.log(formatAggregatedPcTable(agg))
    return
  }

  if (outputJsonOrJsonl(res, globals, res.listings)) return
  if (globals.csv) {
    console.log(formatPcListingsCsv(res))
    return
  }
  console.log(formatPcListingsTable(res))
}

function outputHandheldListings(res: HandheldListingsResponse, globals: GlobalOpts, aggregated?: boolean): void {
  if (aggregated) {
    const agg = aggregateHandheldListingsByGame(res)
    if (outputJsonOrJsonl(agg, globals, agg.games)) {
      if (agg.summary.partial) warnOnStderr(agg.meta.warnings)
      return
    }
    if (globals.csv) {
      console.log(formatAggregatedHandheldCsv(agg))
      if (agg.summary.partial) warnOnStderr(agg.meta.warnings)
      return
    }
    console.log(formatAggregatedHandheldTable(agg))
    return
  }

  if (outputJsonOrJsonl(res, globals, res.listings)) return
  if (globals.csv) {
    console.log(formatHandheldListingsCsv(res))
    return
  }
  console.log(formatHandheldListingsTable(res))
}

const program = new Command()

program
  .name('emuready')
  .description('CLI for querying EmuReady emulation compatibility reports (PC & handheld)')
  .version('0.1.0')
  .option('--json', 'Output raw JSON')
  .option('--jsonl', 'Output newline-delimited JSON (one item per line)')
  .option('--csv', 'Output CSV (for listing commands)')
  .option('--mode <mode>', 'API routing mode: auto, mobile, or web', 'auto')
  .option('--api-key <key>', 'Optional EmuReady API key (or EMUREADY_API_KEY env)')
  .option('--base-url <url>', 'Override EmuReady base URL (default https://www.emuready.com)')
  .option('--no-cache', 'Disable local lookup cache')

// 1. pc-listings
program
  .command('pc-listings')
  .alias('pc')
  .description('Query PC compatibility listings (mirrors emuready.com/pc-listings)')
  .option('-s, --system <values>', 'System name, key, or UUID (repeatable or comma-separated)', collectList)
  .option('-e, --emulator <values>', 'Emulator name or UUID (repeatable or comma-separated)', collectList)
  .option('--cpu <values>', 'CPU model or UUID (repeatable or comma-separated)', collectList)
  .option('--gpu <values>', 'GPU model or UUID (repeatable or comma-separated)', collectList)
  .option(
    '-p, --perf <values>',
    'Performance ID, label (Perfect, Great, ...), or range (>=great, >=playable)',
    collectList,
  )
  .option('--os <values>', 'OS filter: WINDOWS, LINUX, MACOS, FREEBSD, OTHER', collectList)
  .option('--ram-min <gb>', 'Minimum RAM in GB', (v) => Number(v))
  .option('--ram-max <gb>', 'Maximum RAM in GB', (v) => Number(v))
  .option('-q, --search <term>', 'Search term (game title, notes, hardware)')
  .option('--game-id <uuid>', 'Filter by specific game UUID')
  .option(
    '--sort <field>',
    'Sort field: game.title, game.system.name, cpu, gpu, emulator.name, performance.rank, successRate, author.name, createdAt, memorySize',
  )
  .option('--dir <direction>', 'Sort direction: asc or desc')
  .option('-l, --limit <n>', 'Results per page (1-50)', (v) => Number(v), 25)
  .option('--page <n>', 'Page number', (v) => Number(v), 1)
  .option('--all', 'Fetch multiple pages (capped by --max-pages)')
  .option('--max-pages <n>', 'Max pages when --all is set (default 10)', (v) => Number(v), 10)
  .option('--aggregated', 'Aggregate unique games, keeping the best performance round per game')
  .action(async (opts) => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    const res = await client.searchPcListings({
      systems: opts.system,
      emulators: opts.emulator,
      cpus: opts.cpu,
      gpus: opts.gpu,
      performances: opts.perf,
      os: opts.os,
      memoryMin: opts.ramMin,
      memoryMax: opts.ramMax,
      search: opts.search,
      gameId: opts.gameId,
      sortField: opts.sort as PcListingSortField | undefined,
      sortDirection: opts.dir as SortDirection | undefined,
      limit: opts.limit,
      page: opts.page,
      all: opts.all,
      maxPages: opts.maxPages,
    })

    outputPcListings(res, globals, opts.aggregated)
  })

// 2. listings (handheld/device)
program
  .command('listings')
  .alias('handheld')
  .description('Query handheld / mobile device compatibility listings (mirrors emuready.com/listings)')
  .option('-s, --system <values>', 'System name, key, or UUID', collectList)
  .option('-e, --emulator <values>', 'Emulator name or UUID', collectList)
  .option('-d, --device <values>', 'Device model or UUID', collectList)
  .option('--soc <values>', 'SoC name or UUID', collectList)
  .option('--game-id <values>', 'Game UUID(s)', collectList)
  .option('-p, --perf <values>', 'Performance ID, label, or range (>=great)', collectList)
  .option('-q, --search <term>', 'Search term')
  .option(
    '--sort <field>',
    'Sort field: game.title, game.system.name, device, emulator.name, performance.rank, successRate, author.name, createdAt',
  )
  .option('--dir <direction>', 'Sort direction: asc or desc')
  .option('-l, --limit <n>', 'Results per page (1-50 mobile, 1-100 web)', (v) => Number(v), 25)
  .option('--page <n>', 'Page number', (v) => Number(v), 1)
  .option('--all', 'Fetch multiple pages (capped by --max-pages)')
  .option('--max-pages <n>', 'Max pages when --all is set (default 10)', (v) => Number(v), 10)
  .option('--aggregated', 'Aggregate unique games, keeping the best performance round per game')
  .action(async (opts) => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    const res = await client.searchListings({
      systems: opts.system,
      emulators: opts.emulator,
      devices: opts.device,
      socs: opts.soc,
      games: opts.gameId,
      performances: opts.perf,
      search: opts.search,
      sortField: opts.sort as HandheldListingSortField | undefined,
      sortDirection: opts.dir as SortDirection | undefined,
      limit: opts.limit,
      page: opts.page,
      all: opts.all,
      maxPages: opts.maxPages,
    })

    outputHandheldListings(res, globals, opts.aggregated)
  })

// 3. from-url
program
  .command('from-url <url>')
  .alias('url')
  .description('Execute a query directly from any emuready.com URL (/pc-listings, /listings, or detail page)')
  .option('-l, --limit <n>', 'Override limit', (v) => Number(v))
  .option('--page <n>', 'Override page', (v) => Number(v))
  .option('--all', 'Fetch multiple pages')
  .option('--max-pages <n>', 'Max pages when --all is set', (v) => Number(v), 10)
  .option('--aggregated', 'Aggregate unique games, keeping the best performance round per game')
  .action(async (url: string, opts) => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    const out = await client.queryFromUrl(url, {
      limit: opts.limit,
      page: opts.page,
      all: opts.all,
      maxPages: opts.maxPages,
    })

    if (out.kind === 'pc-listings') {
      outputPcListings(out.result, globals, opts.aggregated)
      return
    }
    if (out.kind === 'listings') {
      outputHandheldListings(out.result, globals, opts.aggregated)
      return
    }
    if (opts.aggregated) {
      console.error('Warning: --aggregated only applies to listing search URLs.')
    }
    if (out.kind === 'pc-listing-detail') {
      if (outputJsonOrJsonl(out.result, globals)) return
      console.log(formatListingDetail(out.result, 'pc'))
      return
    }
    if (out.kind === 'listing-detail') {
      if (outputJsonOrJsonl(out.result, globals)) return
      console.log(formatListingDetail(out.result, 'handheld'))
      return
    }
    console.log(JSON.stringify(out.result, null, 2))
  })

// 4. show <id>
program
  .command('show <id>')
  .description('Show full details for a PC or handheld listing (including all emulator settings & notes)')
  .option('-t, --type <type>', 'Listing type: auto, pc, or handheld', 'auto')
  .option('--comments', 'Include listing comments', false)
  .action(async (id: string, opts) => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    const type = String(opts.type).toLowerCase()

    let detail: PcListingDetail | HandheldListingDetail
    let resolvedKind: 'pc' | 'handheld'

    if (type === 'pc') {
      detail = await client.getPcListing(id, { includeComments: opts.comments })
      resolvedKind = 'pc'
    } else if (type === 'handheld') {
      detail = await client.getListing(id, { includeComments: opts.comments })
      resolvedKind = 'handheld'
    } else {
      try {
        detail = await client.getPcListing(id, { includeComments: opts.comments })
        resolvedKind = 'pc'
      } catch (err) {
        if (err instanceof EmuReadyApiError && err.status === 404) {
          detail = await client.getListing(id, { includeComments: opts.comments })
          resolvedKind = 'handheld'
        } else {
          throw err
        }
      }
    }

    if (outputJsonOrJsonl(detail, globals)) return
    console.log(formatListingDetail(detail, resolvedKind))
  })

// 5. config <listingId>
program
  .command('config <listingId>')
  .description('Generate / download an emulator .ini config for a handheld listing')
  .option('--emulator-type <type>', 'Optional override: azahar, eden, gamenative')
  .option('--package-name <pkg>', 'Optional Android package name override')
  .option('-o, --out <file>', 'Write config content to file instead of stdout')
  .action(async (listingId: string, opts) => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    const res = await client.getEmulatorConfig(listingId, {
      emulatorType: opts.emulatorType,
      packageName: opts.packageName,
    })

    if (opts.out) {
      await writeFile(opts.out, res.content, 'utf8')
      console.log(`Wrote ${res.filename} (${res.content.length} bytes) to ${opts.out}`)
      return
    }
    if (outputJsonOrJsonl(res, globals)) return
    console.log(`# ${res.filename} (${res.type})\n`)
    console.log(res.content)
  })

// 6. compat
program
  .command('compat')
  .description('Get aggregated per-system compatibility scores (0-100) for a handheld device')
  .option('--device-id <uuid>', 'Device UUID')
  .option('--brand <name>', 'Device brand name (e.g. Retroid)')
  .option('--model <name>', 'Device model name (e.g. "Pocket 5")')
  .option('-s, --system <values>', 'Filter to specific systems', collectList)
  .option('--min-listings <n>', 'Minimum listing count per system', (v) => Number(v), 1)
  .option('--no-emulators', 'Omit per-emulator breakdown')
  .action(async (opts) => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    if (!opts.deviceId && !(opts.brand && opts.model)) {
      throw new Error('Provide either --device-id <uuid> or both --brand <name> and --model <name>.')
    }
    const res = await client.getDeviceCompatibility({
      deviceId: opts.deviceId,
      deviceBrandName: opts.brand,
      deviceModelName: opts.model,
      systems: opts.system,
      minListingCount: opts.minListings,
      includeEmulatorBreakdown: opts.emulators,
    })
    if (outputJsonOrJsonl(res, globals)) return
    console.log(formatDeviceCompatibility(res))
  })

// 7. games
program
  .command('games')
  .description('Search games or list popular games')
  .option('-q, --search <term>', 'Search query')
  .option('-s, --system <name>', 'Filter by system name, key, or UUID')
  .option('--popular', 'Show popular games')
  .option('-l, --limit <n>', 'Results per page (1-50)', (v) => Number(v), 20)
  .option('--page <n>', 'Page number', (v) => Number(v), 1)
  .action(async (opts) => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    if (opts.popular) {
      const games = await client.getPopularGames()
      if (outputJsonOrJsonl(games, globals)) return
      console.log(
        renderTable(
          ['Title', 'System', 'Listings', 'PC', 'ID'],
          games.map((g) => [
            g.title,
            g.system?.name ?? '—',
            String(g._count?.listings ?? 0),
            String(g._count?.pcListings ?? 0),
            g.id,
          ]),
          [40, 20, 9, 6, 36],
        ),
      )
      return
    }
    const res = await client.searchGames({
      search: opts.search,
      system: opts.system,
      limit: opts.limit,
      page: opts.page,
    })
    if (outputJsonOrJsonl(res, globals, res.games)) return
    console.log(
      renderTable(
        ['Title', 'System', 'Listings', 'PC', 'ID'],
        res.games.map((g) => [
          g.title,
          g.system?.name ?? '—',
          String(g._count?.listings ?? 0),
          String(g._count?.pcListings ?? 0),
          g.id,
        ]),
        [40, 20, 9, 6, 36],
      ),
    )
    console.log(`\nShowing ${res.games.length} of ${res.pagination.total} games (page ${res.pagination.page}/${res.pagination.pages})`)
  })

// 8. title-id
program
  .command('title-id <gameName>')
  .description('Look up Switch Title ID, 3DS Title ID, or Steam App ID by game name')
  .option('--platform <platform>', 'Platform: switch, 3ds, or steam', 'switch')
  .action(async (gameName: string, opts) => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    const platform = String(opts.platform).toLowerCase()
    if (platform !== 'switch' && platform !== '3ds' && platform !== 'steam') {
      throw new Error('Platform must be switch, 3ds, or steam')
    }
    const res = await client.lookupTitleId(platform, gameName)
    if (outputJsonOrJsonl(res, globals)) return
    console.log(JSON.stringify(res, null, 2))
  })

// 9. Reference catalog commands
program
  .command('systems')
  .description('List all supported systems')
  .action(async () => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    const systems = await client.getSystems()
    if (outputJsonOrJsonl(systems, globals)) return
    console.log(
      renderTable(
        ['Name', 'Key', 'ID'],
        systems.map((s) => [s.name, s.key, s.id]),
        [28, 24, 36],
      ),
    )
  })

program
  .command('emulators')
  .description('List emulators')
  .option('-q, --search <term>', 'Filter by name')
  .option('-s, --system <name>', 'Filter by system')
  .action(async (opts) => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    let systemId: string | undefined
    if (opts.system) {
      const systems = await client.getSystems()
      const { resolveSystemId } = await import('../client/resolver.js')
      systemId = resolveSystemId(opts.system, systems)
    }
    const emus = await client.getEmulators({ search: opts.search, systemId })
    if (outputJsonOrJsonl(emus, globals)) return
    console.log(
      renderTable(
        ['Name', 'Systems', 'Listings', 'PC', 'ID'],
        emus.map((e) => [
          e.name,
          (e.systems ?? []).map((s) => s.name).join(', ') || '—',
          String(e._count?.listings ?? 0),
          String(e._count?.pcListings ?? 0),
          e.id,
        ]),
        [22, 34, 9, 6, 36],
      ),
    )
  })

program
  .command('perf-scales')
  .description('List performance rating scales (IDs, labels, ranks)')
  .action(async () => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    const scales = await client.getPerformanceScales()
    if (outputJsonOrJsonl(scales, globals)) return
    console.log(
      renderTable(
        ['ID', 'Rank', 'Label'],
        scales.map((s) => [String(s.id), String(s.rank), s.label]),
      ),
    )
  })

program
  .command('devices')
  .description('List or search handheld/mobile devices')
  .option('-q, --search <term>', 'Search by brand/model')
  .option('-l, --limit <n>', 'Max results', (v) => Number(v), 50)
  .action(async (opts) => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    const res = await client.getDevices({ search: opts.search, limit: opts.limit })
    if (outputJsonOrJsonl(res, globals, res.devices)) return
    console.log(
      renderTable(
        ['Brand', 'Model', 'SoC', 'Listings', 'ID'],
        res.devices.map((d) => [
          d.brandName ?? d.brand?.name ?? '—',
          d.modelName,
          d.socName ?? d.soc?.name ?? '—',
          String(d.listingsCount ?? 0),
          d.id,
        ]),
        [16, 26, 24, 9, 36],
      ),
    )
  })

program
  .command('cpus')
  .description('List or search PC CPUs')
  .option('-q, --search <term>', 'Search term')
  .option('-l, --limit <n>', 'Max results', (v) => Number(v), 50)
  .action(async (opts) => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    const res = await client.getCpus({ search: opts.search, limit: opts.limit })
    if (outputJsonOrJsonl(res, globals, res.cpus)) return
    console.log(
      renderTable(
        ['Brand', 'Model', 'PC Listings', 'ID'],
        res.cpus.map((c) => [c.brand?.name ?? '—', c.modelName, String(c._count?.pcListings ?? 0), c.id]),
        [14, 34, 11, 36],
      ),
    )
  })

program
  .command('gpus')
  .description('List or search PC GPUs')
  .option('-q, --search <term>', 'Search term')
  .option('-l, --limit <n>', 'Max results', (v) => Number(v), 50)
  .action(async (opts) => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    const res = await client.getGpus({ search: opts.search, limit: opts.limit })
    if (outputJsonOrJsonl(res, globals, res.gpus)) return
    console.log(
      renderTable(
        ['Brand', 'Model', 'PC Listings', 'ID'],
        res.gpus.map((g) => [g.brand?.name ?? '—', g.modelName, String(g._count?.pcListings ?? 0), g.id]),
        [14, 34, 11, 36],
      ),
    )
  })

program
  .command('socs')
  .description('List or search mobile/handheld SoCs')
  .option('-q, --search <term>', 'Search term')
  .option('-l, --limit <n>', 'Max results', (v) => Number(v), 50)
  .action(async (opts) => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    const res = await client.getSocs({ search: opts.search, limit: opts.limit })
    if (outputJsonOrJsonl(res, globals, res.socs)) return
    console.log(
      renderTable(
        ['Manufacturer', 'Name', 'GPU', 'ID'],
        res.socs.map((s) => [s.manufacturer ?? '—', s.name, s.gpuModel ?? '—', s.id]),
        [16, 26, 24, 36],
      ),
    )
  })

program
  .command('stats')
  .description('Show global EmuReady catalog statistics')
  .action(async () => {
    const globals = program.opts<GlobalOpts>()
    const client = createClient(globals)
    const stats = await client.getStats()
    if (outputJsonOrJsonl(stats, globals)) return
    console.log(
      renderTable(
        ['Metric', 'Count'],
        [
          ['Total Reports', String(stats.totalReports)],
          ['Handheld Listings', String(stats.totalListings)],
          ['PC Listings', String(stats.totalPcListings)],
          ['Games', String(stats.totalGames)],
          ['Devices', String(stats.totalDevices)],
          ['Emulators', String(stats.totalEmulators)],
          ['Users', String(stats.totalUsers)],
        ],
      ),
    )
  })

program
  .command('cache-clear')
  .description('Clear local EmuReady lookup cache')
  .action(async () => {
    const client = createClient(program.opts<GlobalOpts>())
    await client.clearCache()
    console.log('Cleared EmuReady lookup cache.')
  })

program.parseAsync(process.argv).catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err)
  console.error(`Error: ${message}`)
  process.exit(1)
})
