import { describe, expect, it } from 'vitest'
import {
  resolveEmulatorId,
  resolvePcOsList,
  resolvePerformanceIds,
  resolveSystemId,
} from '../src/client/resolver.js'
import type { EmulatorInfo, PerformanceScale, SystemInfo } from '../src/types.js'

const SYSTEMS: SystemInfo[] = [
  { id: '90d549f4-dcd8-493d-9ea2-5e0ddf6364bf', name: 'Nintendo Switch', key: 'nintendo_switch' },
  { id: '11111111-1111-1111-1111-111111111111', name: 'Nintendo 3DS', key: 'nintendo_3ds' },
  { id: '22222222-2222-2222-2222-222222222222', name: 'Sony PlayStation 2', key: 'sony_playstation_2' },
]

const EMULATORS: EmulatorInfo[] = [
  { id: '43bfc023-ec22-422d-8324-048a8ec9f28f', name: 'Eden' },
  { id: '33333333-3333-3333-3333-333333333333', name: 'Ryujinx' },
  { id: '44444444-4444-4444-4444-444444444444', name: 'PCSX2' },
]

const SCALES: PerformanceScale[] = [
  { id: 49, label: 'Perfect', rank: 1 },
  { id: 50, label: 'Great', rank: 2 },
  { id: 51, label: 'Playable', rank: 3 },
  { id: 52, label: 'Poor', rank: 4 },
  { id: 56, label: 'Nothing', rank: 8 },
]

describe('resolver', () => {
  it('resolves systems by UUID, key, exact name, or unique substring', () => {
    expect(resolveSystemId('90d549f4-dcd8-493d-9ea2-5e0ddf6364bf', SYSTEMS)).toBe(
      '90d549f4-dcd8-493d-9ea2-5e0ddf6364bf',
    )
    expect(resolveSystemId('nintendo_switch', SYSTEMS)).toBe('90d549f4-dcd8-493d-9ea2-5e0ddf6364bf')
    expect(resolveSystemId('switch', SYSTEMS)).toBe('90d549f4-dcd8-493d-9ea2-5e0ddf6364bf')
    expect(resolveSystemId('PlayStation 2', SYSTEMS)).toBe('22222222-2222-2222-2222-222222222222')
  })

  it('reports ambiguous system names clearly', () => {
    expect(() => resolveSystemId('nintendo', SYSTEMS)).toThrow(/Ambiguous system/)
  })

  it('resolves emulators case-insensitively', () => {
    expect(resolveEmulatorId('eden', EMULATORS)).toBe('43bfc023-ec22-422d-8324-048a8ec9f28f')
    expect(resolveEmulatorId('pcsx2', EMULATORS)).toBe('44444444-4444-4444-4444-444444444444')
  })

  it('resolves performance IDs, labels, and minimum-tier ranges', () => {
    expect(resolvePerformanceIds([49, 50], SCALES)).toEqual([49, 50])
    expect(resolvePerformanceIds(['Perfect', 'great'], SCALES)).toEqual([49, 50])
    expect(resolvePerformanceIds(['>=great'], SCALES)).toEqual([49, 50])
    expect(resolvePerformanceIds(['playable+'], SCALES)).toEqual([49, 50, 51])
  })

  it('resolves PC OS aliases', () => {
    expect(resolvePcOsList(['win', 'linux', 'macOS'])).toEqual(['WINDOWS', 'LINUX', 'MACOS'])
    expect(() => resolvePcOsList(['amiga'])).toThrow(/Unknown OS/)
  })
})
