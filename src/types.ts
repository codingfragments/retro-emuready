export type ApiMode = 'auto' | 'mobile' | 'web'
export type ApiSurface = 'mobile' | 'web'

export type PcOs = 'WINDOWS' | 'LINUX' | 'MACOS' | 'FREEBSD' | 'OTHER'

export type SortDirection = 'asc' | 'desc'

export type PcListingSortField =
  | 'game.title'
  | 'game.system.name'
  | 'cpu'
  | 'gpu'
  | 'emulator.name'
  | 'performance.rank'
  | 'successRate'
  | 'author.name'
  | 'createdAt'
  | 'memorySize'

export type HandheldListingSortField =
  | 'game.title'
  | 'game.system.name'
  | 'device'
  | 'emulator.name'
  | 'performance.rank'
  | 'successRate'
  | 'author.name'
  | 'createdAt'

export interface Pagination {
  total: number
  page: number
  limit: number
  pages: number
  offset?: number
  hasNextPage?: boolean
  hasPreviousPage?: boolean
}

export interface RateLimitInfo {
  limit?: number
  windowMs?: number
  retryAfterSec?: number
}

export interface Stats {
  totalListings: number
  totalPcListings: number
  totalReports: number
  totalGames: number
  totalDevices: number
  totalEmulators: number
  totalUsers: number
}

export interface SystemInfo {
  id: string
  name: string
  key: string
  tgdbPlatformId?: number | null
}

export interface PerformanceScale {
  id: number
  label: string
  rank: number
}

export interface EmulatorInfo {
  id: string
  name: string
  logo?: string | null
  description?: string | null
  repositoryUrl?: string | null
  officialUrl?: string | null
  androidGithubRepoUrl?: string | null
  systems?: Array<{ id: string; name: string; key?: string }>
  _count?: {
    listings?: number
    pcListings?: number
  }
}

export interface DeviceInfo {
  id: string
  modelName: string
  brandName?: string
  socName?: string | null
  listingsCount?: number
  brand?: { id: string; name: string }
  soc?: { id: string; name: string; manufacturer?: string | null } | null
}

export interface CpuInfo {
  id: string
  brandId?: string
  modelName: string
  brand?: { id: string; name: string }
  _count?: { pcListings?: number }
}

export interface GpuInfo {
  id: string
  brandId?: string
  modelName: string
  brand?: { id: string; name: string }
  _count?: { pcListings?: number }
}

export interface SocInfo {
  id: string
  name: string
  manufacturer?: string | null
  architecture?: string | null
  processNode?: string | null
  cpuCores?: number | null
  gpuModel?: string | null
}

export interface GameInfo {
  id: string
  title: string
  normalizedTitle?: string
  systemId: string
  imageUrl?: string | null
  boxartUrl?: string | null
  bannerUrl?: string | null
  tgdbGameId?: number | null
  isErotic?: boolean
  ageRating?: string | null
  status?: string
  createdAt?: string
  system?: { id: string; name: string; key?: string }
  _count?: {
    listings?: number
    pcListings?: number
  }
}

export interface CustomFieldValue {
  id: string
  value: unknown
  customFieldDefinition: {
    id: string
    name: string
    label: string
    type: string
    rangeUnit?: string | null
    category?: {
      id: string
      name: string
      displayOrder?: number
    } | null
  }
}

export interface AuthorSummary {
  id: string
  name?: string | null
  trustScore?: number
}

export interface DeveloperVerification {
  id?: string
  verifiedAt?: string
  notes?: string | null
  developer?: { id: string; name?: string | null }
}

export interface PcListingSummary {
  id: string
  gameId: string
  emulatorId: string
  performanceId: number
  notes?: string | null
  createdAt: string
  updatedAt?: string
  memorySize?: number | null
  os?: PcOs | null
  osVersion?: string | null
  upvoteCount?: number
  downvoteCount?: number
  voteCount?: number
  upVotes?: number
  downVotes?: number
  successRate?: number | null
  verificationCount?: number
  isVerifiedDeveloper?: boolean
  game: {
    id: string
    title: string
    normalizedTitle?: string
    systemId?: string
    system?: { id: string; name: string; key?: string }
  }
  cpu?: { id: string; modelName: string; brand?: { id: string; name: string } } | null
  gpu?: { id: string; modelName: string; brand?: { id: string; name: string } } | null
  emulator: { id: string; name: string; logo?: string | null }
  performance: PerformanceScale
  author?: AuthorSummary | null
  _count?: {
    votes?: number
    comments?: number
    reports?: number
  }
}

export interface PcListingDetail extends PcListingSummary {
  customFieldValues?: CustomFieldValue[]
  developerVerifications?: DeveloperVerification[]
  comments?: CommentItem[]
}

