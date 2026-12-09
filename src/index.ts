export { EmuReadyClient, type EmuReadyClientOptions } from './client/emuready-client.js'
export { aggregatePcListingsByGame, aggregateHandheldListingsByGame } from './client/aggregate.js'
export { LookupCache, getDefaultCacheDir, type CacheOptions } from './client/cache.js'
export { EmuReadyApiError, TrpcClient, type TrpcClientOptions, type BatchCall } from './client/trpc.js'
export { parseEmuReadyUrl } from './client/url-parser.js'
export {
  isUuid,
  resolveSystemId,
  resolveEmulatorId,
  resolvePerformanceIds,
  resolvePcOsList,
} from './client/resolver.js'
export { createEmuReadyMcpServer } from './mcp/server.js'
export * from './types.js'
