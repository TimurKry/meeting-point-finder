/**
 * Empfehlungslogik v3: Treffpunkt-Städte und Solo-Reisen.
 * Nutzt cities.json, Haversine-Distanz, Rome2Rio für Zeiten; sortiert nach Durchschnittszeit und Ausgewogenheit.
 */
import citiesData from '../data/cities.json'
import { City, CityTag, Participant, PoiRecommendation, TravelMode, TravelSummary } from '../types'
import { fetchRome2RioOverview } from './rome2rio'

const MAX_TRAVEL_HOURS = 6
const MAX_NEARBY_CITIES = 25

const AVG_SPEEDS_KMH: Record<TravelMode, number> = {
  flight: 720,
  train: 140,
  bus: 80,
  car: 90,
}

const TAG_LABELS: Record<CityTag, string> = {
  city: 'City',
  culture: 'Culture',
  nightlife: 'Nightlife',
  food: 'Food',
  shopping: 'Shopping',
  nature: 'Nature',
  mountains: 'Mountains',
  sea: 'Sea',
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

function loadCityProfiles(): City[] {
  const raw = (citiesData as unknown as { cities: City[] }).cities || []
  return raw.map((item) => ({
    ...item,
    tags: item.tags && item.tags.length > 0 ? item.tags : ['city'],
  }))
}

function getBestTravelTimeHours(distanceKm: number) {
  const times = Object.values(AVG_SPEEDS_KMH).map((speed) => distanceKm / speed)
  return Math.min(...times)
}

/** Erreichbare Städte aus cities.json innerhalb maxHours (Haversine + Durchschnittsgeschwindigkeit), nach Score sortiert. */
export function getNearbyCities(origin: City, maxHours = MAX_TRAVEL_HOURS) {
  const profiles = loadCityProfiles()
  const candidates = profiles
    .map((city) => {
      if (city.name === origin.name) return null
      const distanceKm = haversineDistanceKm(origin.coordinates, city.coordinates)
      const timeHours = getBestTravelTimeHours(distanceKm)
      if (timeHours > maxHours) return null
      const popularity = city.popularityScore ?? 0.6
      const hub = city.hubScore ?? 0.6
      const timeScore = Math.max(0, 1 - timeHours / maxHours)
      const score = timeScore * 0.5 + popularity * 0.3 + hub * 0.2
      return { city, score }
    })
    .filter(Boolean) as Array<{ city: City; score: number }>

  candidates.sort((a, b) => b.score - a.score)
  return candidates.slice(0, MAX_NEARBY_CITIES).map((entry) => entry.city)
}

function normalizeName(name: string) {
  return name.trim().toLowerCase()
}

export function pickTopTag(city: City) {
  const tag = city.tags?.[0] || 'city'
  return TAG_LABELS[tag as CityTag] || 'City'
}

function mapMode(raw?: string): TravelMode {
  const value = (raw || '').toLowerCase()
  if (value.includes('flight') || value.includes('air')) return 'flight'
  if (value.includes('train') || value.includes('rail')) return 'train'
  if (value.includes('bus') || value.includes('coach')) return 'bus'
  return 'car'
}

/** Reisezeit/Kosten pro Teilnehmer→Ziel: zuerst Rome2Rio, sonst Schätzung. */
async function buildTravelSummary(
  participant: Participant,
  destination: City,
): Promise<TravelSummary> {
  const fromCity = participant.city as City
  const distanceKm = haversineDistanceKm(fromCity.coordinates, destination.coordinates)
  let bestTimeHours = getBestTravelTimeHours(distanceKm)
  let bestMode: TravelMode = 'train'
  let source: TravelSummary['source'] = 'estimate'

  try {
    const overview = await fetchRome2RioOverview(fromCity.name, destination.name)
    if (overview.routes.length > 0) {
      const routesWithTime = overview.routes.filter(
        (route) => typeof route.durationHours === 'number',
      )
      if (routesWithTime.length > 0) {
        const bestRoute = routesWithTime.reduce((best, item) =>
          (item.durationHours || Infinity) < (best.durationHours || Infinity) ? item : best,
        )
        if (typeof bestRoute.durationHours === 'number') {
          bestTimeHours = bestRoute.durationHours
          bestMode = mapMode(bestRoute.mode)
          source = 'rome2rio'
        }
      }
    }
  } catch {
    // Fallback: geschätzte Zeit (Haversine + Durchschnittsgeschwindigkeit), wenn Rome2Rio fehlschlägt
  }

  return {
    participantId: participant.id,
    cityName: destination.name,
    distanceKm: Number(distanceKm.toFixed(0)),
    timeHours: Number(bestTimeHours.toFixed(1)),
    cost: 0,
    mode: bestMode,
    source,
  }
}

/** Führt mehrere async-Tasks mit begrenzter Parallelität aus (weniger Timeouts, schnellere Gesamtzeit). */
async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = []
  let index = 0
  async function worker(): Promise<void> {
    while (index < items.length) {
      const i = index++
      if (i >= items.length) return
      const value = await fn(items[i])
      results[i] = value
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
  await Promise.all(workers)
  return results
}

/** Eine Treffpunkt-Stadt mit Reisezeiten aller Teilnehmer, Durchschnitt und Ungleichheit (imbalance). */
export async function buildMeetingRecommendation(
  city: City,
  participants: Participant[],
): Promise<PoiRecommendation> {
  const withCity = participants.filter((p): p is Participant & { city: City } => Boolean(p.city))
  const travelByParticipant = await Promise.all(
    withCity.map((participant) => buildTravelSummary(participant, city)),
  )

  const times = travelByParticipant.map((item) => item.timeHours)
  const avgTime =
    times.length > 0 ? times.reduce((sum, value) => sum + value, 0) / times.length : 0
  const minTime = times.length > 0 ? Math.min(...times) : 0
  const maxTime = times.length > 0 ? Math.max(...times) : 0
  const imbalance = maxTime - minTime

  return {
    id: `meeting-${city.name}`,
    title: city.name,
    subtitle: `${city.country || ''}`.trim(),
    coordinates: city.coordinates,
    preference: 'city',
    category: pickTopTag(city),
    avgTimeHours: Number(avgTime.toFixed(1)),
    imbalanceHours: Number(imbalance.toFixed(1)),
    travelByParticipant,
    source: 'mapbox',
  }
}

/** Treffpunkt-Empfehlungen: pro Teilnehmer erreichbare Städte → Schnittmenge → sortiert nach avgTime/imbalance. */
export async function getMeetingRecommendations(participants: Participant[]): Promise<{
  recommendations: PoiRecommendation[]
  commonCities: City[]
  perParticipantCities: Array<{ participantId: string; cities: City[] }>
}> {
  const activeParticipants = participants.filter((participant) => participant.city)
  if (activeParticipants.length < 2) {
    return { recommendations: [], commonCities: [], perParticipantCities: [] }
  }

  const perParticipantCities = activeParticipants.map((participant) => ({
    participantId: participant.id,
    cities: getNearbyCities(participant.city as City, MAX_TRAVEL_HOURS),
  }))
  const nearbyLists = perParticipantCities.map((entry) => entry.cities)

  // Важно: пересечение списков «достижимых» городов по каждому участнику — только общие города считаются кандидатами встречи
  const commonMap = new Map<string, City>()
  nearbyLists[0].forEach((city) => commonMap.set(normalizeName(city.name), city))

  for (let i = 1; i < nearbyLists.length; i += 1) {
    const nextSet = new Map(
      nearbyLists[i].map((city) => [normalizeName(city.name), city]),
    )
    for (const key of Array.from(commonMap.keys())) {
      if (!nextSet.has(key)) {
        commonMap.delete(key)
      } else {
        commonMap.set(key, nextSet.get(key) as City)
      }
    }
  }

  const commonCities = Array.from(commonMap.values())

  // Rome2Rio parallel pro Stadt (Concurrency 4), pro Stadt Teilnehmer parallel → deutlich schneller, weniger Fallback
  const ROME2RIO_CONCURRENCY = 4
  const recommendations = await runWithConcurrency(
    commonCities,
    ROME2RIO_CONCURRENCY,
    (city) => buildMeetingRecommendation(city, activeParticipants),
  )

  recommendations.sort((a, b) => {
    const avgA = a.avgTimeHours ?? 0
    const avgB = b.avgTimeHours ?? 0
    if (avgA !== avgB) return avgA - avgB
    const imbA = a.imbalanceHours ?? 0
    const imbB = b.imbalanceHours ?? 0
    return imbA - imbB
  })

  return {
    recommendations: recommendations.slice(0, 8),
    commonCities,
    perParticipantCities,
  }
}

export function buildParticipantCandidates(origin: City, cities: City[]) {
  return cities.map((city) => {
    const distanceKm = haversineDistanceKm(origin.coordinates, city.coordinates)
    const timeHours = getBestTravelTimeHours(distanceKm)
    const timeScore = Math.max(0, 1 - timeHours / MAX_TRAVEL_HOURS)
    const popularity = city.popularityScore ?? 0.6
    const hub = city.hubScore ?? 0.6
    const score = timeScore * 0.5 + popularity * 0.3 + hub * 0.2
    return {
      id: `candidate-${origin.name}-${city.name}`,
      title: city.name,
      subtitle: `${city.country || ''}`.trim(),
      coordinates: city.coordinates,
      preference: 'city',
      category: pickTopTag(city),
      avgTimeHours: Number(timeHours.toFixed(1)),
      score: Number(score.toFixed(3)),
      source: 'mapbox',
    } as PoiRecommendation
  })
}

export async function buildMeetingRecommendationsForCities(
  cities: City[],
  participants: Participant[],
) {
  const recommendations: PoiRecommendation[] = []
  for (const city of cities) {
    const item = await buildMeetingRecommendation(city, participants)
    recommendations.push(item)
  }
  recommendations.sort((a, b) => {
    const avgA = a.avgTimeHours ?? 0
    const avgB = b.avgTimeHours ?? 0
    if (avgA !== avgB) return avgA - avgB
    const imbA = a.imbalanceHours ?? 0
    const imbB = b.imbalanceHours ?? 0
    return imbA - imbB
  })
  return recommendations
}

export function getSoloRecommendations(origin: City, maxHours = MAX_TRAVEL_HOURS) {
  const nearby = getNearbyCities(origin, maxHours)
  const recommendations = nearby
    .map((city) => ({
      id: `solo-${city.name}`,
      title: city.name,
      subtitle: `${city.country || ''}`.trim(),
      coordinates: city.coordinates,
      preference: 'city',
      category: pickTopTag(city),
      source: 'mapbox',
    } as PoiRecommendation))
    .slice(0, 8)
  return { recommendations }
}
