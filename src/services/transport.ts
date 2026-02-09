/**
 * Transport: Optionen und Buchungslinks (Rome2Rio, Kiwi, FlixBus, Trainline, Google).
 * Affiliate-Parameter aus ENV für Links; Preise/Dauer aus API oder Schätzung.
 */
import {
  City,
  Participant,
  TransportAvailability,
  TransportOption,
  TravelDateRange,
  TravelMode,
} from '../types'
import { fetchRome2RioOverview, Rome2RioOverview } from './rome2rio'

const MODE_LABELS: Record<TravelMode, string> = {
  flight: 'Flight',
  train: 'Train',
  bus: 'Bus',
  car: 'Car',
}

const PRICE_PER_KM: Record<TravelMode, number> = {
  flight: 0.12,
  train: 0.08,
  bus: 0.06,
  car: 0.14,
}

const BASE_PRICE: Record<TravelMode, number> = {
  flight: 30,
  train: 10,
  bus: 8,
  car: 0,
}

const AFFILIATE_SOURCE =
  ((import.meta as any).env?.VITE_AFFILIATE_SOURCE as string | undefined) || 'trip2gether'
const AFFILIATE_MEDIUM =
  ((import.meta as any).env?.VITE_AFFILIATE_MEDIUM as string | undefined) || 'referral'
const AFFILIATE_CAMPAIGN =
  ((import.meta as any).env?.VITE_AFFILIATE_CAMPAIGN as string | undefined) || 'meeting_point'

const TRAINLINE_AFFILIATE_PARAM = (import.meta as any).env?.VITE_TRAINLINE_AFFILIATE_PARAM as
  | string
  | undefined
const TRAINLINE_AFFILIATE_ID = (import.meta as any).env?.VITE_TRAINLINE_AFFILIATE_ID as
  | string
  | undefined
const FLIXBUS_AFFILIATE_PARAM = (import.meta as any).env?.VITE_FLIXBUS_AFFILIATE_PARAM as
  | string
  | undefined
const FLIXBUS_AFFILIATE_ID = (import.meta as any).env?.VITE_FLIXBUS_AFFILIATE_ID as
  | string
  | undefined
const GOOGLE_FLIGHTS_AFFILIATE_PARAM = (import.meta as any)
  .env?.VITE_GOOGLE_FLIGHTS_AFFILIATE_PARAM as string | undefined
const GOOGLE_FLIGHTS_AFFILIATE_ID = (import.meta as any).env?.VITE_GOOGLE_FLIGHTS_AFFILIATE_ID as
  | string
  | undefined
const GOOGLE_MAPS_AFFILIATE_PARAM = (import.meta as any).env?.VITE_GOOGLE_MAPS_AFFILIATE_PARAM as
  | string
  | undefined
const GOOGLE_MAPS_AFFILIATE_ID = (import.meta as any).env?.VITE_GOOGLE_MAPS_AFFILIATE_ID as
  | string
  | undefined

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

function estimateDriveHours(distanceKm: number) {
  const avgSpeed = 90
  const overhead = 0.2
  return distanceKm / avgSpeed + overhead
}

function estimateDurationHours(distanceKm: number, mode: TravelMode) {
  if (mode === 'flight') {
    return distanceKm / 720 + 2.0
  }
  if (mode === 'train') {
    return distanceKm / 140 + 0.5
  }
  if (mode === 'bus') {
    return distanceKm / 80 + 0.4
  }
  return estimateDriveHours(distanceKm)
}

function estimatePrice(distanceKm: number, mode: TravelMode) {
  const value = distanceKm * PRICE_PER_KM[mode] + BASE_PRICE[mode]
  return Math.max(5, Math.round(value))
}

// Важно: UTM и партнёрские параметры для отслеживания переходов на букинг; задаются через ENV (VITE_*).
function applyAffiliateParams(url: string, affiliateParam?: string, affiliateId?: string) {
  const next = new URL(url)
  next.searchParams.set('utm_source', AFFILIATE_SOURCE)
  next.searchParams.set('utm_medium', AFFILIATE_MEDIUM)
  next.searchParams.set('utm_campaign', AFFILIATE_CAMPAIGN)
  if (affiliateParam && affiliateId) {
    next.searchParams.set(affiliateParam, affiliateId)
  }
  return next.toString()
}

function buildGoogleFlightsLink(from: City, to: City, dateFrom: string, dateTo: string) {
  const url = new URL('https://www.google.com/travel/flights')
  url.searchParams.set('q', `Flights from ${from.name} to ${to.name}`)
  url.searchParams.set('dates', `${dateFrom}/${dateTo}`)
  return applyAffiliateParams(url.toString(), GOOGLE_FLIGHTS_AFFILIATE_PARAM, GOOGLE_FLIGHTS_AFFILIATE_ID)
}

function buildTrainlineLink(from: City, to: City, dateFrom: string) {
  const url = new URL('https://www.thetrainline.com/book/results')
  url.searchParams.set('origin', from.name)
  url.searchParams.set('destination', to.name)
  url.searchParams.set('outwardDate', dateFrom)
  return applyAffiliateParams(url.toString(), TRAINLINE_AFFILIATE_PARAM, TRAINLINE_AFFILIATE_ID)
}

