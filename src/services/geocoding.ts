/**
 * Geocoding: Städte-Suche und Koordinaten (lokal + Mapbox).
 * Ermöglicht Vorschläge beim Eingeben, Geocoding für einen Namen und POI-Empfehlungen.
 */
import citiesData from '../data/cities.json'
import { PoiRecommendation, TravelPreference } from '../types'

const MAPBOX_TOKEN =
  ((import.meta as any).env?.VITE_MAPBOX_TOKEN as string | undefined) ||
  'pk.eyJ1IjoidGltdXJsaWxyaSIsImEiOiJjbWtlNnh1cW4wNDRtM2Vxem5zNzA4bGNsIn0.zs_3tQZiQl9HUWmS_0PV3A'

export interface GeocodeResult {
  name: string
  coordinates: [number, number]
  country?: string
}

interface CityData {
  name: string
  coordinates: [number, number]
  country: string
  aliases: string[]
  countryCode?: string
  tags?: string[]
  hubScore?: number
  popularityScore?: number
  visaRegion?: string
}

let citiesCache: Map<string, GeocodeResult> | null = null

const PREFERENCE_QUERIES: Record<TravelPreference, string> = {
  beach: 'best beaches',
  mountains: 'mountains and viewpoints',
  city: 'city center',
  nature: 'national park',
  culture: 'museums and culture',
  nightlife: 'nightlife',
  food: 'best restaurants',
  shopping: 'shopping center',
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

/** Lädt Städte aus cities.json einmalig und cached sie für schnelle Lookups. */
function loadCitiesFromJSON(): Map<string, GeocodeResult> {
  if (citiesCache) {
    return citiesCache
  }

  citiesCache = new Map()
  const cities = (citiesData as { cities: CityData[] }).cities

  cities.forEach((city) => {
    const result: GeocodeResult = {
      name: city.name,
      coordinates: city.coordinates as [number, number],
      country: city.country,
    }

    city.aliases.forEach((alias) => {
      citiesCache!.set(alias.toLowerCase().trim(), result)
    })
    citiesCache!.set(city.name.toLowerCase().trim(), result)
  })

  return citiesCache
}

function buildCityResult(feature: any): GeocodeResult {
  const coordinates = feature.geometry.coordinates as [number, number]
  const context = feature.context || []
  const country = context.find((c: any) => c.id?.startsWith('country'))?.text

  return {
    name: feature.text || feature.place_name,
    coordinates,
    country,
  }
}

function getLocalSuggestions(query: string, limit = 5): GeocodeResult[] {
  const normalized = query.toLowerCase().trim()
  if (normalized.length < 2) {
    return []
  }

  const cities = (citiesData as { cities: CityData[] }).cities
  const results: GeocodeResult[] = []

  for (const city of cities) {
    if (results.length >= limit) break
    const match =
      city.name.toLowerCase().includes(normalized) ||
      city.aliases.some((alias) => alias.toLowerCase().includes(normalized))
    if (match) {
      results.push({
        name: city.name,
        coordinates: city.coordinates as [number, number],
        country: city.country,
      })
    }
  }

  return results
}

/**
 * Ermittelt Koordinaten für einen Stadtnamen.
 * Wichtig: Zuerst lokaler Cache (cities.json), sonst Mapbox-API — spart Aufrufe und ist offline-fähig.
 */
export async function geocodeCity(cityName: string): Promise<GeocodeResult | null> {
  const localCities = loadCitiesFromJSON()
  const searchKey = cityName.toLowerCase().trim()
  const localResult = localCities.get(searchKey)

  if (localResult) {
    return localResult
  }

  if (!MAPBOX_TOKEN || MAPBOX_TOKEN === 'YOUR_MAPBOX_TOKEN') {
    return null
  }

  try {
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(cityName)}.json?access_token=${MAPBOX_TOKEN}&limit=1&types=place&language=en`
    
    const response = await fetch(url)
    
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`)
    }
    
    const data = await response.json()
    
    if (data.features && data.features.length > 0) {
      const feature = data.features[0]
      return buildCityResult(feature)
    }
    
    return null
  } catch (error) {
    console.error('Geocoding error:', error)
    throw error
  }
}

/** Autocomplete: lokale Vorschläge + Mapbox; Ergebnisse nach Name/Land dedupliziert. */
export async function searchCitySuggestions(query: string): Promise<GeocodeResult[]> {
  const localSuggestions = getLocalSuggestions(query, 6)

  if (!MAPBOX_TOKEN || MAPBOX_TOKEN === 'YOUR_MAPBOX_TOKEN') {
    return localSuggestions
  }

  try {
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json?access_token=${MAPBOX_TOKEN}&limit=6&types=place&autocomplete=true&language=en`
    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`)
    }

    const data = await response.json()
    const remoteSuggestions = (data.features || []).map(buildCityResult)

    const merged = new Map<string, GeocodeResult>()
    for (const item of [...localSuggestions, ...remoteSuggestions]) {
      const key = `${item.name.toLowerCase()}-${item.country?.toLowerCase() || ''}`
      if (!merged.has(key)) {
        merged.set(key, item)
      }
    }

    return Array.from(merged.values()).slice(0, 6)
  } catch (error) {
    console.error('Suggestions error:', error)
    return localSuggestions
  }
}

export async function searchNearbyCities(
  coordinates: [number, number],
  limit = 8,
): Promise<GeocodeResult[]> {
  if (!MAPBOX_TOKEN || MAPBOX_TOKEN === 'YOUR_MAPBOX_TOKEN') {
    return []
  }

  try {
    const [lon, lat] = coordinates
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${lon},${lat}.json?access_token=${MAPBOX_TOKEN}&limit=${limit}&types=place&language=en`
    const response = await fetch(url)

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`)
    }

    const data = await response.json()
    return (data.features || []).map(buildCityResult)
  } catch (error) {
    console.error('Nearby cities error:', error)
    return []
  }
}
/** POI-Empfehlungen pro Präferenz (z. B. Kultur, Strand) nahe dem Zentrum (Mapbox). */
export async function searchPoiRecommendations(
  preferences: TravelPreference[],
  center: [number, number],
  limitPerPreference = 3,
): Promise<PoiRecommendation[]> {
  if (!MAPBOX_TOKEN || MAPBOX_TOKEN === 'YOUR_MAPBOX_TOKEN') {
    return []
  }

  const [lng, lat] = center
  const tasks = preferences.map(async (preference) => {
    const query = PREFERENCE_QUERIES[preference] || preference
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json?access_token=${MAPBOX_TOKEN}&limit=${limitPerPreference}&types=poi&proximity=${lng},${lat}&language=en`

    try {
      const response = await fetch(url)
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`)
      }
      const data = await response.json()

      return (data.features || []).map((feature: any, index: number) => ({
        id: `${preference}-${feature.id || index}`,
        title: feature.text || feature.place_name,
        subtitle: feature.place_name || PREFERENCE_LABELS[preference],
        coordinates: feature.geometry.coordinates as [number, number],
        preference,
        category: feature.properties?.category,
      }))
    } catch (error) {
      console.error('POI search error:', error)
      return []
    }
  })

  const results = await Promise.all(tasks)
  const flattened = results.flat()
  const unique = new Map<string, PoiRecommendation>()

  flattened.forEach((item) => {
    const key = `${item.coordinates[0].toFixed(4)}-${item.coordinates[1].toFixed(4)}-${item.preference}`
    if (!unique.has(key)) {
      unique.set(key, item)
    }
  })

  return Array.from(unique.values())
}