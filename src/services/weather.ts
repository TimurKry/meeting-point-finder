/** Wetter am Zielort (Open-Meteo): Temperatur, gefühlt, Wind, Beschreibung (weather_code → Text). */
import { WeatherInfo } from '../types'

const WEATHER_CODES: Record<number, string> = {
  0: 'Clear',
  1: 'Mostly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Dense drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  80: 'Rain showers',
  81: 'Heavy showers',
  82: 'Violent showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Severe thunderstorm with hail',
}

export async function fetchWeather(lat: number, lon: number): Promise<WeatherInfo | null> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto&forecast_days=1`

  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Weather error: ${response.status}`)
  }

  const data = await response.json()
  const current = data?.current
  if (!current) {
    return null
  }

  const description = WEATHER_CODES[current.weather_code] || 'No data'

  return {
    temperature: Math.round(current.temperature_2m),
    feelsLike: Math.round(current.apparent_temperature),
    windSpeed: Math.round(current.wind_speed_10m),
    description,
  }
}
