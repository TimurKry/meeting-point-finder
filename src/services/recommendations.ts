import { City, Participant, PoiRecommendation, TravelPreference, TravelSummary, TravelMode } from '../types'
import { geocodeCity, searchPoiRecommendations, searchNearbyCities } from './geocoding'
import { fetchMatrix, MatrixResult } from './routing'

const OTM_KEY =
  ((import.meta as any).env?.VITE_OPENTRIPMAP_KEY as string | undefined) || ''

const OTM_BASE_URL = 'https://api.opentripmap.com/0.1/en/places'
const REACHABILITY_SPEED_KMH = 250
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.openstreetmap.ru/api/interpreter',
]

const PREFERENCE_KINDS: Record<TravelPreference, string> = {
  beach: 'beaches',
  mountains: 'mountains,view_points',
  city: 'architecture,interesting_places',
  nature: 'natural',
  culture: 'museums,theatres,cultural',
  nightlife: 'nightclubs,bars',
  food: 'foods,restaurants,cafes',
  shopping: 'shops,markets',
}

const PREFERENCE_LABELS: Record<TravelPreference, string> = {
  beach: 'Beaches',
  mountains: 'Mountains',
  city: 'City',
  nature: 'Nature',
  culture: 'Culture',
  nightlife: 'Nightlife',
  food: 'Food',
  shopping: 'Shopping',
}

interface OtmPoi {
  xid: string
  name: string
  coordinates: [number, number]
  preference: TravelPreference
  category?: string
}

interface OtmPlaceDetails {
  address?: {
    city?: string
    town?: string
    village?: string
    state?: string
    country?: string
  }
}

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

function estimateTravel(distanceKm: number, modeHint?: TravelMode) {
  let mode: TravelMode = 'car'
  let speed = 80
  let pricePerKm = 0.12
  let overheadHours = 0.1

  const applyMode = (selected: TravelMode) => {
    mode = selected
    if (selected === 'flight') {
      speed = 720
      pricePerKm = 0.18
      overheadHours = 2.0
    } else if (selected === 'train') {
      speed = 140
      pricePerKm = 0.1
      overheadHours = 0.4
    } else if (selected === 'bus') {
      speed = 80
      pricePerKm = 0.07
      overheadHours = 0.3
    } else {
      speed = 90
      pricePerKm = 0.12
      overheadHours = 0.1
    }
  }

  if (modeHint) {
    applyMode(modeHint)
  } else if (distanceKm > 1300) {
    applyMode('flight')
  } else if (distanceKm > 450) {
    applyMode('train')
  } else if (distanceKm > 250) {
    applyMode('bus')
  } else {
    applyMode('car')
  }

  const hours = distanceKm / speed + overheadHours
  const cost = distanceKm * pricePerKm

  return {
    mode,
    hours,
    cost,
  }
}

function buildMidpoint(cities: City[]): [number, number] {
  const total = cities.reduce(
    (acc, city) => {
      acc[0] += city.coordinates[0]
      acc[1] += city.coordinates[1]
      return acc
    },
    [0, 0],
  )

  return [total[0] / cities.length, total[1] / cities.length]
}

function scoreRecommendation(avgDistanceKm: number, preference: TravelPreference) {
  const distanceScore = Math.max(0, 1 - avgDistanceKm / 1600)
  const preferenceScore = 0.8
  const balance = 0.2
  const bonus = preference === 'nightlife' ? 0.08 : 0
  return preferenceScore + distanceScore * balance + bonus
}

function scoreCityRecommendation(avgDistanceKm: number, poiCount: number, maxPoiCount: number) {
  const distanceScore = Math.max(0, 1 - avgDistanceKm / 1600)
  const popularityScore = maxPoiCount > 0 ? poiCount / maxPoiCount : 0
  return Number((popularityScore * 0.7 + distanceScore * 0.3).toFixed(2))
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

async function fetchOverpass(query: string) {
  let lastError: Error | null = null

  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: query,
      })

      if (!response.ok) {
        throw new Error(`Overpass error: ${response.status}`)
      }

      return response.json()
    } catch (error) {
      lastError = error instanceof Error ? error : new Error('Overpass error')
    }
  }

  throw lastError || new Error('Overpass error')
}

