/** Mapbox Directions Matrix: Fahrtzeiten/Entfernungen zwischen Teilnehmern und Kandidaten (Fahrzeug). */
const MAPBOX_TOKEN =
  ((import.meta as any).env?.VITE_MAPBOX_TOKEN as string | undefined) ||
  'pk.eyJ1IjoidGltdXJsaWxyaSIsImEiOiJjbWtlNnh1cW4wNDRtM2Vxem5zNzA4bGNsIn0.zs_3tQZiQl9HUWmS_0PV3A'

export interface MatrixResult {
  durations: Array<Array<number | null>>
  distances: Array<Array<number | null>>
}

export async function fetchMatrix(
  participants: [number, number][],
  candidates: [number, number][],
): Promise<MatrixResult | null> {
  if (!MAPBOX_TOKEN || MAPBOX_TOKEN === 'YOUR_MAPBOX_TOKEN') {
    return null
  }

  const allCoords = [...participants, ...candidates]
    .map((coord) => coord.join(','))
    .join(';')
  const sources = participants.map((_, idx) => idx).join(';')
  const destinations = candidates.map((_, idx) => idx + participants.length).join(';')

  const url = `https://api.mapbox.com/directions-matrix/v1/mapbox/driving/${allCoords}?sources=${sources}&destinations=${destinations}&annotations=duration,distance&access_token=${MAPBOX_TOKEN}`

  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Matrix error: ${response.status}`)
  }

  const data = await response.json()
  const durations = Array.isArray(data?.durations) ? data.durations : null
  const distances = Array.isArray(data?.distances) ? data.distances : null

  if (!durations || !distances) {
    return null
  }

  return { durations, distances }
}
