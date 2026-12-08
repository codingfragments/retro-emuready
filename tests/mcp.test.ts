import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it, vi } from 'vitest'
import { EmuReadyClient } from '../src/client/emuready-client.js'
import { createEmuReadyMcpServer } from '../src/mcp/server.js'

function trpcOk(json: unknown): Response {
  return new Response(JSON.stringify({ result: { data: { json } } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

describe('MCP server', () => {
  it('registers all expected tools and executes query_from_url cleanly', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const s = String(url)
      if (s.includes('/api/trpc/pcListings.get')) {
        return trpcOk({
          pcListings: [
            {
              id: '8e493c40-d419-485f-8f6e-be360256c977',
              gameId: 'g-1',
              emulatorId: '43bfc023-ec22-422d-8324-048a8ec9f28f',
              performanceId: 50,
              memorySize: 64,
              os: 'LINUX',
              createdAt: '2026-12-06T00:00:00Z',
              game: {
                id: 'g-1',
                title: '13 Sentinels: Aegis Rim',
                system: { id: '90d549f4-dcd8-493d-9ea2-5e0ddf6364bf', name: 'Nintendo Switch' },
              },
              cpu: { id: 'c-1', modelName: 'Ryzen 9 7950X', brand: { id: 'b-1', name: 'AMD' } },
              gpu: { id: 'g-1', modelName: 'Radeon RX 7900 XTX', brand: { id: 'b-1', name: 'AMD' } },
              emulator: { id: '43bfc023-ec22-422d-8324-048a8ec9f28f', name: 'Eden' },
              performance: { id: 50, label: 'Great', rank: 2 },
            },
          ],
          pagination: { total: 513, page: 1, limit: 50, pages: 11 },
        })
      }
      if (s.includes('general.stats')) {
        return trpcOk({
          totalListings: 19481,
          totalPcListings: 1447,
          totalReports: 20928,
          totalGames: 6497,
          totalDevices: 808,
          totalEmulators: 50,
          totalUsers: 73429,
        })
      }
      throw new Error(`Unexpected URL: ${s}`)
    })

    const apiClient = new EmuReadyClient({ fetchImpl: fetchMock, cache: false })
    const server = createEmuReadyMcpServer(apiClient)
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()

    const mcpClient = new Client({ name: 'test-client', version: '1.0.0' })
    await Promise.all([server.connect(serverTransport), mcpClient.connect(clientTransport)])

    const { tools } = await mcpClient.listTools()
    const toolNames = tools.map((t) => t.name).sort()
    expect(toolNames).toEqual([
      'get_device_compatibility',
      'get_emulator_config',
      'get_listing_details',
      'list_reference_data',
      'lookup_game_ids',
      'query_from_url',
      'search_games',
      'search_listings',
      'search_pc_listings',
    ])

    const urlRes = await mcpClient.callTool({
      name: 'query_from_url',
      arguments: {
        url: 'https://www.emuready.com/pc-listings?systemIds=%5B%2290d549f4-dcd8-493d-9ea2-5e0ddf6364bf%22%5D&emulatorIds=%5B%2243bfc023-ec22-422d-8324-048a8ec9f28f%22%5D&sortField=game.title&sortDirection=asc&performanceIds=%5B49%2C50%5D&limit=50&page=1',
      },
    })

    expect(urlRes.isError).toBeFalsy()
    const content = urlRes.content as Array<{ type: string; text: string }>
    const payload = JSON.parse(content[0].text)
    expect(payload.kind).toBe('pc-listings')
    expect(payload.pagination.total).toBe(513)
    expect(payload.listings[0].game.title).toBe('13 Sentinels: Aegis Rim')
    expect(payload.listings[0].cpu).toBe('AMD Ryzen 9 7950X')

    const statsRes = await mcpClient.callTool({
      name: 'list_reference_data',
      arguments: { kind: 'stats' },
    })
    const statsContent = statsRes.content as Array<{ type: string; text: string }>
    expect(JSON.parse(statsContent[0].text).totalReports).toBe(20928)

    await mcpClient.close()
    await server.close()
  })
})