async function fetchOverpassCities(center: [number, number], radiusKm: number, limit: number) {
  const [lon, lat] = center
  const radiusMeters = Math.round(radiusKm * 1000)
  const query = `
    [out:json][timeout:25];
    (
      node["place"="city"](around:${radiusMeters},${lat},${lon});
      node["place"="town"](around:${radiusMeters},${lat},${lon});
    );
    out body;
  `

  const data = await fetchOverpass(query)
  const elements = Array.isArray(data?.elements) ? data.elements : []
  const cities = elements
    .map((item: any) => ({
      name: item.tags?.name as string,
      coordinates: [item.lon, item.lat] as [number, number],
      population: Number(item.tags?.population || 0),
    }))
    .filter((item) => item.name)
    .sort((a, b) => {
      if (b.population !== a.population) return b.population - a.population
      return 0
    })
    .slice(0, limit)

  return cities
}

function getOverpassFilter(preference: TravelPreference) {
  switch (preference) {
    case 'beach':
      return '["natural"="beach"]'
    case 'mountains':
      return '["natural"~"peak|mountain_range"]'
    case 'city':
      return '["tourism"~"attraction|viewpoint|artwork"]'
    case 'nature':
      return '["leisure"="park"]'
    case 'culture':
      return '["tourism"~"museum|gallery"]'
    case 'nightlife':
      return '["amenity"~"nightclub|bar"]'
    case 'food':
      return '["amenity"~"restaurant|cafe"]'
    case 'shopping':
      return '["shop"~"mall|department_store|supermarket"]'
    default:
      return ''
  }
}

async function fetchOverpassPreferenceCount(
  center: [number, number],
  radiusKm: number,
  preference: TravelPreference,
) {
  const [lon, lat] = center
  const radiusMeters = Math.round(radiusKm * 1000)
  const filter = getOverpassFilter(preference)
  if (!filter) return 0

  const query = `
    [out:json][timeout:25];
    (
      node${filter}(around:${radiusMeters},${lat},${lon});
      way${filter}(around:${radiusMeters},${lat},${lon});
      relation${filter}(around:${radiusMeters},${lat},${lon});
    );
    out count;
  `

  const data = await fetchOverpass(query)
  const countElement = Array.isArray(data?.elements) ? data.elements[0] : null
  const total = Number(countElement?.tags?.total || 0)
  return total
}

function buildTravelSummary(
  participants: Participant[],
  coordinates: [number, number],
): { summaries: TravelSummary[]; avgDistance: number } {
  const summaries: TravelSummary[] = []
  const distances: number[] = []

  participants.forEach((participant) => {
    if (!participant.city) return
    const distance = haversineDistanceKm(participant.city.coordinates, coordinates)
    distances.push(distance)
    const estimate = estimateTravel(distance, participant.transportMode)

    summaries.push({
      participantId: participant.id,
      cityName: participant.city.name,
      distanceKm: Math.round(distance),
      timeHours: Number(estimate.hours.toFixed(1)),
      cost: Math.round(estimate.cost),
      mode: estimate.mode,
    })
  })

  const avgDistance = distances.length > 0 ? distances.reduce((a, b) => a + b, 0) / distances.length : 0
  return { summaries, avgDistance }
}

function getMaxPairDistance(cities: City[]) {
  let max = 0
  let pair: [City, City] | null = null
  for (let i = 0; i < cities.length; i += 1) {
    for (let j = i + 1; j < cities.length; j += 1) {
      const distance = haversineDistanceKm(cities[i].coordinates, cities[j].coordinates)
      if (distance > max) {
        max = distance
        pair = [cities[i], cities[j]]
      }
    }
  }
  return { max, pair }
}

