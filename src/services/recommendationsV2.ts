import citiesData from '../data/cities.json'
import { City, CityTag, Participant, PoiRecommendation, TravelMode } from '../types'

const AVG_SPEEDS_KMH: Record<TravelMode, number> = {
  flight: 750,
  train: 120,
  bus: 80,
  car: 90,
}

const DEFAULT_TAGS: CityTag[] = ['city']

function haversineDistanceKm(a: [number, number], b: [number, number]) {
  const toRad = (value: number) => (value * Math.PI) / 180
  const [lon1, lat1] = a
  const [lon2, lat2] = b
  const earthRadius = 6371

  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)

  const lat1Rad = toRad(lat1)
  const lat2Rad = toRad(lat2)

  const hav =
    Math.sin(dLat / 2) ** 2 +
    Math.sin(dLon / 2) ** 2 * Math.cos(lat1Rad) * Math.cos(lat2Rad)

  return 2 * earthRadius * Math.asin(Math.sqrt(hav))
}

function clamp(value: number, min = 0, max = 1) {
  return Math.max(min, Math.min(max, value))
}

function loadCityProfiles(): City[] {
  const raw = (citiesData as { cities: City[] }).cities || []
  return raw.map((item) => ({
    ...item,
    tags: item.tags || DEFAULT_TAGS,
    hubScore: typeof item.hubScore === 'number' ? item.hubScore : 0.6,
    popularityScore: typeof item.popularityScore === 'number' ? item.popularityScore : 0.6,
    visaRegion: item.visaRegion || 'GLOBAL',
  }))
}

function getBestTravelTimeHours(distanceKm: number) {
  const times = Object.values(AVG_SPEEDS_KMH).map((speed) => distanceKm / speed)
  return Math.min(...times)
}

function isTagMatch(city: City, tags: CityTag[] | undefined) {
  if (!tags || tags.length === 0) return true
  const cityTags = city.tags || DEFAULT_TAGS
  return tags.some((tag) => cityTags.includes(tag))
}

export function getSoloRecommendations(
  origin: City,
  maxTravelHours: number,
  tags?: CityTag[],
): { hero: PoiRecommendation | null; recommendations: PoiRecommendation[] } {
  const profiles = loadCityProfiles()
  const candidates = profiles.filter((city) => city.name !== origin.name && isTagMatch(city, tags))

  const scored = candidates
    .map((city) => {
      const distanceKm = haversineDistanceKm(origin.coordinates, city.coordinates)
      const timeHours = getBestTravelTimeHours(distanceKm)
      if (timeHours > maxTravelHours) return null

      const timeScore = clamp(1 - timeHours / maxTravelHours)
      const popularityScore = city.popularityScore || 0.6
      const hubScore = city.hubScore || 0.6
      const diversityBonus = (city.tags?.length || 1) > 2 ? 0.08 : 0.0

      const score =
        timeScore * 0.45 +
        popularityScore * 0.25 +
        hubScore * 0.2 +
        diversityBonus * 0.1

      return {
        item: {
          id: `solo-${city.name}`,
          title: city.name,
          subtitle: `${city.country || ''}`.trim(),
          coordinates: city.coordinates,
          preference: 'city',
          category: 'City',
          avgTimeHours: Number(timeHours.toFixed(1)),
          score: Number(score.toFixed(3)),
          source: 'mapbox',
        } as PoiRecommendation,
        score,
      }
    })
    .filter(Boolean) as Array<{ item: PoiRecommendation; score: number }>

  const sorted = scored.sort((a, b) => b.score - a.score)
  const topPool = sorted.slice(0, 10).map((entry) => ({
    ...entry,
    score: entry.score + Math.random() * 0.02,
  }))
  const randomized = topPool.sort((a, b) => b.score - a.score)
  const recommendations = randomized.slice(0, 6).map((entry) => entry.item)
  const hero = recommendations[0] || null
  if (hero) {
    hero.badge = 'Top choice'
  }
  return { hero, recommendations }
}

