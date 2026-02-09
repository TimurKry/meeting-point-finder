/**
 * Rome2Rio: Routen-Übersicht (Dauer, Preis, Umstiege) — API oder HTML-Scraping; Quelle in Overview gespeichert.
 */
export type Rome2RioSource = 'api' | 'html' | 'scrapingbee'

export interface Rome2RioOverviewRoute {
  label: string
  mode?: string
  price?: number
  currency?: string
  durationHours?: number
  transfers?: number
  isFastest?: boolean
}

export interface Rome2RioOverview {
  source: Rome2RioSource
  url: string
  routes: Rome2RioOverviewRoute[]
}

type Rome2RioApiPrice = {
  price?: number
  priceMin?: number
  priceMax?: number
  currency?: string
}

type Rome2RioApiRoute = {
  name?: string
  kind?: string
  type?: string
  duration?: number
  durationMinutes?: number
  totalDuration?: number
  totalDurationMinutes?: number
  time?: number
  timeMinutes?: number
  travelTime?: number
  travelTimeMinutes?: number
  transfers?: number
  indicativePrices?: Rome2RioApiPrice[]
}

type Rome2RioApiResponse = {
  source?: Rome2RioSource
  url?: string
  routes?: Rome2RioApiRoute[]
}

const toNumber = (value: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value)
  }
  return undefined
}

const pickPrice = (prices?: Rome2RioApiPrice[]) => {
  if (!Array.isArray(prices) || prices.length === 0) return undefined
  const price = prices[0]
  return toNumber(price.price ?? price.priceMin ?? price.priceMax)
}

const pickCurrency = (prices?: Rome2RioApiPrice[]) => {
  if (!Array.isArray(prices) || prices.length === 0) return undefined
  return prices[0].currency
}

const pickDurationHours = (route: Rome2RioApiRoute) => {
  const minutes = toNumber(
    route.durationMinutes ?? route.duration ?? route.totalDurationMinutes ?? route.totalDuration,
  )
  if (!minutes) return undefined
  return minutes > 0 ? minutes / 60 : undefined
}

type Rome2RioAnyRoute = Rome2RioApiRoute | Rome2RioOverviewRoute

const mapRoute = (route: Rome2RioAnyRoute): Rome2RioOverviewRoute | null => {
  if ('label' in route) {
    return {
      label: route.label,
      mode: route.mode,
      price: route.price,
      currency: route.currency,
      durationHours: route.durationHours,
      transfers: route.transfers,
      isFastest: (route as Rome2RioOverviewRoute).isFastest,
    }
  }

  const label = route.name || route.kind || route.type
  if (!label) return null
  return {
    label,
    mode: route.kind || route.type,
    price: pickPrice(route.indicativePrices),
    currency: pickCurrency(route.indicativePrices),
    durationHours: pickDurationHours(route),
    transfers: toNumber(route.transfers),
  }
}

export async function fetchRome2RioOverview(
  originName: string,
  destinationName: string,
): Promise<Rome2RioOverview> {
  const url = new URL('/api/rome2rio/search', window.location.origin)
  url.searchParams.set('origin', originName)
  url.searchParams.set('destination', destinationName)
  const response = await fetch(url.toString())
  if (!response.ok) {
    const text = await response.text()
    throw new Error(text || 'Rome2Rio request failed')
  }
  const payload = (await response.json()) as Rome2RioApiResponse
  const routes = Array.isArray(payload.routes) ? payload.routes : []
  const mapped = routes.map(mapRoute).filter((route): route is Rome2RioOverviewRoute => Boolean(route))
  return {
    source: payload.source || 'api',
    url: payload.url || `https://www.rome2rio.com/map/${originName}/${destinationName}`,
    routes: mapped,
  }
}