function getTimeExcessHours(summaries: TravelSummary[], participants: Participant[]) {
  let total = 0
  summaries.forEach((summary) => {
    const participant = participants.find((item) => item.id === summary.participantId)
    if (!participant) return
    const excess = summary.timeHours - participant.maxTravelHours
    if (excess > 0) {
      total += excess
    }
  })
  return Number(total.toFixed(1))
}

function isWithinSearchRadius(
  coordinates: [number, number],
  midpoint: [number, number],
  searchRadiusKm: number,
) {
  const midpointDistance = haversineDistanceKm(midpoint, coordinates)
  return midpointDistance <= searchRadiusKm
}

function getSeedPoints(cities: City[], midpoint: [number, number]) {
  const { pair } = getMaxPairDistance(cities)
  if (!pair) return [midpoint]

  const [a, b] = pair
  const points: [number, number][] = []
  const steps = [0.25, 0.5, 0.75]
  steps.forEach((t) => {
    points.push([
      a.coordinates[0] + (b.coordinates[0] - a.coordinates[0]) * t,
      a.coordinates[1] + (b.coordinates[1] - a.coordinates[1]) * t,
    ])
  })
  points.push(midpoint)
  return points
}

function buildTravelSummaryFromMatrix(
  participants: Participant[],
  matrix: MatrixResult | null,
  candidateIndex: number,
): { summaries: TravelSummary[]; avgDistance: number; unreachable: boolean } {
  const summaries: TravelSummary[] = []
  const distances: number[] = []
  let unreachable = false

  participants.forEach((participant, idx) => {
    if (!participant.city) return
    const duration = matrix?.durations?.[idx]?.[candidateIndex]
    const distance = matrix?.distances?.[idx]?.[candidateIndex]

    if (duration === null || duration === undefined || distance === null || distance === undefined) {
      unreachable = true
      return
    }

    const distanceKm = distance / 1000
    const timeHours = duration / 3600 + 0.1
    const cost = distanceKm * 0.12

    distances.push(distanceKm)
    summaries.push({
      participantId: participant.id,
      cityName: participant.city.name,
      distanceKm: Math.round(distanceKm),
      timeHours: Number(timeHours.toFixed(1)),
      cost: Math.round(cost),
      mode: 'car',
    })
  })

  const avgDistance = distances.length > 0 ? distances.reduce((a, b) => a + b, 0) / distances.length : 0
  return { summaries, avgDistance, unreachable }
}

async function maybeFetchMatrix(
  participants: Participant[],
  candidates: [number, number][],
  debug: RecommendationsDebug,
): Promise<MatrixResult | null> {
  if (participants.length === 0 || candidates.length === 0) {
    return null
  }

  try {
    const matrix = await fetchMatrix(
      participants.map((participant) => participant.city!.coordinates),
      candidates,
    )
    if (matrix) {
      debug.matrixUsed = true
      debug.matrixCandidates = candidates.length
    }
    return matrix
  } catch (error) {
    debug.error = error instanceof Error ? error.message : 'Matrix error'
    return null
  }
}

function getImbalanceHours(summaries: TravelSummary[]) {
  if (summaries.length === 0) return 0
  const times = summaries.map((item) => item.timeHours)
  const max = Math.max(...times)
  const min = Math.min(...times)
  return Number((max - min).toFixed(1))
}

function getAverageTimeHours(summaries: TravelSummary[]) {
  if (summaries.length === 0) return 0
  const total = summaries.reduce((sum, item) => sum + item.timeHours, 0)
  return Number((total / summaries.length).toFixed(1))
}