export function getTogetherRecommendations(
  participants: Participant[],
): { recommendations: PoiRecommendation[] } {
  const profiles = loadCityProfiles()
  const activeParticipants = participants.filter((participant) => participant.city)
  const limits = activeParticipants.map((participant) => participant.maxTravelHours || 6)
  const avgLimit = limits.length > 0 ? limits.reduce((a, b) => a + b, 0) / limits.length : 6
  const midpoint: [number, number] | null =
    activeParticipants.length === 0
      ? null
      : (activeParticipants.reduce(
          (acc, participant) => {
            acc[0] += participant.city!.coordinates[0]
            acc[1] += participant.city!.coordinates[1]
            return acc
          },
          [0, 0],
        ).map((value) => value / activeParticipants.length) as [number, number])
  const midpointRangeKm = avgLimit * AVG_SPEEDS_KMH.train
  const maxMidpointDistanceKm =
    midpoint && activeParticipants.length > 0
      ? Math.max(
          ...activeParticipants.map((participant) =>
            haversineDistanceKm(midpoint, participant.city!.coordinates),
          ),
        ) * 1.35
      : null

  const scored = profiles
    .map((city) => {
      const times = activeParticipants.map((participant) => {
        const distanceKm = haversineDistanceKm(participant.city!.coordinates, city.coordinates)
        return getBestTravelTimeHours(distanceKm)
      })
      if (times.length === 0) return null
      const withinLimits = times.every((time, idx) => time <= limits[idx])
      if (!withinLimits) return null

      const avgTime = times.reduce((a, b) => a + b, 0) / times.length
      const variance =
        times.reduce((sum, value) => sum + (value - avgTime) ** 2, 0) / times.length
      const balanceScore = clamp(1 - Math.sqrt(variance) / avgLimit)
      const avgTimeScore = clamp(1 - avgTime / avgLimit)
      const midpointDistanceKm =
        midpoint && midpointRangeKm > 0
          ? haversineDistanceKm(midpoint, city.coordinates)
          : null
      if (
        typeof midpointDistanceKm === 'number' &&
        typeof maxMidpointDistanceKm === 'number' &&
        midpointDistanceKm > maxMidpointDistanceKm
      ) {
        return null
      }
      const midpointScore =
        midpointDistanceKm !== null ? clamp(1 - midpointDistanceKm / midpointRangeKm) : 0.5
      const hubScore = city.hubScore || 0.6
      const popularityScore = city.popularityScore || 0.6

      const score =
        avgTimeScore * 0.4 +
        balanceScore * 0.25 +
        midpointScore * 0.2 +
        hubScore * 0.08 +
        popularityScore * 0.07

      return {
        item: {
          id: `together-${city.name}`,
          title: city.name,
          subtitle: `${city.country || ''}`.trim(),
          coordinates: city.coordinates,
          preference: 'city',
          category: 'City',
          avgTimeHours: Number(avgTime.toFixed(1)),
          imbalanceHours: Number(Math.sqrt(variance).toFixed(1)),
          midpointDistanceKm:
            typeof midpointDistanceKm === 'number'
              ? Number(midpointDistanceKm.toFixed(0))
              : undefined,
          score: Number(score.toFixed(3)),
          source: 'mapbox',
        } as PoiRecommendation,
        avgTime,
        variance,
        popularity: popularityScore,
        score,
      }
    })
    .filter(Boolean) as Array<{
    item: PoiRecommendation
    avgTime: number
    variance: number
    popularity: number
    score: number
  }>

  if (scored.length === 0) {
    return { recommendations: [] }
  }

  const fastest = scored.reduce((best, entry) => (entry.avgTime < best.avgTime ? entry : best))
  const balanced = scored.reduce((best, entry) => (entry.variance < best.variance ? entry : best))
  const popular = scored.reduce((best, entry) =>
    entry.popularity > best.popularity ? entry : best,
  )

  const sorted = scored.sort((a, b) => b.score - a.score)
  const recommendations = sorted.slice(0, 6).map((entry) => entry.item)

  const applyBadge = (target: PoiRecommendation, label: string) => {
    if (target.badge) {
      target.badge = `${target.badge} · ${label}`
    } else {
      target.badge = label
    }
  }

  applyBadge(fastest.item, 'Fastest')
  applyBadge(balanced.item, 'Most balanced')
  applyBadge(popular.item, 'Most popular')

  return { recommendations }
}
