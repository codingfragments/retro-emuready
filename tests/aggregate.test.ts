import { describe, expect, it } from 'vitest'
import { aggregateHandheldListingsByGame, aggregatePcListingsByGame } from '../src/client/aggregate.js'
import {
  formatAggregatedHandheldCsv,
  formatAggregatedHandheldTable,
  formatAggregatedPcCsv,
  formatAggregatedPcTable,
} from '../src/cli/format.js'
import type {
  HandheldListingsResponse,
  HandheldListingSummary,
  PcListingsResponse,
  PcListingSummary,
} from '../src/types.js'

function makePcListing(overrides: Partial<PcListingSummary> & { id: string }): PcListingSummary {
  return {
    gameId: 'g-1',
    emulatorId: 'e-eden',
    performanceId: 50,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    memorySize: 16,
    os: 'WINDOWS',
    osVersion: 'Windows 11',
    upvoteCount: 0,
    downvoteCount: 0,
    successRate: 0.5,
    game: {
      id: 'g-1',
      title: 'Test Game',
      systemId: 'sys-switch',
      system: { id: 'sys-switch', name: 'Nintendo Switch', key: 'nintendo_switch' },
    },
    cpu: { id: 'cpu-1', modelName: 'Ryzen 5 5600', brand: { id: 'b-amd', name: 'AMD' } },
    gpu: { id: 'gpu-1', modelName: 'GeForce RTX 3060', brand: { id: 'b-nv', name: 'NVIDIA' } },
    emulator: { id: 'e-eden', name: 'Eden' },
    performance: { id: 50, label: 'Great', rank: 2 },
    ...overrides,
  }
}

function makeHandheldListing(
  overrides: Partial<HandheldListingSummary> & { id: string },
): HandheldListingSummary {
  return {
    deviceId: 'd-1',
    gameId: 'g-1',
    emulatorId: 'e-eden',
    performanceId: 50,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    upvoteCount: 0,
    downvoteCount: 0,
    successRate: 0.5,
    game: {
      id: 'g-1',
      title: 'Test Game',
      systemId: 'sys-switch',
      system: { id: 'sys-switch', name: 'Nintendo Switch', key: 'nintendo_switch' },
    },
    device: {
      id: 'd-1',
      modelName: 'Pocket 5',
      brand: { id: 'b-retroid', name: 'Retroid' },
      soc: { id: 'soc-1', name: 'Snapdragon 865', manufacturer: 'Qualcomm' },
    },
    emulator: { id: 'e-eden', name: 'Eden' },
    performance: { id: 50, label: 'Great', rank: 2 },
    ...overrides,
  }
}

describe('aggregatePcListingsByGame', () => {
  it('deduplicates games including accented title variants and picks the best performance round', () => {
    const res: PcListingsResponse = {
      listings: [
        makePcListing({
          id: 'l-great',
          gameId: 'g-arceus-1',
          performanceId: 50,
          performance: { id: 50, label: 'Great', rank: 2 },
          game: {
            id: 'g-arceus-1',
            title: 'Pokemon Legends: Arceus',
            systemId: 'sys-switch',
            system: { id: 'sys-switch', name: 'Nintendo Switch' },
          },
          os: 'LINUX',
          osVersion: 'Arch Linux',
        }),
        makePcListing({
          id: 'l-perfect',
          gameId: 'g-arceus-2',
          performanceId: 49,
          performance: { id: 49, label: 'Perfect', rank: 1 },
          game: {
            id: 'g-arceus-2',
            title: 'Pokémon Legends: Arceus',
            systemId: 'sys-switch',
            system: { id: 'sys-switch', name: 'Nintendo Switch' },
          },
          os: 'WINDOWS',
          osVersion: 'Windows 11 Pro',
          memorySize: 32,
          cpu: { id: 'c2', modelName: 'Ryzen 7 7800X3D', brand: { id: 'b-amd', name: 'AMD' } },
          gpu: { id: 'g2', modelName: 'GeForce RTX 4080 Super', brand: { id: 'b-nv', name: 'NVIDIA' } },
        }),
      ],
      pagination: { total: 2, page: 1, limit: 25, pages: 1, hasNextPage: false },
      meta: { surface: 'web' },
    }

    const agg = aggregatePcListingsByGame(res)
    expect(agg.summary).toEqual({
      uniqueGames: 1,
      totalListingsProcessed: 2,
      totalListingsAvailable: 2,
      partial: false,
    })
    expect(agg.meta.warnings).toBeUndefined()
    expect(agg.games).toHaveLength(1)
    expect(agg.games[0]).toMatchObject({
      game: 'Pokémon Legends: Arceus',
      bestPerformance: 'Perfect',
      performanceRank: 1,
      reportCount: 2,
      os: 'WINDOWS',
      osVersion: 'Windows 11 Pro',
      cpu: 'AMD Ryzen 7 7800X3D',
      gpu: 'NVIDIA GeForce RTX 4080 Super',
      memorySizeGb: 32,
      listingId: 'l-perfect',
    })
  })

  it('breaks ties by successRate, net votes, hardware completeness, and recency', () => {
    const res: PcListingsResponse = {
      listings: [
        makePcListing({
          id: 'l-nogpu',
          performanceId: 49,
          performance: { id: 49, label: 'Perfect', rank: 1 },
          successRate: 0.9,
          upvoteCount: 2,
          gpu: null,
          updatedAt: '2026-05-01T00:00:00Z',
        }),
        makePcListing({
          id: 'l-withgpu',
          performanceId: 49,
          performance: { id: 49, label: 'Perfect', rank: 1 },
          successRate: 0.9,
          upvoteCount: 2,
          gpu: { id: 'g1', modelName: 'AMD Integrated Graphics', brand: { id: 'b-amd', name: 'AMD' } },
          updatedAt: '2026-04-01T00:00:00Z',
        }),
      ],
      pagination: { total: 2, page: 1, limit: 25, pages: 1 },
      meta: { surface: 'web' },
    }

    const agg = aggregatePcListingsByGame(res)
    expect(agg.games[0].listingId).toBe('l-withgpu')
    // Brand should not be duplicated when modelName already starts with brand
    expect(agg.games[0].gpu).toBe('AMD Integrated Graphics')
  })

  it('keeps same-titled games on different systems separate', () => {
    const res: PcListingsResponse = {
      listings: [
        makePcListing({
          id: 'l-sw',
          gameId: 'g-sw',
          game: {
            id: 'g-sw',
            title: 'Minecraft',
            systemId: 'sys-switch',
            system: { id: 'sys-switch', name: 'Nintendo Switch' },
          },
        }),
        makePcListing({
          id: 'l-wiiu',
          gameId: 'g-wiiu',
          game: {
            id: 'g-wiiu',
            title: 'Minecraft',
            systemId: 'sys-wiiu',
            system: { id: 'sys-wiiu', name: 'Nintendo Wii U' },
          },
        }),
      ],
      pagination: { total: 2, page: 1, limit: 25, pages: 1 },
      meta: { surface: 'web' },
    }

    const agg = aggregatePcListingsByGame(res)
    expect(agg.games).toHaveLength(2)
    expect(agg.games.map((g) => g.system)).toEqual(['Nintendo Switch', 'Nintendo Wii U'])
  })

  it('emits a partial-page warning when not all pages were fetched', () => {
    const res: PcListingsResponse = {
      listings: [makePcListing({ id: 'l-1' })],
      pagination: { total: 513, page: 1, limit: 25, pages: 21, hasNextPage: true },
      meta: { surface: 'web' },
    }

    const agg = aggregatePcListingsByGame(res)
    expect(agg.summary.partial).toBe(true)
    expect(agg.meta.warnings?.[0]).toContain('--all --max-pages 21')
  })
})

