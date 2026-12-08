import { describe, expect, it, vi } from 'vitest'
import { EmuReadyClient } from '../src/client/emuready-client.js'

function trpcOk(json: unknown, status = 200): Response {
  return new Response(JSON.stringify({ result: { data: { json } } }), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const SAMPLE_SYSTEMS = [
  { id: '90d549f4-dcd8-493d-9ea2-5e0ddf6364bf', name: 'Nintendo Switch', key: 'nintendo_switch' },
]
const SAMPLE_SCALES = [
  { id: 49, label: 'Perfect', rank: 1 },
  { id: 50, label: 'Great', rank: 2 },
  { id: 51, label: 'Playable', rank: 3 },
]
const SAMPLE_EMULATORS = [
  { id: '43bfc023-ec22-422d-8324-048a8ec9f28f', name: 'Eden' },
]

describe('EmuReadyClient', () => {
  it('resolves friendly names via batched lookups and routes rich PC queries to web surface', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const s = String(url)
      if (s.includes('batch=1')) {
        return new Response(
          JSON.stringify([
            { result: { data: { json: SAMPLE_SYSTEMS } } },
            { result: { data: { json: SAMPLE_SCALES } } },
            { result: { data: { json: SAMPLE_EMULATORS } } },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      if (s.includes('/api/trpc/pcListings.get')) {
        return trpcOk({
          pcListings: [
            {
              id: 'l-1',
              gameId: 'g-1',
              emulatorId: '43bfc023-ec22-422d-8324-048a8ec9f28f',
              performanceId: 49,
              createdAt: '2026-12-01T00:00:00Z',
              game: { id: 'g-1', title: 'Hades', system: { id: '90d549f4-dcd8-493d-9ea2-5e0ddf6364bf', name: 'Nintendo Switch' } },
              emulator: { id: '43bfc023-ec22-422d-8324-048a8ec9f28f', name: 'Eden' },
              performance: { id: 49, label: 'Perfect', rank: 1 },
            },
          ],
          pagination: { total: 1, page: 1, limit: 25, pages: 1 },
        })
      }
      throw new Error(`Unexpected URL: ${s}`)
    })

    const client = new EmuReadyClient({ fetchImpl: fetchMock, cache: false })
    const res = await client.searchPcListings({
      systems: ['switch'],
      emulators: ['eden'],
      performances: ['>=great'],
      sortField: 'game.title',
      sortDirection: 'asc',
    })

    expect(res.meta.surface).toBe('web')
    expect(res.listings).toHaveLength(1)
    expect(res.listings[0].game.title).toBe('Hades')
    expect(res.meta.resolvedFilters).toMatchObject({
      systemIds: ['90d549f4-dcd8-493d-9ea2-5e0ddf6364bf'],
      emulatorIds: ['43bfc023-ec22-422d-8324-048a8ec9f28f'],
      performanceIds: [49, 50],
      sortField: 'game.title',
      sortDirection: 'asc',
    })
  })

  it('automatically falls back to mobile API with client-side filtering/sorting when web returns 403', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const s = String(url)
      if (s.includes('/api/trpc/pcListings.get')) {
        return new Response(JSON.stringify({ error: 'Access denied. Invalid origin.' }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        })
      }
      if (s.includes('/api/mobile/trpc/pcListings.get')) {
        return trpcOk({
          listings: [
            {
              id: 'l-2',
              gameId: 'g-2',
              emulatorId: '43bfc023-ec22-422d-8324-048a8ec9f28f',
              performanceId: 51,
              createdAt: '2026-12-01T00:00:00Z',
              game: { id: 'g-2', title: 'Zelda', systemId: '90d549f4-dcd8-493d-9ea2-5e0ddf6364bf' },
              emulator: { id: '43bfc023-ec22-422d-8324-048a8ec9f28f', name: 'Eden' },
              performance: { id: 51, label: 'Playable', rank: 3 },
            },
            {
              id: 'l-1',
              gameId: 'g-1',
              emulatorId: '43bfc023-ec22-422d-8324-048a8ec9f28f',
              performanceId: 49,
              createdAt: '2026-12-02T00:00:00Z',
              game: { id: 'g-1', title: 'Celeste', systemId: '90d549f4-dcd8-493d-9ea2-5e0ddf6364bf' },
              emulator: { id: '43bfc023-ec22-422d-8324-048a8ec9f28f', name: 'Eden' },
              performance: { id: 49, label: 'Perfect', rank: 1 },
            },
            {
              id: 'l-3',
              gameId: 'g-3',
              emulatorId: '43bfc023-ec22-422d-8324-048a8ec9f28f',
              performanceId: 50,
              createdAt: '2026-12-03T00:00:00Z',
              game: { id: 'g-3', title: 'Animal Crossing', systemId: '90d549f4-dcd8-493d-9ea2-5e0ddf6364bf' },
              emulator: { id: '43bfc023-ec22-422d-8324-048a8ec9f28f', name: 'Eden' },
              performance: { id: 50, label: 'Great', rank: 2 },
            },
          ],
          pagination: { total: 3, page: 1, limit: 25, pages: 1 },
        })
      }
      throw new Error(`Unexpected URL: ${s}`)
    })

    const client = new EmuReadyClient({ fetchImpl: fetchMock, cache: false, maxRetries: 0 })
    const res = await client.searchPcListings({
      systems: ['90d549f4-dcd8-493d-9ea2-5e0ddf6364bf'],
      emulators: ['43bfc023-ec22-422d-8324-048a8ec9f28f'],
      performances: [49, 50],
      sortField: 'game.title',
      sortDirection: 'asc',
    })

    expect(res.meta.surface).toBe('mobile')
    expect(res.meta.warnings?.[0]).toContain('403')
    // Playable (51) filtered out, remaining sorted A-Z
    expect(res.listings.map((l) => l.game.title)).toEqual(['Animal Crossing', 'Celeste'])
  })
})
