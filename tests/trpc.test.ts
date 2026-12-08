import { describe, expect, it, vi } from 'vitest'
import { EmuReadyApiError, TrpcClient } from '../src/client/trpc.js'

function mockResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

describe('TrpcClient', () => {
  it('encodes SuperJSON input and omits Origin on mobile surface', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      mockResponse(
        { result: { data: { json: { ok: true } } } },
        200,
        { 'x-ratelimit-limit': '100', 'x-ratelimit-window': '180000' },
      ),
    )

    const client = new TrpcClient({ baseUrl: 'https://www.emuready.com', fetchImpl: fetchMock })
    const res = await client.query<{ ok: boolean }>('mobile', 'games.get', { search: 'zelda', limit: 5 })

    expect(res).toEqual({ ok: true })
    expect(client.getRateLimitInfo()).toEqual({ limit: 100, windowMs: 180000, retryAfterSec: undefined })

    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain('/api/mobile/trpc/games.get?input=')
    expect(decodeURIComponent(String(url))).toContain('{"json":{"search":"zelda","limit":5}}')
    const headers = init?.headers as Record<string, string>
    expect(headers['Origin']).toBeUndefined()
  })

  it('sends Origin and Referer headers on web surface', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      mockResponse({ result: { data: { json: { pcListings: [] } } } }),
    )

    const client = new TrpcClient({ baseUrl: 'https://www.emuready.com', fetchImpl: fetchMock })
    await client.query('web', 'pcListings.get', { page: 1 })

    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain('/api/trpc/pcListings.get?input=')
    const headers = init?.headers as Record<string, string>
    expect(headers['Origin']).toBe('https://www.emuready.com')
    expect(headers['Referer']).toBe('https://www.emuready.com/')
  })

  it('supports batched tRPC GET queries', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      mockResponse([
        { result: { data: { json: [{ id: 's1' }] } } },
        { result: { data: { json: [{ id: 49 }] } } },
      ]),
    )

    const client = new TrpcClient({ fetchImpl: fetchMock })
    const results = await client.batchQuery('mobile', [
      { procedure: 'general.systems' },
      { procedure: 'general.performanceScales' },
    ])

    expect(results).toEqual([[{ id: 's1' }], [{ id: 49 }]])
    const [url] = fetchMock.mock.calls[0]
    expect(String(url)).toContain('/api/mobile/trpc/general.systems,general.performanceScales?batch=1')
  })

  it('throws typed EmuReadyApiError on 403 middleware rejection', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      mockResponse({ error: 'Access denied. Invalid origin.' }, 403),
    )

    const client = new TrpcClient({ fetchImpl: fetchMock, maxRetries: 0 })
    await expect(client.query('web', 'pcListings.get', {})).rejects.toMatchObject({
      name: 'EmuReadyApiError',
      status: 403,
      code: 'FORBIDDEN_ORIGIN',
    } satisfies Partial<EmuReadyApiError>)
  })
})