export interface HandheldListingSummary {
  id: string
  deviceId: string
  gameId: string
  emulatorId: string
  performanceId: number
  notes?: string | null
  createdAt: string
  updatedAt?: string
  upvoteCount?: number
  downvoteCount?: number
  voteCount?: number
  upVotes?: number
  downVotes?: number
  totalVotes?: number
  successRate?: number | null
  isVerifiedDeveloper?: boolean
  game: {
    id: string
    title: string
    normalizedTitle?: string
    systemId?: string
    system?: { id: string; name: string; key?: string }
  }
  device: {
    id: string
    modelName: string
    brand?: { id: string; name: string }
    soc?: { id: string; name: string; manufacturer?: string | null } | null
  }
  emulator: { id: string; name: string; logo?: string | null }
  performance: PerformanceScale
  author?: AuthorSummary | null
  _count?: {
    votes?: number
    comments?: number
    reports?: number
  }
}

export interface HandheldListingDetail extends HandheldListingSummary {
  customFieldValues?: CustomFieldValue[]
  developerVerifications?: DeveloperVerification[]
  comments?: CommentItem[]
}

export interface CommentItem {
  id: string
  content: string
  createdAt: string
  updatedAt?: string
  score?: number
  user?: { id: string; name?: string | null }
  replies?: CommentItem[]
}

export interface EmulatorConfigResult {
  type: string
  filename: string
  content: string
  [key: string]: unknown
}

export interface DeviceCompatibilityResult {
  device: {
    id: string
    modelName: string
    brandName: string
    socId?: string | null
    socName?: string | null
    socManufacturer?: string | null
  }
  systems: Array<{
    id: string
    name: string
    key?: string
    compatibilityScore: number
    confidence?: string
    dataSource?: string
    metrics: {
      totalListings: number
      uniqueGames: number
      avgPerformanceRank?: number
      avgSuccessRate?: number
      developerVerifiedCount?: number
      totalVotes?: number
    }
    emulators?: Array<{
      id: string
      name: string
      key?: string
      listingCount: number
      avgCompatibilityScore: number
      avgPerformanceRank?: number
      avgSuccessRate?: number
    }>
    lastUpdated?: string
  }>
  [key: string]: unknown
}

export interface PcListingsQueryParams {
  systems?: string[]
  emulators?: string[]
  cpus?: string[]
  gpus?: string[]
  performances?: Array<string | number>
  os?: string[]
  memoryMin?: number
  memoryMax?: number
  search?: string
  gameId?: string
  sortField?: PcListingSortField
  sortDirection?: SortDirection
  page?: number
  limit?: number
  all?: boolean
  maxPages?: number
}

export interface HandheldListingsQueryParams {
  systems?: string[]
  emulators?: string[]
  devices?: string[]
  socs?: string[]
  games?: string[]
  performances?: Array<string | number>
  search?: string
  sortField?: HandheldListingSortField
  sortDirection?: SortDirection
  page?: number
  limit?: number
  all?: boolean
  maxPages?: number
}

export interface QueryMeta {
  surface: ApiSurface
  resolvedFilters?: Record<string, unknown>
  warnings?: string[]
  rateLimit?: RateLimitInfo
}

export interface PcListingsResponse {
  listings: PcListingSummary[]
  pagination: Pagination
  meta: QueryMeta
}

export interface HandheldListingsResponse {
  listings: HandheldListingSummary[]
  pagination: Pagination
  meta: QueryMeta
}

export interface AggregatedSummary {
  uniqueGames: number
  totalListingsProcessed: number
  totalListingsAvailable: number
  partial: boolean
}

export interface AggregatedPcGame {
  game: string
  gameId: string
  system: string | null
  bestPerformance: string
  performanceId: number
  performanceRank: number | null
  reportCount: number
  emulator: string
  os: PcOs | null
  osVersion: string | null
  cpu: string | null
  gpu: string | null
  memorySizeGb: number | null
  successRate: number | null
  upVotes: number
  downVotes: number
  listingId: string
  createdAt: string
  updatedAt: string | null
}

export interface AggregatedPcListingsResponse {
  games: AggregatedPcGame[]
  summary: AggregatedSummary
  pagination: Pagination
  meta: QueryMeta
}

export interface AggregatedHandheldGame {
  game: string
  gameId: string
  system: string | null
  bestPerformance: string
  performanceId: number
  performanceRank: number | null
  reportCount: number
  emulator: string
  device: string | null
  soc: string | null
  successRate: number | null
  upVotes: number
  downVotes: number
  listingId: string
  createdAt: string
  updatedAt: string | null
}

export interface AggregatedHandheldListingsResponse {
  games: AggregatedHandheldGame[]
  summary: AggregatedSummary
  pagination: Pagination
  meta: QueryMeta
}

export type ParsedEmuReadyUrl =
  | {
      kind: 'pc-listings'
      params: PcListingsQueryParams
    }
  | {
      kind: 'listings'
      params: HandheldListingsQueryParams
    }
  | {
      kind: 'pc-listing-detail'
      id: string
    }
  | {
      kind: 'listing-detail'
      id: string
    }
  | {
      kind: 'game-detail'
      id: string
    }
