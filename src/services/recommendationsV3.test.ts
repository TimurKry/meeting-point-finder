import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { City, Participant, TransportOverview } from '../types'
import { fetchRome2RioOverview } from './rome2rio'
import {
  buildMeetingRecommendation,
  buildMeetingRecommendationsForCities,
  buildParticipantCandidates,
  getMeetingRecommendations,
  getNearbyCities,
} from './recommendationsV3'

vi.mock('./rome2rio', () => ({ fetchRome2RioOverview: vi.fn() }))

const fetchOverview = vi.mocked(fetchRome2RioOverview)

const berlin: City = { name: 'Berlin', coordinates: [13.405, 52.52], country: 'Germany' }
const warsaw: City = { name: 'Warsaw', coordinates: [21.0122, 52.2297], country: 'Poland' }
const sydney: City = { name: 'Sydney', coordinates: [151.2093, -33.8688], country: 'Australia' }

function participant(id: string, city: City | null): Participant {
  return { id, city, maxTravelHours: 6, transportMode: 'train' }
}

function overview(routes: TransportOverview['routes']): TransportOverview {
  return { source: 'api', url: 'https://example.test', routes }
}

beforeEach(() => {
  // Default: no live travel data, so the distance-based estimate is used.
  fetchOverview.mockReset()
  fetchOverview.mockRejectedValue(new Error('offline'))
})

describe('getNearbyCities', () => {
  it('never suggests the origin itself and returns at most 25 cities', () => {
    const names = getNearbyCities(berlin).map((city) => city.name)

    expect(names.length).toBeGreaterThan(0)
    expect(names.length).toBeLessThanOrEqual(25)
    expect(names).not.toContain('Berlin')
  })

  it('returns nothing when no travel time is allowed', () => {
    expect(getNearbyCities(berlin, 0)).toEqual([])
  })
})

describe('buildParticipantCandidates', () => {
  it('weights travel time, popularity and hub score 50/30/20', () => {
    const sameSpot: City = { ...berlin, name: 'Same spot', popularityScore: 1, hubScore: 0.5 }
    const [candidate] = buildParticipantCandidates(berlin, [sameSpot])

    expect(candidate.avgTimeHours).toBe(0)
    expect(candidate.score).toBe(0.9)
  })

  it('falls back to 0.6 for missing popularity and hub scores', () => {
    const [candidate] = buildParticipantCandidates(berlin, [{ ...berlin, name: 'Same spot' }])

    expect(candidate.score).toBe(0.8)
  })
})

describe('buildMeetingRecommendation', () => {
  it('reports the average travel time and the gap between participants', async () => {
    fetchOverview.mockImplementation(async (from: string) =>
      overview([{ label: 'Train', mode: 'train', durationHours: from === 'Berlin' ? 2 : 5 }]),
    )

    const result = await buildMeetingRecommendation({ ...warsaw, name: 'Poznan' }, [
      participant('a', berlin),
      participant('b', warsaw),
    ])

    expect(result.avgTimeHours).toBe(3.5)
    expect(result.imbalanceHours).toBe(3)
  })

  it('uses the fastest live route and ignores routes without a duration', async () => {
    fetchOverview.mockResolvedValue(
      overview([
        { label: 'Bus', mode: 'bus', durationHours: 8 },
        { label: 'Unknown', mode: 'car' },
        { label: 'Train', mode: 'train', durationHours: 5.5 },
      ]),
    )

    const result = await buildMeetingRecommendation(warsaw, [participant('a', berlin)])

    expect(result.travelByParticipant?.[0]).toMatchObject({
      timeHours: 5.5,
      mode: 'train',
      source: 'rome2rio',
    })
  })

  it('falls back to the estimate when live travel data is unavailable', async () => {
    const result = await buildMeetingRecommendation(warsaw, [participant('a', berlin)])
    const trip = result.travelByParticipant?.[0]

    expect(trip?.source).toBe('estimate')
    expect(trip?.distanceKm).toBeGreaterThan(500)
    expect(trip?.distanceKm).toBeLessThan(530)
  })
})

describe('buildMeetingRecommendationsForCities', () => {
  it('sorts by average time first and by the smaller gap on a tie', async () => {
    const hours: Record<string, Record<string, number>> = {
      Slow: { Berlin: 5, Warsaw: 5 },
      Uneven: { Berlin: 1, Warsaw: 5 },
      Fair: { Berlin: 3, Warsaw: 3 },
    }
    fetchOverview.mockImplementation(async (from: string, to: string) =>
      overview([{ label: 'Train', mode: 'train', durationHours: hours[to][from] }]),
    )
    const cities = Object.keys(hours).map((name) => ({ ...warsaw, name }))

    const result = await buildMeetingRecommendationsForCities(cities, [
      participant('a', berlin),
      participant('b', warsaw),
    ])

    expect(result.map((item) => item.title)).toEqual(['Fair', 'Uneven', 'Slow'])
  })
})

describe('getMeetingRecommendations', () => {
  it('needs at least two participants with a city', async () => {
    const result = await getMeetingRecommendations([
      participant('a', berlin),
      participant('b', null),
    ])

    expect(result.recommendations).toEqual([])
    expect(result.perParticipantCities).toEqual([])
  })

  it('only recommends cities that every participant can reach', async () => {
    const result = await getMeetingRecommendations([
      participant('a', berlin),
      participant('b', warsaw),
    ])

    expect(result.recommendations.length).toBeGreaterThan(0)
    expect(result.recommendations.length).toBeLessThanOrEqual(8)
    for (const { title } of result.recommendations) {
      for (const { cities } of result.perParticipantCities) {
        expect(cities.map((city) => city.name)).toContain(title)
      }
    }
  })

  it('returns no meeting point when the participants are too far apart', async () => {
    const result = await getMeetingRecommendations([
      participant('a', berlin),
      participant('b', sydney),
    ])

    expect(result.recommendations).toEqual([])
    expect(result.commonCities).toEqual([])
  })
})
