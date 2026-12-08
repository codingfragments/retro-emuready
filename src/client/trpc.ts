import type { ApiSurface, RateLimitInfo } from '../types.js'

export interface TrpcClientOptions {
  baseUrl?: string
  apiKey?: string
  userAgent?: string
  timeoutMs?: number
  maxRetries?: number
  fetchImpl?: typeof fetch
}

export class EmuReadyApiError extends Error {
  readonly status: number
  readonly code: string
  readonly surface: ApiSurface
  readonly procedure: string
  readonly details?: unknown

  constructor(opts: {
    message: string
    status: number
    code?: string
    surface: ApiSurface
    procedure: string
    details?: unknown
  }) {
    super(opts.message)
    this.name = 'EmuReadyApiError'
    this.status = opts.status
    this.code = opts.code ?? `HTTP_${opts.status}`
    this.surface = opts.surface
    this.procedure = opts.procedure
    this.details = opts.details
  }
}

interface TrpcSinglePayload {
  result?: {
    data?: {
      json?: unknown
      meta?: unknown
    } | unknown
  }
  error?: {
    json?: {
      message?: string
      code?: number
      data?: {
        code?: string
        httpStatus?: number
        path?: string
        zodError?: unknown
      }
    }
    message?: string
  }
}

export interface BatchCall {
  procedure: string
  input?: unknown
}

function unwrapTrpcResult<T>(
  payload: TrpcSinglePayload,
  surface: ApiSurface,
  procedure: string,
  status: number,
): T {
  if (payload.error) {
    const errJson = payload.error.json
    const message = errJson?.message ?? payload.error.message ?? `tRPC error on ${procedure}`
    const code = errJson?.data?.code ?? `TRPC_${errJson?.code ?? status}`
    throw new EmuReadyApiError({
      message,
      status: errJson?.data?.httpStatus ?? status,
      code,
      surface,
      procedure,
      details: errJson?.data?.zodError ?? errJson?.data,
    })
  }

  const data = payload.result?.data
  if (data && typeof data === 'object' && 'json' in data) {
    return (data as { json: T }).json
  }
  return data as T
}

