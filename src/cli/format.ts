import type {
  AggregatedHandheldListingsResponse,
  AggregatedPcListingsResponse,
  DeviceCompatibilityResult,
  HandheldListingDetail,
  HandheldListingsResponse,
  PcListingDetail,
  PcListingsResponse,
} from '../types.js'

function truncate(str: string, max: number): string {
  if (str.length <= max) return str
  return max <= 1 ? str.slice(0, max) : `${str.slice(0, max - 1)}…`
}

export function renderTable(headers: string[], rows: string[][], maxColWidths?: number[]): string {
  if (rows.length === 0) return '(no results)'

  const widths = headers.map((h, i) => {
    const cap = maxColWidths?.[i] ?? 48
    const maxData = rows.reduce((m, r) => Math.max(m, (r[i] ?? '').length), h.length)
    return Math.min(maxData, cap)
  })

  const fmtRow = (cells: string[]) =>
    cells.map((c, i) => truncate(c ?? '', widths[i]).padEnd(widths[i])).join('  ')

  const sep = widths.map((w) => '─'.repeat(w)).join('──')
  return [fmtRow(headers), sep, ...rows.map(fmtRow)].join('\n')
}

export function toCsv(headers: string[], rows: string[][]): string {
  const esc = (v: string) => {
    if (/[",\n\r]/.test(v)) return `"${v.replace(/"/g, '""')}"`
    return v
  }
  return [headers.map(esc).join(','), ...rows.map((r) => r.map((c) => esc(c ?? '')).join(','))].join('\n')
}

export function formatSuccessRate(rate?: number | null, up?: number, down?: number): string {
  const total = (up ?? 0) + (down ?? 0)
  if (total === 0) return '—'
  if (rate !== null && rate !== undefined) {
    return `${Math.round(rate * 100)}% (${up ?? 0}/${total})`
  }
  return `${up ?? 0}/${total}`
}

export function formatPcListingsTable(res: PcListingsResponse): string {
  const headers = ['Game', 'System', 'Emulator', 'Perf', 'CPU', 'GPU', 'OS / RAM', 'Votes', 'ID']
  const rows = res.listings.map((it) => {
    const cpu = it.cpu ? `${it.cpu.brand?.name ? it.cpu.brand.name + ' ' : ''}${it.cpu.modelName}` : '—'
    const gpu = it.gpu ? `${it.gpu.brand?.name ? it.gpu.brand.name + ' ' : ''}${it.gpu.modelName}` : 'iGPU/—'
    const osRam = [it.os ?? '—', it.memorySize ? `${it.memorySize}GB` : null].filter(Boolean).join(' ')
    const up = it.upVotes ?? it.upvoteCount ?? 0
    const down = it.downVotes ?? it.downvoteCount ?? 0
    return [
      it.game?.title ?? '—',
      it.game?.system?.name ?? '—',
      it.emulator?.name ?? '—',
      it.performance?.label ?? String(it.performanceId),
      cpu,
      gpu,
      osRam,
      formatSuccessRate(it.successRate, up, down),
      it.id,
    ]
  })

  const table = renderTable(headers, rows, [34, 18, 14, 10, 22, 22, 14, 13, 36])
  const footerParts = [
    `Showing ${res.listings.length} of ${res.pagination.total} PC listings (page ${res.pagination.page}/${res.pagination.pages}, via ${res.meta.surface})`,
  ]
  if (res.meta.warnings?.length) {
    for (const w of res.meta.warnings) footerParts.push(`Warning: ${w}`)
  }
  return `${table}\n\n${footerParts.join('\n')}`
}

export function formatPcListingsCsv(res: PcListingsResponse): string {
  const headers = ['id', 'game', 'system', 'emulator', 'performance', 'performanceId', 'cpu', 'gpu', 'os', 'memorySizeGb', 'successRate', 'upVotes', 'downVotes', 'createdAt', 'notes']
  const rows = res.listings.map((it) => [
    it.id,
    it.game?.title ?? '',
    it.game?.system?.name ?? '',
    it.emulator?.name ?? '',
    it.performance?.label ?? '',
    String(it.performanceId),
    it.cpu?.modelName ?? '',
    it.gpu?.modelName ?? '',
    it.os ?? '',
    it.memorySize != null ? String(it.memorySize) : '',
    it.successRate != null ? String(it.successRate) : '',
    String(it.upVotes ?? it.upvoteCount ?? 0),
    String(it.downVotes ?? it.downvoteCount ?? 0),
    it.createdAt ?? '',
    it.notes ?? '',
  ])
  return toCsv(headers, rows)
}

export function formatAggregatedPcTable(res: AggregatedPcListingsResponse): string {
  const distinctSystems = new Set(res.games.map((g) => g.system).filter(Boolean))
  const showSystem = distinctSystems.size > 1

  const headers = showSystem
    ? ['Game', 'System', 'Best Perf', 'Reports', 'OS', 'CPU', 'GPU', 'RAM', 'Emulator']
    : ['Game', 'Best Perf', 'Reports', 'OS', 'CPU', 'GPU', 'RAM', 'Emulator']
  const maxWidths = showSystem
    ? [34, 18, 10, 7, 24, 24, 24, 7, 14]
    : [36, 10, 7, 26, 26, 26, 7, 14]

  const rows = res.games.map((g) => {
    const osLabel = g.os
      ? g.osVersion
        ? `${g.os} (${g.osVersion})`
        : g.os
      : g.osVersion ?? '—'
    const ram = g.memorySizeGb != null ? `${g.memorySizeGb} GB` : '—'
    const base = [
      g.bestPerformance,
      String(g.reportCount),
      osLabel,
      g.cpu ?? '—',
      g.gpu ?? 'None / iGPU',
      ram,
      g.emulator,
    ]
    return showSystem ? [g.game, g.system ?? '—', ...base] : [g.game, ...base]
  })

  const table = renderTable(headers, rows, maxWidths)
  const footerParts = [
    `Showing ${res.summary.uniqueGames} unique games aggregated from ${res.summary.totalListingsProcessed} of ${res.summary.totalListingsAvailable} PC listings (via ${res.meta.surface})`,
  ]
  if (res.meta.warnings?.length) {
    for (const w of res.meta.warnings) footerParts.push(`Warning: ${w}`)
  }
  return `${table}\n\n${footerParts.join('\n')}`
}

export function formatAggregatedPcCsv(res: AggregatedPcListingsResponse): string {
  const headers = [
    'game',
    'system',
    'bestPerformance',
    'performanceRank',
    'reportCount',
    'os',
    'osVersion',
    'cpu',
    'gpu',
    'memorySizeGb',
    'emulator',
    'successRate',
    'upVotes',
    'downVotes',
    'listingId',
    'updatedAt',
  ]
  const rows = res.games.map((g) => [
    g.game,
    g.system ?? '',
    g.bestPerformance,
    g.performanceRank != null ? String(g.performanceRank) : '',
    String(g.reportCount),
    g.os ?? '',
    g.osVersion ?? '',
    g.cpu ?? '',
    g.gpu ?? '',
    g.memorySizeGb != null ? String(g.memorySizeGb) : '',
    g.emulator,
    g.successRate != null ? String(g.successRate) : '',
    String(g.upVotes),
    String(g.downVotes),
    g.listingId,
    g.updatedAt ?? g.createdAt,
  ])
  return toCsv(headers, rows)
}

export function formatHandheldListingsTable(res: HandheldListingsResponse): string {
  const headers = ['Game', 'System', 'Device', 'SoC', 'Emulator', 'Perf', 'Votes', 'ID']
  const rows = res.listings.map((it) => {
    const dev = it.device
      ? `${it.device.brand?.name ? it.device.brand.name + ' ' : ''}${it.device.modelName}`
      : '—'
    const soc = it.device?.soc?.name ?? '—'
    const up = it.upVotes ?? it.upvoteCount ?? 0
    const down = it.downVotes ?? it.downvoteCount ?? 0
    return [
      it.game?.title ?? '—',
      it.game?.system?.name ?? '—',
      dev,
      soc,
      it.emulator?.name ?? '—',
      it.performance?.label ?? String(it.performanceId),
      formatSuccessRate(it.successRate, up, down),
      it.id,
    ]
  })

  const table = renderTable(headers, rows, [34, 18, 22, 20, 14, 10, 13, 36])
  const footerParts = [
    `Showing ${res.listings.length} of ${res.pagination.total} handheld listings (page ${res.pagination.page}/${res.pagination.pages}, via ${res.meta.surface})`,
  ]
  if (res.meta.warnings?.length) {
    for (const w of res.meta.warnings) footerParts.push(`Warning: ${w}`)
  }
  return `${table}\n\n${footerParts.join('\n')}`
}

export function formatHandheldListingsCsv(res: HandheldListingsResponse): string {
  const headers = ['id', 'game', 'system', 'device', 'soc', 'emulator', 'performance', 'performanceId', 'successRate', 'upVotes', 'downVotes', 'createdAt', 'notes']
  const rows = res.listings.map((it) => [
    it.id,
    it.game?.title ?? '',
    it.game?.system?.name ?? '',
    it.device ? `${it.device.brand?.name ? it.device.brand.name + ' ' : ''}${it.device.modelName}` : '',
    it.device?.soc?.name ?? '',
    it.emulator?.name ?? '',
    it.performance?.label ?? '',
    String(it.performanceId),
    it.successRate != null ? String(it.successRate) : '',
    String(it.upVotes ?? it.upvoteCount ?? 0),
    String(it.downVotes ?? it.downvoteCount ?? 0),
    it.createdAt ?? '',
    it.notes ?? '',
  ])
  return toCsv(headers, rows)
}

export function formatAggregatedHandheldTable(res: AggregatedHandheldListingsResponse): string {
  const distinctSystems = new Set(res.games.map((g) => g.system).filter(Boolean))
  const showSystem = distinctSystems.size > 1

  const headers = showSystem
    ? ['Game', 'System', 'Best Perf', 'Reports', 'Device', 'SoC', 'Emulator']
    : ['Game', 'Best Perf', 'Reports', 'Device', 'SoC', 'Emulator']
  const maxWidths = showSystem
    ? [34, 18, 10, 7, 24, 24, 14]
    : [36, 10, 7, 26, 26, 14]

  const rows = res.games.map((g) => {
    const base = [
      g.bestPerformance,
      String(g.reportCount),
      g.device ?? '—',
      g.soc ?? '—',
      g.emulator,
    ]
    return showSystem ? [g.game, g.system ?? '—', ...base] : [g.game, ...base]
  })

  const table = renderTable(headers, rows, maxWidths)
  const footerParts = [
    `Showing ${res.summary.uniqueGames} unique games aggregated from ${res.summary.totalListingsProcessed} of ${res.summary.totalListingsAvailable} handheld listings (via ${res.meta.surface})`,
  ]
  if (res.meta.warnings?.length) {
    for (const w of res.meta.warnings) footerParts.push(`Warning: ${w}`)
  }
  return `${table}\n\n${footerParts.join('\n')}`
}

export function formatAggregatedHandheldCsv(res: AggregatedHandheldListingsResponse): string {
  const headers = [
    'game',
    'system',
    'bestPerformance',
    'performanceRank',
    'reportCount',
    'device',
    'soc',
    'emulator',
    'successRate',
    'upVotes',
    'downVotes',
    'listingId',
    'updatedAt',
  ]
  const rows = res.games.map((g) => [
    g.game,
    g.system ?? '',
    g.bestPerformance,
    g.performanceRank != null ? String(g.performanceRank) : '',
    String(g.reportCount),
    g.device ?? '',
    g.soc ?? '',
    g.emulator,
    g.successRate != null ? String(g.successRate) : '',
    String(g.upVotes),
    String(g.downVotes),
    g.listingId,
    g.updatedAt ?? g.createdAt,
  ])
  return toCsv(headers, rows)
}

export function formatListingDetail(detail: PcListingDetail | HandheldListingDetail, kind: 'pc' | 'handheld'): string {
  const lines: string[] = []
  lines.push(`${detail.game?.title ?? 'Unknown Game'} (${detail.game?.system?.name ?? 'Unknown System'})`)
  lines.push('─'.repeat(60))
  lines.push(`ID:          ${detail.id}`)
  lines.push(`Type:        ${kind === 'pc' ? 'PC Listing' : 'Handheld / Device Listing'}`)
  lines.push(`Emulator:    ${detail.emulator?.name ?? detail.emulatorId}`)
  lines.push(`Performance: ${detail.performance?.label ?? detail.performanceId} (rank ${detail.performance?.rank ?? '?'})`)

  if (kind === 'pc') {
    const pc = detail as PcListingDetail
    const cpu = pc.cpu ? `${pc.cpu.brand?.name ? pc.cpu.brand.name + ' ' : ''}${pc.cpu.modelName}` : '—'
    const gpu = pc.gpu ? `${pc.gpu.brand?.name ? pc.gpu.brand.name + ' ' : ''}${pc.gpu.modelName}` : 'iGPU / None'
    lines.push(`CPU:         ${cpu}`)
    lines.push(`GPU:         ${gpu}`)
    lines.push(`OS / RAM:    ${pc.os ?? '—'}${pc.osVersion ? ' ' + pc.osVersion : ''}${pc.memorySize ? ` / ${pc.memorySize} GB` : ''}`)
  } else {
    const hh = detail as HandheldListingDetail
    const dev = hh.device ? `${hh.device.brand?.name ? hh.device.brand.name + ' ' : ''}${hh.device.modelName}` : '—'
    lines.push(`Device:      ${dev}`)
    if (hh.device?.soc?.name) {
      lines.push(`SoC:         ${hh.device.soc.manufacturer ? hh.device.soc.manufacturer + ' ' : ''}${hh.device.soc.name}`)
    }
  }

  const up = detail.upVotes ?? detail.upvoteCount ?? 0
  const down = detail.downVotes ?? detail.downvoteCount ?? 0
  lines.push(`Votes:       ${formatSuccessRate(detail.successRate, up, down)}`)
  if (detail.author?.name) lines.push(`Author:      ${detail.author.name}`)
  lines.push(`Created:     ${detail.createdAt}`)
  if (detail.developerVerifications?.length) {
    lines.push(`Verified by: ${detail.developerVerifications.map((v) => v.developer?.name ?? 'Developer').join(', ')}`)
  }

  if (detail.notes) {
    lines.push('')
    lines.push('Notes:')
    lines.push(detail.notes.trim())
  }

  if (detail.customFieldValues?.length) {
    lines.push('')
    lines.push(`Emulator Settings (${detail.customFieldValues.length}):`)
    const byCat = new Map<string, Array<{ label: string; value: string }>>()
    for (const cfv of detail.customFieldValues) {
      const cat = cfv.customFieldDefinition.category?.name ?? 'General'
      const unit = cfv.customFieldDefinition.rangeUnit ? ` ${cfv.customFieldDefinition.rangeUnit}` : ''
      const valStr = `${String(cfv.value)}${unit}`
      const arr = byCat.get(cat) ?? []
      arr.push({ label: cfv.customFieldDefinition.label, value: valStr })
      byCat.set(cat, arr)
    }
    for (const [cat, entries] of byCat) {
      lines.push(`  [${cat}]`)
      for (const e of entries) {
        lines.push(`    ${e.label}: ${e.value}`)
      }
    }
  }

  if (detail.comments?.length) {
    lines.push('')
    lines.push(`Comments (${detail.comments.length}):`)
    for (const c of detail.comments) {
      lines.push(`  - ${c.user?.name ?? 'User'} (${c.createdAt.slice(0, 10)}): ${c.content.replace(/\s+/g, ' ').trim()}`)
    }
  }

  return lines.join('\n')
}

export function formatDeviceCompatibility(res: DeviceCompatibilityResult): string {
  const lines: string[] = []
  lines.push(`${res.device.brandName} ${res.device.modelName}${res.device.socName ? ` (${res.device.socName})` : ''}`)
  lines.push('─'.repeat(60))
  const headers = ['System', 'Score', 'Conf', 'Listings', 'Top Emulators']
  const rows = (res.systems ?? []).map((s) => {
    const emus = (s.emulators ?? [])
      .slice(0, 3)
      .map((e) => `${e.name} (${Math.round(e.avgCompatibilityScore)}, n=${e.listingCount})`)
      .join(', ')
    return [
      s.name,
      `${Math.round(s.compatibilityScore)}/100`,
      s.confidence ?? '—',
      String(s.metrics?.totalListings ?? 0),
      emus || '—',
    ]
  })
  lines.push(renderTable(headers, rows, [26, 8, 8, 9, 48]))
  return lines.join('\n')
}
