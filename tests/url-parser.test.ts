import { describe, expect, it } from 'vitest'
import { parseEmuReadyUrl } from '../src/client/url-parser.js'

describe('parseEmuReadyUrl', () => {
  it('parses the reference PC listings URL with JSON-encoded filter arrays', () => {
    const url =
      'https://www.emuready.com/pc-listings?systemIds=%5B%2290d549f4-dcd8-493d-9ea2-5e0ddf6364bf%22%5D&emulatorIds=%5B%2243bfc023-ec22-422d-8324-048a8ec9f28f%22%5D&sortField=game.title&sortDirection=asc&performanceIds=%5B49%2C50%5D&limit=50&page=1'

    const parsed = parseEmuReadyUrl(url)
    expect(parsed.kind).toBe('pc-listings')
    if (parsed.kind !== 'pc-listings') return

    expect(parsed.params).toEqual({
      systems: ['90d549f4-dcd8-493d-9ea2-5e0ddf6364bf'],
      emulators: ['43bfc023-ec22-422d-8324-048a8ec9f28f'],
      cpus: undefined,
      gpus: undefined,
      performances: [49, 50],
      os: undefined,
      memoryMin: undefined,
      memoryMax: undefined,
      search: undefined,
      gameId: undefined,
      sortField: 'game.title',
      sortDirection: 'asc',
      page: 1,
      limit: 50,
    })
  })

  it('parses handheld listings URLs with comma-separated and JSON filters', () => {
    const parsed = parseEmuReadyUrl(
      'https://www.emuready.com/listings?systemIds=switch&deviceIds=%5B%22dev-1%22%5D&performanceIds=49,50&searchTerm=zelda&sortField=performance.rank&sortDirection=asc&limit=25&page=2',
    )
    expect(parsed.kind).toBe('listings')
    if (parsed.kind !== 'listings') return

    expect(parsed.params.systems).toEqual(['switch'])
    expect(parsed.params.devices).toEqual(['dev-1'])
    expect(parsed.params.performances).toEqual([49, 50])
    expect(parsed.params.search).toBe('zelda')
    expect(parsed.params.sortField).toBe('performance.rank')
    expect(parsed.params.sortDirection).toBe('asc')
    expect(parsed.params.limit).toBe(25)
    expect(parsed.params.page).toBe(2)
  })

  it('parses detail URLs for pc-listings, listings, and games', () => {
    const id = '8e493c40-d419-485f-8f6e-be360256c977'
    expect(parseEmuReadyUrl(`https://www.emuready.com/pc-listings/${id}`)).toEqual({
      kind: 'pc-listing-detail',
      id,
    })
    expect(parseEmuReadyUrl(`/listings/${id}`)).toEqual({
      kind: 'listing-detail',
      id,
    })
    expect(parseEmuReadyUrl(`https://emuready.com/games/${id}`)).toEqual({
      kind: 'game-detail',
      id,
    })
  })

  it('rejects unsupported paths', () => {
    expect(() => parseEmuReadyUrl('https://www.emuready.com/about')).toThrow(/Unsupported EmuReady URL/)
  })
})
