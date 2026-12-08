import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

interface CacheEnvelope<T> {
  expiresAt: number
  value: T
}

export interface CacheOptions {
  enabled?: boolean
  ttlMs?: number
  dir?: string
}

export function getDefaultCacheDir(): string {
  if (process.env.EMUREADY_CACHE_DIR) {
    return process.env.EMUREADY_CACHE_DIR
  }
  const xdg = process.env.XDG_CACHE_HOME
  if (xdg) {
    return join(xdg, 'emuready')
  }
  return join(homedir(), '.cache', 'emuready')
}

export class LookupCache {
  private readonly memory = new Map<string, CacheEnvelope<unknown>>()
  private readonly enabled: boolean
  private readonly ttlMs: number
  private readonly dir: string

  constructor(options: CacheOptions = {}) {
    this.enabled = options.enabled ?? true
    this.ttlMs = options.ttlMs ?? 60 * 60 * 1000 // 1 hour default
    this.dir = options.dir ?? getDefaultCacheDir()
  }

  private filePath(key: string): string {
    const safeKey = key.replace(/[^a-zA-Z0-9._-]/g, '_')
    return join(this.dir, `${safeKey}.json`)
  }

  async get<T>(key: string): Promise<T | undefined> {
    if (!this.enabled) return undefined

    const now = Date.now()
    const memHit = this.memory.get(key)
    if (memHit) {
      if (memHit.expiresAt > now) {
        return memHit.value as T
      }
      this.memory.delete(key)
    }

    try {
      const raw = await readFile(this.filePath(key), 'utf8')
      const parsed = JSON.parse(raw) as CacheEnvelope<T>
      if (parsed && typeof parsed.expiresAt === 'number' && parsed.expiresAt > now) {
        this.memory.set(key, parsed)
        return parsed.value
      }
    } catch {
      // Cache miss or unreadable disk cache: fail open
    }

    return undefined
  }

  async set<T>(key: string, value: T, ttlMs = this.ttlMs): Promise<void> {
    if (!this.enabled) return

    const envelope: CacheEnvelope<T> = {
      expiresAt: Date.now() + ttlMs,
      value,
    }
    this.memory.set(key, envelope)

    try {
      await mkdir(this.dir, { recursive: true })
      await writeFile(this.filePath(key), JSON.stringify(envelope), 'utf8')
    } catch {
      // Ignore disk write errors (e.g., read-only FS)
    }
  }

  async getOrLoad<T>(key: string, loader: () => Promise<T>, ttlMs = this.ttlMs): Promise<T> {
    const cached = await this.get<T>(key)
    if (cached !== undefined) return cached
    const fresh = await loader()
    await this.set(key, fresh, ttlMs)
    return fresh
  }

  async clear(): Promise<void> {
    this.memory.clear()
    try {
      await rm(this.dir, { recursive: true, force: true })
    } catch {
      // Ignore
    }
  }
}
