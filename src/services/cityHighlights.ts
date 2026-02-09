import { PoiRecommendation } from '../types'

const OTM_KEY =
  ((import.meta as any).env?.VITE_OPENTRIPMAP_KEY as string | undefined) || ''
const OTM_BASE_URL = 'https://api.opentripmap.com/0.1/ru/places'

export interface CityHighlight {
  id: string
  title: string
  kinds?: string
  url: string
}

const DEFAULT_KINDS =
  'cultural,architecture,interesting_places,churches,historic,monuments_and_memorials,view_points'

export async function fetchCityHighlights(
  recommendation: PoiRecommendation,
  limit = 6,
): Promise<CityHighlight[]> {
  if (!OTM_KEY) return []
  const [lon, lat] = recommendation.coordinates
  const url = new URL(`${OTM_BASE_URL}/radius`)
  url.searchParams.set('radius', '30000')
  url.searchParams.set('lon', String(lon))
  url.searchParams.set('lat', String(lat))
  url.searchParams.set('kinds', DEFAULT_KINDS)
  url.searchParams.set('rate', '2')
  url.searchParams.set('limit', String(limit))
  url.searchParams.set('format', 'json')
  url.searchParams.set('apikey', OTM_KEY)

  const response = await fetch(url.toString())
  if (!response.ok) {
    throw new Error(`OpenTripMap highlights error: ${response.status}`)
  }
  const data = await response.json()
  const items = Array.isArray(data) ? data : []
  return items
    .filter((item: any) => item?.name)
    .map((item: any) => ({
      id: item.xid,
      title: item.name,
      kinds: item.kinds,
      url: `https://opentripmap.com/en/card/${item.xid}`,
    }))
}