describe('aggregateHandheldListingsByGame & formatters', () => {
  it('aggregates handheld listings and formats text table & CSV cleanly', () => {
    const res: HandheldListingsResponse = {
      listings: [
        makeHandheldListing({
          id: 'h-1',
          performanceId: 50,
          performance: { id: 50, label: 'Great', rank: 2 },
        }),
        makeHandheldListing({
          id: 'h-2',
          performanceId: 49,
          performance: { id: 49, label: 'Perfect', rank: 1 },
          device: {
            id: 'd-2',
            modelName: 'Odin 2',
            brand: { id: 'b-ayn', name: 'AYN' },
            soc: { id: 'soc-2', name: 'Snapdragon 8 Gen 2', manufacturer: 'Qualcomm' },
          },
        }),
      ],
      pagination: { total: 50, page: 1, limit: 25, pages: 2, hasNextPage: true },
      meta: { surface: 'mobile' },
    }

    const agg = aggregateHandheldListingsByGame(res)
    expect(agg.summary.uniqueGames).toBe(1)
    expect(agg.summary.partial).toBe(true)
    expect(agg.meta.warnings?.[0]).toContain('--all')
    expect(agg.meta.warnings?.[0]).not.toContain('--max-pages')
    expect(agg.games[0]).toMatchObject({
      bestPerformance: 'Perfect',
      reportCount: 2,
      device: 'AYN Odin 2',
      soc: 'Qualcomm Snapdragon 8 Gen 2',
      listingId: 'h-2',
    })

    const table = formatAggregatedHandheldTable(agg)
    expect(table).toContain('AYN Odin 2')
    expect(table).toContain('Warning:')

    const csv = formatAggregatedHandheldCsv(agg)
    const [header, row] = csv.split('\n')
    expect(header).toBe(
      'game,system,bestPerformance,performanceRank,reportCount,device,soc,emulator,successRate,upVotes,downVotes,listingId,updatedAt',
    )
    expect(row).toContain('AYN Odin 2')
  })

  it('formats PC aggregated text table and CSV with OS, CPU, GPU, RAM', () => {
    const res: PcListingsResponse = {
      listings: [
        makePcListing({
          id: 'p-1',
          game: {
            id: 'g-1',
            title: 'Super Mario, Odyssey',
            systemId: 'sys-switch',
            system: { id: 'sys-switch', name: 'Nintendo Switch' },
          },
          performanceId: 49,
          performance: { id: 49, label: 'Perfect', rank: 1 },
          os: 'LINUX',
          osVersion: 'Arch Linux',
          memorySize: 32,
          gpu: null,
        }),
      ],
      pagination: { total: 1, page: 1, limit: 25, pages: 1 },
      meta: { surface: 'web' },
    }

    const agg = aggregatePcListingsByGame(res)
    const table = formatAggregatedPcTable(agg)
    expect(table).toContain('LINUX (Arch Linux)')
    expect(table).toContain('None / iGPU')
    expect(table).toContain('32 GB')
    expect(table).not.toContain('Warning:')

    const csv = formatAggregatedPcCsv(agg)
    const [header, row] = csv.split('\n')
    expect(header).toBe(
      'game,system,bestPerformance,performanceRank,reportCount,os,osVersion,cpu,gpu,memorySizeGb,emulator,successRate,upVotes,downVotes,listingId,updatedAt',
    )
    expect(row).toContain('"Super Mario, Odyssey"')
    expect(row).toContain('Arch Linux')
  })
})