function scoreCityRecommendationV2(
  avgDistanceKm: number,
  poiCount: number,
  maxPoiCount: number,
  imbalanceHours: number,
  timeExcessHours: number,
  midpointDistanceKm: number,
) {
  const distanceScore = Math.max(0, 1 - avgDistanceKm / 1600)
  const popularityScore = maxPoiCount > 0 ? poiCount / maxPoiCount : 0
  const balanceScore = Math.max(0, 1 - imbalanceHours / 8)
  const timePenalty = Math.max(0, 1 - timeExcessHours / 6)
  const midpointScore = Math.max(0, 1 - midpointDistanceKm / 250)
  return Number(
    (
      popularityScore * 0.4 +
      distanceScore * 0.3 +
      midpointScore * 0.15 +
      balanceScore * 0.1 +
      timePenalty * 0.05
    ).toFixed(2),
  )
}

function getCityLabel(details: OtmPlaceDetails | null) {
  if (!details?.address) return null
  const { city, town, village } = details.address
  if (city) return city
  if (town) return town
  if (village) return null
  return null
}

function mapPoiRecommendation(
  item: {
    id: string
    name: string
    coordinates: [number, number]
    preference: TravelPreference
    category?: string
  },
  participants: Participant[],
  source: 'opentripmap' | 'mapbox',
): PoiRecommendation {
  const { summaries, avgDistance } = buildTravelSummary(participants, item.coordinates)
  const imbalanceHours = getImbalanceHours(summaries)
  const avgTimeHours = getAverageTimeHours(summaries)

  return {
    id: item.id,
    title: item.name,
    subtitle: PREFERENCE_LABELS[item.preference],
    coordinates: item.coordinates,
    preference: item.preference,
    category: item.category,
    poiCount: 1,
    travelByParticipant: summaries,
    imbalanceHours,
    avgTimeHours,
    score: Number(scoreRecommendation(avgDistance, item.preference).toFixed(2)),
    source,
  }
}

function normalizeOtmItems(data: any) {
  if (data?.error) {
    throw new Error(`OpenTripMap error: ${data.error}`)
  }

  if (Array.isArray(data)) {
    return data
  }

  if (Array.isArray(data?.features)) {
    return data.features
  }

  return []
}

async function fetchOpenTripMap(
  preference: TravelPreference,
  center: [number, number],
  radiusMeters = 220000,
  limit = 6,
  kindsOverride?: string | null,
  rateOverride?: number,
): Promise<OtmPoi[]> {
  if (!OTM_KEY) return []

  const [lon, lat] = center
  const kinds = kindsOverride === undefined ? PREFERENCE_KINDS[preference] : kindsOverride
  const rate = rateOverride ?? 1
  const kindsParam = kinds ? `&kinds=${kinds}` : ''
  const url = `${OTM_BASE_URL}/radius?radius=${radiusMeters}&lon=${lon}&lat=${lat}${kindsParam}&rate=${rate}&limit=${limit}&format=json&apikey=${OTM_KEY}`

  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`OpenTripMap error: ${response.status}`)
  }

  const data = await response.json()
  const items = normalizeOtmItems(data)
  return items
    .filter((item: any) => item?.name)
    .map((item: any) => ({
      xid: item.xid,
      name: item.name,
      coordinates: [item.point.lon, item.point.lat] as [number, number],
      preference,
      category: item.kinds,
    }))
}

async function fetchOpenTripMapDetails(xid: string): Promise<OtmPlaceDetails | null> {
  if (!OTM_KEY) return null
  const url = `${OTM_BASE_URL}/xid/${xid}?apikey=${OTM_KEY}`
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`OpenTripMap details error: ${response.status}`)
  }
  return response.json()
}

export interface RecommendationsDebug {
  participantsWithCity: number
  preferencesCount: number
  midpoint: [number, number] | null
  searchRadiusKm: number
  overpassRadiusKm: number
  maxPairDistanceKm: number
  withinSearchCount: number
  matrixUsed: boolean
  matrixCandidates: number
  matrixUnreachable: number
  mapboxCityCandidates: number
  mapboxCityUsed: number
  otmEnabled: boolean
  otmPoiCount: number
  otmRetryPoiCount: number
  otmCityCandidates: number
  otmCityGeocoded: number
  withinSearchCount: number
  fallbackPoiCount: number
  fallbackMappedCount: number
  overpassCityCandidates: number
  overpassCityUsed: number
  overpassPoiTotal: number
  error?: string
}

