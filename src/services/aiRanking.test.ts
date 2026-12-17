import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PoiRecommendation } from '../types'
import { rankWithAi } from './aiRanking'

const candidates: PoiRecommendation[] = ['Prague', 'Vienna', 'Poznan'].map((title) => ({
  id: `meeting-${title}`,
  title,
  coordinates: [0, 0],
  preference: 'city',
}))

function mockApi(response: Partial<Response>) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
}

const titles = (items: PoiRecommendation[]) => items.map((item) => item.title)

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('rankWithAi', () => {
  it('drops cities the model invented and keeps unranked candidates at the end', async () => {
    mockApi({
      ok: true,
      json: async () => ({ available: true, ordered: ['poznan', 'Atlantis', 'Prague'] }),
    })

    const result = await rankWithAi('together', [], candidates, [])

    expect(titles(result.ranked)).toEqual(['Poznan', 'Prague', 'Vienna'])
    expect(result.status.available).toBe(true)
  })

  it('keeps the calculated order when the API returns an error', async () => {
    mockApi({ ok: false, status: 503 })

    const result = await rankWithAi('together', [], candidates, [])

    expect(titles(result.ranked)).toEqual(['Prague', 'Vienna', 'Poznan'])
    expect(result.status).toEqual({ available: false, reason: 'HTTP 503' })
  })

  it('keeps the calculated order when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))

    const result = await rankWithAi('together', [], candidates, [])

    expect(titles(result.ranked)).toEqual(['Prague', 'Vienna', 'Poznan'])
    expect(result.status.available).toBe(false)
  })
})