function parseRateLimit(headers: Headers): RateLimitInfo | undefined {
  const limitRaw = headers.get('x-ratelimit-limit')
  const windowRaw = headers.get('x-ratelimit-window')
  const retryRaw = headers.get('retry-after')
  if (!limitRaw && !windowRaw && !retryRaw) return undefined
  return {
    limit: limitRaw ? Number(limitRaw) : undefined,
    windowMs: windowRaw ? Number(windowRaw) : undefined,
    retryAfterSec: retryRaw ? Number(retryRaw) : undefined,
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export class TrpcClient {
  readonly baseUrl: string
  private readonly apiKey?: string
  private readonly userAgent: string
  private readonly timeoutMs: number
  private readonly maxRetries: number
  private readonly fetchImpl: typeof fetch
  private lastRateLimit?: RateLimitInfo

  constructor(options: TrpcClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? 'https://www.emuready.com').replace(/\/+$/, '')
    this.apiKey = options.apiKey
    this.userAgent = options.userAgent ?? 'emuready-mcp/0.1.0'
    this.timeoutMs = options.timeoutMs ?? 20_000
    this.maxRetries = options.maxRetries ?? 1
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch
  }

  getRateLimitInfo(): RateLimitInfo | undefined {
    return this.lastRateLimit
  }

  private endpointPrefix(surface: ApiSurface): string {
    return surface === 'mobile' ? '/api/mobile/trpc' : '/api/trpc'
  }

  private buildHeaders(surface: ApiSurface): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': this.userAgent,
    }
    if (this.apiKey) {
      headers['x-api-key'] = this.apiKey
    }
    if (surface === 'web') {
      headers['Origin'] = this.baseUrl
      headers['Referer'] = `${this.baseUrl}/`
    }
    return headers
  }

  private async fetchWithRetry(
    url: string,
    surface: ApiSurface,
    procedure: string,
  ): Promise<{ status: number; bodyText: string; headers: Headers }> {
    let attempt = 0

    while (true) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), this.timeoutMs)

      try {
        const res = await this.fetchImpl(url, {
          method: 'GET',
          headers: this.buildHeaders(surface),
          signal: controller.signal,
        })

        const rl = parseRateLimit(res.headers)
        if (rl) this.lastRateLimit = rl

        const bodyText = await res.text()

        const shouldRetry =
          attempt < this.maxRetries &&
          (res.status === 429 || (res.status >= 500 && res.status <= 504))

        if (shouldRetry) {
          attempt++
          const retryAfter = rl?.retryAfterSec
          // Cap automatic retry sleep at 5s so CLI/MCP stays responsive
          const delayMs = retryAfter ? Math.min(retryAfter * 1000, 5000) : 750 * attempt
          await sleep(delayMs)
          continue
        }

        return { status: res.status, bodyText, headers: res.headers }
      } catch (err) {
        if (attempt < this.maxRetries && !(err instanceof EmuReadyApiError)) {
          attempt++
          await sleep(500 * attempt)
          continue
        }
        const msg =
          err instanceof Error
            ? err.name === 'AbortError'
              ? `Request timed out after ${this.timeoutMs}ms (${surface}:${procedure})`
              : err.message
            : String(err)
        throw new EmuReadyApiError({
          message: msg,
          status: 0,
          code: 'NETWORK_ERROR',
          surface,
          procedure,
        })
      } finally {
        clearTimeout(timer)
      }
    }
  }

  async query<T>(surface: ApiSurface, procedure: string, input?: unknown): Promise<T> {
    const prefix = this.endpointPrefix(surface)
    let url = `${this.baseUrl}${prefix}/${procedure}`
    if (input !== undefined) {
      const encoded = encodeURIComponent(JSON.stringify({ json: input }))
      url += `?input=${encoded}`
    }

    const { status, bodyText } = await this.fetchWithRetry(url, surface, procedure)

    let parsed: TrpcSinglePayload | { error?: string }
    try {
      parsed = JSON.parse(bodyText) as TrpcSinglePayload
    } catch {
      throw new EmuReadyApiError({
        message: `Non-JSON response (HTTP ${status}) from ${surface}:${procedure}: ${bodyText.slice(0, 200)}`,
        status,
        surface,
        procedure,
      })
    }

    // Middleware errors (e.g. 403 Invalid origin, 429 Rate limit) return { error: "string" }
    if (typeof (parsed as { error?: unknown }).error === 'string') {
      throw new EmuReadyApiError({
        message: (parsed as { error: string }).error,
        status,
        code: status === 403 ? 'FORBIDDEN_ORIGIN' : status === 429 ? 'RATE_LIMITED' : `HTTP_${status}`,
        surface,
        procedure,
      })
    }

    const result = unwrapTrpcResult<T>(parsed as TrpcSinglePayload, surface, procedure, status)
    if (status >= 400) {
      throw new EmuReadyApiError({
        message: `HTTP ${status} from ${surface}:${procedure}`,
        status,
        surface,
        procedure,
        details: parsed,
      })
    }
    return result
  }

  async batchQuery(surface: ApiSurface, calls: BatchCall[]): Promise<unknown[]> {
    if (calls.length === 0) return []
    if (calls.length === 1) {
      const single = await this.query(surface, calls[0].procedure, calls[0].input)
      return [single]
    }

    const prefix = this.endpointPrefix(surface)
    const procPath = calls.map((c) => c.procedure).join(',')
    const inputMap: Record<string, { json: unknown } | Record<string, never>> = {}
    calls.forEach((c, idx) => {
      inputMap[String(idx)] = c.input !== undefined ? { json: c.input } : {}
    })

    const url = `${this.baseUrl}${prefix}/${procPath}?batch=1&input=${encodeURIComponent(JSON.stringify(inputMap))}`
    const { status, bodyText } = await this.fetchWithRetry(url, surface, procPath)

    let parsed: unknown
    try {
      parsed = JSON.parse(bodyText)
    } catch {
      throw new EmuReadyApiError({
        message: `Non-JSON batch response (HTTP ${status}) from ${surface}:${procPath}`,
        status,
        surface,
        procedure: procPath,
      })
    }

    if (!Array.isArray(parsed)) {
      const msg =
        parsed && typeof parsed === 'object' && typeof (parsed as { error?: unknown }).error === 'string'
          ? (parsed as { error: string }).error
          : `Unexpected batch response (HTTP ${status})`
      throw new EmuReadyApiError({
        message: msg,
        status,
        code: status === 403 ? 'FORBIDDEN_ORIGIN' : status === 429 ? 'RATE_LIMITED' : `HTTP_${status}`,
        surface,
        procedure: procPath,
      })
    }

    return parsed.map((entry, idx) =>
      unwrapTrpcResult(entry as TrpcSinglePayload, surface, calls[idx]?.procedure ?? procPath, status),
    )
  }
}