export async function getRecommendations(
  participants: Participant[],
  preferences: TravelPreference[],
): Promise<{ recommendations: PoiRecommendation[]; debug: RecommendationsDebug }> {
  const cities = participants.map((participant) => participant.city).filter(Boolean) as City[]
  const participantsWithCity = participants.filter((participant) => participant.city) as Participant[]
  const debug: RecommendationsDebug = {
    participantsWithCity: cities.length,
    preferencesCount: preferences.length,
    midpoint: cities.length >= 2 ? buildMidpoint(cities) : null,
    searchRadiusKm: 0,
    overpassRadiusKm: 0,
    maxPairDistanceKm: 0,
    withinSearchCount: 0,
    matrixUsed: false,
    matrixCandidates: 0,
    matrixUnreachable: 0,
    mapboxCityCandidates: 0,
    mapboxCityUsed: 0,
    otmEnabled: Boolean(OTM_KEY),
    otmPoiCount: 0,
    otmRetryPoiCount: 0,
    otmCityCandidates: 0,
    otmCityGeocoded: 0,
    fallbackPoiCount: 0,
    fallbackMappedCount: 0,
    overpassCityCandidates: 0,
    overpassCityUsed: 0,
    overpassPoiTotal: 0,
  }

  if (cities.length < 2 || preferences.length === 0) {
    return { recommendations: [], debug }
  }

  const midpoint = debug.midpoint as [number, number]
  const { max: maxPairDistanceKm } = getMaxPairDistance(cities)
  debug.maxPairDistanceKm = Number(maxPairDistanceKm.toFixed(0))

  const searchRadiusKm = clamp(maxPairDistanceKm * 0.6, 250, 1800)
  debug.searchRadiusKm = Number(searchRadiusKm.toFixed(0))
  const searchRadiusMeters = Math.round(searchRadiusKm * 1000)

  try {
    if (OTM_KEY) {
      const tasks = preferences.map((pref) => fetchOpenTripMap(pref, midpoint, searchRadiusMeters, 12))
      const results = await Promise.all(tasks)
      const flattened = results.flat()
      debug.otmPoiCount = flattened.length

      let pois = flattened
      if (pois.length === 0) {
        const retryTasks = preferences.map((pref) =>
          fetchOpenTripMap(pref, midpoint, searchRadiusMeters, 12, null, 0),
        )
        const retryResults = await Promise.all(retryTasks)
        pois = retryResults.flat()
        debug.otmRetryPoiCount = pois.length
      }

      const cityBuckets = new Map<
        string,
        {
          name: string
          preferenceCounts: Record<TravelPreference, number>
          total: number
        }
      >()

      const detailTasks = pois.map(async (poi) => {
        const details = await fetchOpenTripMapDetails(poi.xid)
        const cityLabel = getCityLabel(details)
        if (!cityLabel) return

        const key = cityLabel.toLowerCase()
        const bucket = cityBuckets.get(key) || {
          name: cityLabel,
          preferenceCounts: {
            beach: 0,
            mountains: 0,
            city: 0,
            nature: 0,
            culture: 0,
            nightlife: 0,
            food: 0,
            shopping: 0,
          },
          total: 0,
        }

        bucket.preferenceCounts[poi.preference] += 1
        bucket.total += 1
        cityBuckets.set(key, bucket)
      })

      await Promise.all(detailTasks)

      const citiesList = Array.from(cityBuckets.values()).filter((item) => item.total >= 1)
      debug.otmCityCandidates = citiesList.length
      const maxPoiCount = citiesList.reduce((max, item) => Math.max(max, item.total), 0)

      const geocodedCities = (
        await Promise.all(
          citiesList.map(async (city) => {
            const geocoded = await geocodeCity(city.name)
            if (!geocoded) return null
            debug.otmCityGeocoded += 1
            return { city, geocoded }
          }),
        )
      ).filter(Boolean) as Array<{ city: (typeof citiesList)[number]; geocoded: City }>

      const matrix = await maybeFetchMatrix(
        participantsWithCity,
        geocodedCities.map((entry) => entry.geocoded.coordinates),
        debug,
      )

      const mappedCities = geocodedCities.map((entry, index) => {
        const topPreference = (Object.entries(entry.city.preferenceCounts)
          .sort((a, b) => b[1] - a[1])
          .find(([_, value]) => value > 0)?.[0] || 'city') as TravelPreference

        const summaryResult = matrix
          ? buildTravelSummaryFromMatrix(participantsWithCity, matrix, index)
          : { ...buildTravelSummary(participantsWithCity, entry.geocoded.coordinates), unreachable: false }
        const { summaries, avgDistance, unreachable } = summaryResult
        if (unreachable) {
          debug.matrixUnreachable += 1
          return null
        }

        const imbalanceHours = getImbalanceHours(summaries)
        const avgTimeHours = getAverageTimeHours(summaries)
        const timeExcessHours = getTimeExcessHours(summaries, participantsWithCity)
        const withinLimits = isWithinSearchRadius(entry.geocoded.coordinates, midpoint, searchRadiusKm)
        const midpointDistanceKm = Math.round(haversineDistanceKm(midpoint, entry.geocoded.coordinates))

        const subtitleBase = `Туристический город · ${entry.city.total} мест по интересам`
        const subtitle =
          timeExcessHours > 0 ? `${subtitleBase} · есть превышение по времени` : subtitleBase

        return {
          item: {
            id: `city-${entry.city.name}`,
            title: entry.geocoded.name,
            subtitle,
            coordinates: entry.geocoded.coordinates,
            preference: topPreference,
            category: 'Город',
            poiCount: entry.city.total,
            midpointDistanceKm,
            travelByParticipant: summaries,
            imbalanceHours,
            avgTimeHours,
            score: scoreCityRecommendationV2(
              avgDistance,
              entry.city.total,
              maxPoiCount,
              imbalanceHours,
              timeExcessHours,
              midpointDistanceKm,
            ),
            source: 'opentripmap',
          } as PoiRecommendation,
          withinLimits,
        }
      })

      const safeCities = mappedCities.filter(Boolean) as Array<{
        item: PoiRecommendation
        withinLimits: boolean
      }>

      const filteredCities = safeCities.filter((entry) => entry.withinLimits).map((entry) => entry.item)
      debug.withinSearchCount = filteredCities.length
      if (filteredCities.length > 0) {
        return {
          recommendations: filteredCities
            .sort((a, b) => (b.score || 0) - (a.score || 0))
            .slice(0, 10),
          debug,
        }
      }

    }

    const cityRadiusKm = clamp(searchRadiusKm / 4, 35, 120)
    const overpassSearchRadiusKm = clamp(searchRadiusKm, 200, 700)
    debug.overpassRadiusKm = Number(overpassSearchRadiusKm.toFixed(0))
    let overpassCities = await fetchOverpassCities(midpoint, overpassSearchRadiusKm, 8)

    if (overpassCities.length === 0) {
      const seedPoints = getSeedPoints(cities, midpoint)
      const seedRadiusKm = clamp(searchRadiusKm / 3, 120, 220)
      const seedResults = await Promise.all(
        seedPoints.map((point) => fetchOverpassCities(point, seedRadiusKm, 6)),
      )
      const merged = new Map<string, (typeof overpassCities)[number]>()
      seedResults.flat().forEach((city) => {
        const key = city.name.toLowerCase()
        if (!merged.has(key)) merged.set(key, city)
      })
      overpassCities = Array.from(merged.values())
    }

    debug.overpassCityCandidates = overpassCities.length

    if (overpassCities.length > 0) {
      const matrix = await maybeFetchMatrix(
        participantsWithCity,
        overpassCities.map((city) => city.coordinates),
        debug,
      )
      const cityResults = await Promise.all(
        overpassCities.map(async (city, index) => {
          const counts = await Promise.all(
            preferences.map((pref) => fetchOverpassPreferenceCount(city.coordinates, cityRadiusKm, pref)),
          )
          const total = counts.reduce((sum, value) => sum + value, 0)
          debug.overpassPoiTotal += total
          if (total === 0) return null

          const topIndex = counts.findIndex((value) => value === Math.max(...counts))
          const topPreference = preferences[topIndex] || preferences[0]
          const summaryResult = matrix
            ? buildTravelSummaryFromMatrix(participantsWithCity, matrix, index)
            : { ...buildTravelSummary(participantsWithCity, city.coordinates), unreachable: false }
          const { summaries, avgDistance, unreachable } = summaryResult
          if (unreachable) {
            debug.matrixUnreachable += 1
            return null
          }
          const imbalanceHours = getImbalanceHours(summaries)
          const avgTimeHours = getAverageTimeHours(summaries)
          const timeExcessHours = getTimeExcessHours(summaries, participantsWithCity)
          const withinLimits = isWithinSearchRadius(city.coordinates, midpoint, searchRadiusKm)
          const midpointDistanceKm = Math.round(haversineDistanceKm(midpoint, city.coordinates))

          const subtitleBase = `Город (OSM) · ${total} мест по интересам`
          const subtitle =
            timeExcessHours > 0 ? `${subtitleBase} · есть превышение по времени` : subtitleBase

          return {
            item: {
              id: `osm-${city.name}`,
              title: city.name,
              subtitle,
              coordinates: city.coordinates,
              preference: topPreference,
              category: 'Город',
            poiCount: total,
            midpointDistanceKm,
              travelByParticipant: summaries,
              imbalanceHours,
              avgTimeHours,
            score: scoreCityRecommendationV2(
              avgDistance,
              total,
              total,
              imbalanceHours,
              timeExcessHours,
              midpointDistanceKm,
            ),
              source: 'mapbox',
            } as PoiRecommendation,
            withinLimits,
          }
        }),
      )

      const cleanResults = cityResults.filter(Boolean) as Array<{
        item: PoiRecommendation
        withinLimits: boolean
      }>
      debug.overpassCityUsed = cleanResults.length

      const filtered = cleanResults.filter((entry) => entry.withinLimits).map((entry) => entry.item)
      if (filtered.length > 0) {
        debug.withinSearchCount = filtered.length
        return {
          recommendations: filtered.sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 10),
          debug,
        }
      }
    }

    const seedPoints = getSeedPoints(cities, midpoint)
    const nearbyResults = await Promise.all(
      seedPoints.map((point) => searchNearbyCities(point, 8)),
    )
    const mergedNearby = new Map<string, (typeof nearbyResults)[number][number]>()
    nearbyResults.flat().forEach((city) => {
      const key = city.name.toLowerCase()
      if (!mergedNearby.has(key)) mergedNearby.set(key, city)
    })
    const nearbyFiltered = Array.from(mergedNearby.values()).filter(
      (city) => haversineDistanceKm(midpoint, city.coordinates) <= searchRadiusKm,
    )
    debug.mapboxCityCandidates = nearbyFiltered.length

    if (nearbyFiltered.length > 0) {
      const matrix = await maybeFetchMatrix(
        participantsWithCity,
        nearbyFiltered.map((city) => city.coordinates),
        debug,
      )
      const cityResults = await Promise.all(
        nearbyFiltered.map(async (city, index) => {
          const counts = await Promise.all(
            preferences.map((pref) => fetchOverpassPreferenceCount(city.coordinates, cityRadiusKm, pref)),
          )
          const total = counts.reduce((sum, value) => sum + value, 0)
          debug.overpassPoiTotal += total

          const topIndex = counts.findIndex((value) => value === Math.max(...counts))
          const topPreference = preferences[topIndex] || preferences[0]
          const summaryResult = matrix
            ? buildTravelSummaryFromMatrix(participantsWithCity, matrix, index)
            : { ...buildTravelSummary(participantsWithCity, city.coordinates), unreachable: false }
          const { summaries, avgDistance, unreachable } = summaryResult
          if (unreachable) {
            debug.matrixUnreachable += 1
            return null
          }
          const imbalanceHours = getImbalanceHours(summaries)
          const avgTimeHours = getAverageTimeHours(summaries)
          const timeExcessHours = getTimeExcessHours(summaries, participantsWithCity)
          const withinLimits = isWithinSearchRadius(city.coordinates, midpoint, searchRadiusKm)
          const midpointDistanceKm = Math.round(haversineDistanceKm(midpoint, city.coordinates))

          const subtitleBase = total > 0 ? `Город · ${total} мест по интересам` : 'Город'
          const subtitle =
            timeExcessHours > 0 ? `${subtitleBase} · есть превышение по времени` : subtitleBase

          return {
            item: {
              id: `mapbox-${city.name}`,
              title: city.name,
              subtitle,
              coordinates: city.coordinates,
              preference: topPreference,
              category: 'Город',
            poiCount: total,
            midpointDistanceKm,
              travelByParticipant: summaries,
              imbalanceHours,
              avgTimeHours,
              score: scoreCityRecommendationV2(
                avgDistance,
                Math.max(total, 1),
                Math.max(total, 1),
                imbalanceHours,
                timeExcessHours,
              midpointDistanceKm,
              ),
              source: 'mapbox',
            } as PoiRecommendation,
            withinLimits,
          }
        }),
      )

      const cleanResults = cityResults.filter(Boolean) as Array<{
        item: PoiRecommendation
        withinLimits: boolean
      }>
      debug.mapboxCityUsed = cleanResults.length

      const filtered = cleanResults.filter((entry) => entry.withinLimits).map((entry) => entry.item)
      if (filtered.length > 0) {
        debug.withinSearchCount = filtered.length
        return {
          recommendations: filtered.sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 10),
          debug,
        }
      }
    }

    const fallback = await searchPoiRecommendations(preferences, midpoint, 4)
    debug.fallbackPoiCount = fallback.length
    const mappedFallback = fallback
      .map((item) =>
        mapPoiRecommendation(
          {
            id: item.id,
            name: item.title,
            coordinates: item.coordinates,
            preference: item.preference,
            category: item.category,
          },
          participants,
          'mapbox',
        ),
      )
    const filteredFallback = mappedFallback.filter((item) =>
      isWithinSearchRadius(item.coordinates, midpoint, searchRadiusKm),
    )
    debug.fallbackMappedCount = filteredFallback.length
    debug.withinSearchCount = filteredFallback.length

    return {
      recommendations: filteredFallback
        .sort((a, b) => (b.score || 0) - (a.score || 0))
        .slice(0, 10),
      debug,
    }
  } catch (error) {
    console.error('Recommendation service error:', error)
    debug.error = error instanceof Error ? error.message : 'Unknown error'
    const fallback = await searchPoiRecommendations(preferences, midpoint, 4)
    debug.fallbackPoiCount = fallback.length
    const mapped = fallback.map((item) =>
      mapPoiRecommendation(
        {
          id: item.id,
          name: item.title,
          coordinates: item.coordinates,
          preference: item.preference,
          category: item.category,
        },
        participants,
        'mapbox',
      ),
    )
    const filtered = mapped.filter((item) =>
      isWithinSearchRadius(item.coordinates, midpoint, searchRadiusKm),
    )
    debug.fallbackMappedCount = filtered.length
    debug.withinSearchCount = filtered.length
    return { recommendations: filtered, debug }
  }
}
