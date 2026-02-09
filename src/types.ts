/** Gemeinsame Typen: Städte, Teilnehmer, Reisezeiten, POI-Empfehlungen, Wetter, Transport. */
export interface City {
  name: string
  coordinates: [number, number]
  country?: string
  countryCode?: string
  tags?: CityTag[]
  hubScore?: number
  popularityScore?: number
  visaRegion?: VisaRegion
}

export type TripMode = 'solo' | 'together'

export type CityTag =
  | 'city'
  | 'mountains'
  | 'sea'
  | 'culture'
  | 'nature'
  | 'nightlife'
  | 'food'
  | 'shopping'

export type VisaRegion = 'EU' | 'SCHENGEN' | 'CIS' | 'GLOBAL'

export type TravelPreference = 
  | 'beach'
  | 'mountains'
  | 'city'
  | 'nature'
  | 'culture'
  | 'nightlife'
  | 'food'
  | 'shopping'

export type TravelMode = 'flight' | 'train' | 'bus' | 'car'

export type TransportProvider = 'kiwi' | 'flixbus' | 'trainline' | 'car' | 'manual'

export interface TravelDateRange {
  dateFrom: string
  dateTo: string
}

export interface Participant {
  id: string
  name?: string
  city: City | null
  maxTravelHours: number
  transportMode: TravelMode
  citizenship?: VisaRegion
  visaAllowed?: VisaRegion[]
}

export interface TravelSummary {
  participantId: string
  cityName: string
  distanceKm: number
  timeHours: number
  cost: number
  mode: TravelMode
  source?: 'rome2rio' | 'estimate'
}

export interface TicketLink {
  label: string
  url: string
  provider: TransportProvider
}

export interface TransportOption {
  id: string
  mode: TravelMode
  provider: TransportProvider
  price?: number
  currency?: string
  durationHours?: number
  transfers?: number
  bookingLink?: TicketLink
}

export interface TransportOverviewRoute {
  label: string
  mode?: string
  price?: number
  currency?: string
  durationHours?: number
  transfers?: number
  isFastest?: boolean
}

export interface TransportOverview {
  source: 'api' | 'html' | 'scrapingbee'
  url: string
  routes: TransportOverviewRoute[]
}

export interface TransportAvailability {
  participantId: string
  fromCity: City
  toCity: City
  options: TransportOption[]
  bestOptionId?: string
  overview?: TransportOverview
}

export interface PoiRecommendation {
  id: string
  title: string
  subtitle?: string
  coordinates: [number, number]
  preference: TravelPreference
  category?: string
  poiCount?: number
  midpointDistanceKm?: number
  badge?: string
  distanceFromCity1Km?: number
  distanceFromCity2Km?: number
  travelTimeHours1?: number
  travelTimeHours2?: number
  estimatedCost1?: number
  estimatedCost2?: number
  travelMode1?: 'flight' | 'train' | 'bus' | 'car'
  travelMode2?: 'flight' | 'train' | 'bus' | 'car'
  travelByParticipant?: TravelSummary[]
  imbalanceHours?: number
  avgTimeHours?: number
  score?: number
  source?: 'opentripmap' | 'mapbox'
}

export interface WeatherInfo {
  temperature: number
  feelsLike: number
  windSpeed: number
  description: string
}

export interface MeetingPoint {
  city: City
  score: number
  travelTime1?: number
  travelTime2?: number
  cost1?: number
  cost2?: number
  transportType1?: 'flight' | 'train' | 'bus' | 'car'
  transportType2?: 'flight' | 'train' | 'bus' | 'car'
}