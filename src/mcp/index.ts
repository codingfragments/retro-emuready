#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createEmuReadyMcpServer } from './server.js'

async function main() {
  const server = createEmuReadyMcpServer()
  const transport = new StdioServerTransport()
  await server.connect(transport)
}

main().catch((err: unknown) => {
  console.error('emuready-mcp fatal error:', err)
  process.exit(1)
})