function buildFlixbusLink(from: City, to: City, dateFrom: string) {
  const url = new URL('https://www.flixbus.com/search')
  url.searchParams.set('departureCity', from.name)
  url.searchParams.set('arrivalCity', to.name)
  url.searchParams.set('departureDate', dateFrom)
  return applyAffiliateParams(url.toString(), FLIXBUS_AFFILIATE_PARAM, FLIXBUS_AFFILIATE_ID)
}

function buildGoogleMapsLink(from: City, to: City) {
  const url = new URL('https://www.google.com/maps/dir/')
  url.searchParams.set('api', '1')
  url.searchParams.set('origin', from.name)
  url.searchParams.set('destination', to.name)
  return applyAffiliateParams(url.toString(), GOOGLE_MAPS_AFFILIATE_PARAM, GOOGLE_MAPS_AFFILIATE_ID)
}

function mapOverviewMode(value?: string) {
  const raw = (value || '').toLowerCase()
  if (raw.includes('flight') || raw.includes('fly') || raw.includes('air')) return 'flight'
  if (raw.includes('train') || raw.includes('rail')) return 'train'
  if (raw.includes('bus') || raw.includes('coach')) return 'bus'
  if (raw.includes('car') || raw.includes('drive') || raw.includes('rideshare')) return 'car'
  return null
}

function applyOverviewPrices(options: TransportOption[], overview?: Rome2RioOverview) {
  if (!overview?.routes || overview.routes.length === 0) return options
  const bestByMode = new Map<TravelMode, { price: number; currency?: string }>()
  overview.routes.forEach((route) => {
    if (typeof route.price !== 'number') return
    const mode = mapOverviewMode(route.mode || route.label)
    if (!mode) return
    const existing = bestByMode.get(mode)
    if (!existing || route.price < existing.price) {
      bestByMode.set(mode, { price: route.price, currency: route.currency })
    }
  })
  if (bestByMode.size === 0) return options
  return options.map((option) => {
    const price = bestByMode.get(option.mode)
    if (!price) return option
    return {
      ...option,
      price: price.price,
      currency: price.currency || option.currency,
    }
  })
}

function pickBestOption(options: TransportOption[]) {
  const priced = options.filter((item) => typeof item.price === 'number')
  if (priced.length > 0) {
    return priced.reduce((best, item) => ((item.price || 0) < (best.price || 0) ? item : best)).id
  }
  const timed = options.filter((item) => typeof item.durationHours === 'number')
  if (timed.length > 0) {
    return timed.reduce((best, item) =>
      (item.durationHours || 0) < (best.durationHours || 0) ? item : best,
    ).id
  }
  return options[0]?.id
}

export async function fetchTransportOptions(
  participants: Participant[],
  destination: City,
  dateRange: TravelDateRange,
): Promise<TransportAvailability[]> {
  const activeParticipants = participants.filter((participant) => participant.city)
  const tasks = activeParticipants.map(async (participant) => {
    const fromCity = participant.city as City
    const options: TransportOption[] = []
    const distanceKm = haversineDistanceKm(fromCity.coordinates, destination.coordinates)
    let overview = undefined
    try {
      overview = await fetchRome2RioOverview(fromCity.name, destination.name)
    } catch (error) {
      console.warn('Rome2Rio overview error:', error)
    }
    const flightLink = buildGoogleFlightsLink(fromCity, destination, dateRange.dateFrom, dateRange.dateTo)
    options.push({
      id: `flights-${fromCity.name}-${destination.name}`,
      mode: 'flight',
      provider: 'manual',
      durationHours: Number(estimateDurationHours(distanceKm, 'flight').toFixed(1)),
      price: estimatePrice(distanceKm, 'flight'),
      currency: 'EUR',
      bookingLink: {
        label: 'Open Google Flights',
        url: flightLink,
        provider: 'manual',
      },
    })

    const trainLink = buildTrainlineLink(fromCity, destination, dateRange.dateFrom)
    options.push({
      id: `trainline-${fromCity.name}-${destination.name}`,
      mode: 'train',
      provider: 'trainline',
      durationHours: Number(estimateDurationHours(distanceKm, 'train').toFixed(1)),
      price: estimatePrice(distanceKm, 'train'),
      currency: 'EUR',
      bookingLink: {
        label: 'Open Trainline',
        url: trainLink,
        provider: 'trainline',
      },
    })

    const busLink = buildFlixbusLink(fromCity, destination, dateRange.dateFrom)
    options.push({
      id: `flixbus-${fromCity.name}-${destination.name}`,
      mode: 'bus',
      provider: 'flixbus',
      durationHours: Number(estimateDurationHours(distanceKm, 'bus').toFixed(1)),
      price: estimatePrice(distanceKm, 'bus'),
      currency: 'EUR',
      bookingLink: {
        label: 'Open Flixbus',
        url: busLink,
        provider: 'flixbus',
      },
    })

    options.push({
      id: `car-${fromCity.name}-${destination.name}`,
      mode: 'car',
      provider: 'car',
      durationHours: Number(estimateDriveHours(distanceKm).toFixed(1)),
      price: estimatePrice(distanceKm, 'car'),
      currency: 'EUR',
      bookingLink: {
        label: `Drive route (${MODE_LABELS.car})`,
        url: buildGoogleMapsLink(fromCity, destination),
        provider: 'car',
      },
    })

    const pricedOptions = applyOverviewPrices(options, overview)

    return {
      participantId: participant.id,
      fromCity,
      toCity: destination,
      options: pricedOptions,
      bestOptionId: pickBestOption(pricedOptions),
      overview: overview || undefined,
    }
  })

  return Promise.all(tasks)
}
