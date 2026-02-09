import { useEffect, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import { bbox, buffer, circle as turfCircle, convex, featureCollection, intersect, point } from '@turf/turf'
import { Participant, PoiRecommendation, TravelPreference, WeatherInfo, TravelMode } from '../types'
import 'mapbox-gl/dist/mapbox-gl.css'
import './MapComponent.css'

const MAPBOX_TOKEN =
  ((import.meta as any).env?.VITE_MAPBOX_TOKEN as string | undefined) ||
  'pk.eyJ1IjoidGltdXJsaWxyaSIsImEiOiJjbWtlNnh1cW4wNDRtM2Vxem5zNzA4bGNsIn0.zs_3tQZiQl9HUWmS_0PV3A'

const ROUTE_SOURCE_ID = 'route-line-source'
const ROUTE_GLOW_ID = 'route-line-glow'
const ROUTE_LINE_ID = 'route-line'
const REACH_SOURCE_ID = 'reachability-source'
const REACH_FILL_ID = 'reachability-fill'
const REACH_OUTLINE_ID = 'reachability-outline'
const OVERLAP_SOURCE_ID = 'reachability-overlap-source'
const OVERLAP_FILL_ID = 'reachability-overlap-fill'
const BLOB_SOURCE_ID = 'common-blob-source'
const BLOB_FILL_ID = 'common-blob-fill'
const BLOB_OUTLINE_ID = 'common-blob-outline'
const CAR_FULL_RANGE_KM = 650
const TRAIN_SPEED_KMH = 140
const TRAIN_MAX_HOURS = 12
const FLIGHT_SPEED_KMH = 720
const FLIGHT_MAX_RANGE_KM = 2200

interface MapComponentProps {
  participants: Participant[]
  recommendations: PoiRecommendation[]
  selectedRecommendation: PoiRecommendation | null
  onStatusChange?: (status: { state: 'loading' | 'ready' | 'error'; message?: string }) => void
  weather: WeatherInfo | null
  weatherLoading: boolean
  weatherTarget: [number, number] | null
  meetingPoint: [number, number] | null
  routeFocusParticipantId?: string | null
  transferStops?: Array<{ name: string; coordinates: [number, number] }>
}

function createPinMarker(color: string) {
  const el = document.createElement('div')
  el.className = 'pin-marker'
  el.style.setProperty('--pin-color', color)
  return el
}

function createPulseMarker(color: string) {
  const el = document.createElement('div')
  el.className = 'pulse-marker'
  el.style.setProperty('--pulse-color', color)
  return el
}

function getRouteGeoJSON(lines: { coordinates: [number, number][]; color: string }[]) {
  return {
    type: 'FeatureCollection',
    features: lines.map((item) => ({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: item.coordinates,
      },
      properties: {
        color: item.color,
      },
    })),
  }
}

const PREFERENCE_COLORS: Record<TravelPreference, string> = {
  beach: '#38bdf8',
  mountains: '#a3e635',
  city: '#c084fc',
  nature: '#4ade80',
  culture: '#f59e0b',
  nightlife: '#fb7185',
  food: '#f97316',
  shopping: '#60a5fa',
}

const PARTICIPANT_COLORS = ['#6d79ff', '#a855f7', '#22d3ee', '#f97316', '#4ade80']

function createPoiMarker(color: string) {
  const el = document.createElement('div')
  el.className = 'poi-marker'
  el.style.setProperty('--poi-color', color)
  return el
}

function createVehicleMarker(mode: TravelMode, color: string) {
  const el = document.createElement('div')
  el.className = 'route-vehicle'
  el.style.setProperty('--vehicle-color', color)

  const label = mode === 'flight' ? '✈' : mode === 'train' ? '🚆' : mode === 'bus' ? '🚌' : '🚗'
  el.textContent = label
  return el
}

function createTransferMarker() {
  const el = document.createElement('div')
  el.className = 'transfer-marker'
  return el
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

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function easeInOutQuad(t: number) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
}

function getSpeedByMode(mode: TravelMode) {
  if (mode === 'flight') return 720
  if (mode === 'train') return 140
  if (mode === 'bus') return 80
  return 90
}

function getCarRangeKm(maxTravelHours: number) {
  const ratio = maxTravelHours >= 6 ? 0.75 : 0.5
  return clamp(CAR_FULL_RANGE_KM * ratio, 220, 520)
}

function buildReachabilityFeatures(participants: Participant[]) {
  const carFeatures: any[] = []
  const trainFeatures: any[] = []
  const flightFeatures: any[] = []

  participants.forEach((participant, index) => {
    const maxHours = participant.maxTravelHours || 6
    const color = PARTICIPANT_COLORS[index % PARTICIPANT_COLORS.length]
    const carRadiusKm = getCarRangeKm(maxHours)
    const trainHours = Math.min(maxHours, TRAIN_MAX_HOURS)
    const trainRadiusKm = Math.max(carRadiusKm, trainHours * TRAIN_SPEED_KMH)
    const rawFlightRadius = Math.max(trainRadiusKm, Math.min(maxHours, 6) * FLIGHT_SPEED_KMH)
    const flightRadiusKm = clamp(rawFlightRadius, 900, FLIGHT_MAX_RANGE_KM)

    const buildFeature = (
      radiusKm: number,
      ring: string,
      fillOpacity: number,
      lineOpacity: number,
      lineWidth: number,
    ) =>
      turfCircle(participant.city!.coordinates, radiusKm, {
        steps: 64,
        units: 'kilometers',
        properties: {
          color,
          ring,
          radiusKm,
          fillOpacity,
          lineOpacity,
          lineWidth,
        },
      })

    carFeatures.push(buildFeature(carRadiusKm, 'car', 0.14, 0.9, 1.8))

    if (trainRadiusKm > carRadiusKm + 50) {
      trainFeatures.push(buildFeature(trainRadiusKm, 'train', 0.08, 0.75, 1.3))
    }

    if (flightRadiusKm > trainRadiusKm + 200) {
      flightFeatures.push(buildFeature(flightRadiusKm, 'flight', 0.05, 0.55, 1.1))
    }
  })

  return { carFeatures, trainFeatures, flightFeatures }
}

function buildOverlapFeature(features: any[]) {
  if (features.length < 2) return null
  try {
    if (typeof intersect !== 'function') return null
    let overlap = features[0]
    for (let i = 1; i < features.length; i += 1) {
      const next = intersect(overlap as any, features[i] as any)
      if (!next) return null
      overlap = next
    }
    return overlap
  } catch (error) {
    console.error('Reachability overlap error:', error)
    return null
  }
}

function buildBlobFeature(recommendations: PoiRecommendation[]) {
  if (recommendations.length < 3) return null
  const points = featureCollection(recommendations.map((item) => point(item.coordinates)))
  const hull = convex(points)
  if (!hull) return null
  return buffer(hull, 120, { units: 'kilometers' })
}

function buildWeatherPopup(weather: WeatherInfo | null, weatherLoading: boolean) {
  if (weatherLoading) {
    return '<div class="map-popup-title">Weather</div><div>Loading...</div>'
  }

  if (!weather) {
    return '<div class="map-popup-title">Weather</div><div>No data</div>'
  }

  return `
    <div class="map-popup-title">Weather</div>
    <div class="map-popup-text">${weather.description}</div>
    <div class="map-popup-muted">${weather.temperature}°C (feels like ${weather.feelsLike}°C)</div>
    <div class="map-popup-muted">Wind ${weather.windSpeed} m/s</div>
  `
}

export default function MapComponent({
  participants,
  recommendations,
  selectedRecommendation,
  onStatusChange,
  weather,
  weatherLoading,
  weatherTarget,
  meetingPoint,
  routeFocusParticipantId,
  transferStops = [],
}: MapComponentProps) {
  const legendParticipants = participants.filter((participant) => participant.city)
  const [reachMode, setReachMode] = useState<TravelMode | null>(null)
  const [mapError, setMapError] = useState<string | null>(null)
  const [mapReady, setMapReady] = useState(false)
  const mapContainer = useRef<HTMLDivElement>(null)
  const map = useRef<mapboxgl.Map | null>(null)
  const markers = useRef<mapboxgl.Marker[]>([])
  const midpointMarker = useRef<mapboxgl.Marker | null>(null)
  const poiMarkers = useRef<mapboxgl.Marker[]>([])
  const selectedPopup = useRef<mapboxgl.Popup | null>(null)
  const vehicleMarkers = useRef<
    Array<{
      marker: mapboxgl.Marker
      start: [number, number]
      end: [number, number]
      duration: number
      offset: number
    }>
  >([])
  const animationFrame = useRef<number | null>(null)
  const transferMarkers = useRef<mapboxgl.Marker[]>([])
  const mapLoaded = useRef(false)
  const mapLoadTimeout = useRef<number | null>(null)

  useEffect(() => {
    if (!mapContainer.current || map.current) return

    if (!mapboxgl.supported()) {
      setMapError('WebGL is not supported in this browser.')
      onStatusChange?.({ state: 'error', message: 'WebGL not supported' })
      return
    }

    mapboxgl.accessToken = MAPBOX_TOKEN

    map.current = new mapboxgl.Map({
      container: mapContainer.current,
      style: 'mapbox://styles/mapbox/streets-v12',
      center: [15, 50],
      zoom: 3.6,
      pitch: 42,
      bearing: -12,
      antialias: true,
    })

    map.current.addControl(new mapboxgl.NavigationControl({ visualizePitch: true }), 'top-right')
    map.current.on('error', (event) => {
      console.error('Mapbox error:', event.error)
      setMapError((prev) => prev || 'Map failed to load.')
      onStatusChange?.({ state: 'error', message: 'Map failed to load' })
    })

    map.current.on('load', () => {
      if (!map.current) return

      mapLoaded.current = true
      setMapReady(true)
      if (mapLoadTimeout.current) {
        window.clearTimeout(mapLoadTimeout.current)
      }
      onStatusChange?.({ state: 'ready' })

      map.current.addSource('mapbox-dem', {
        type: 'raster-dem',
        url: 'mapbox://mapbox.mapbox-terrain-dem-v1',
        tileSize: 512,
        maxzoom: 14,
      })

      map.current.setTerrain({ source: 'mapbox-dem', exaggeration: 1.25 })

      map.current.setFog({
        range: [0.4, 12],
        color: 'rgba(210, 227, 255, 0.9)',
        'horizon-blend': 0.2,
        'space-color': 'rgb(10, 14, 28)',
        'star-intensity': 0.2,
      })

      map.current.addLayer({
        id: 'sky',
        type: 'sky',
        paint: {
          'sky-type': 'atmosphere',
          'sky-atmosphere-sun': [0.0, 0.0],
          'sky-atmosphere-sun-intensity': 12,
        },
      })

      if (map.current.getSource('composite') && !map.current.getLayer('3d-buildings')) {
        map.current.addLayer({
          id: '3d-buildings',
          source: 'composite',
          'source-layer': 'building',
          filter: ['==', 'extrude', 'true'],
          type: 'fill-extrusion',
          minzoom: 14,
          paint: {
            'fill-extrusion-color': '#9aa2b1',
            'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-base': ['get', 'min_height'],
            'fill-extrusion-opacity': 0.8,
          },
        })
      }

      if (!map.current.getSource(ROUTE_SOURCE_ID)) {
        map.current.addSource(ROUTE_SOURCE_ID, {
          type: 'geojson',
          data: getRouteGeoJSON([]),
        })

        map.current.addLayer({
          id: ROUTE_GLOW_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 9,
            'line-opacity': 0.22,
            'line-blur': 3,
          },
        })

        map.current.addLayer({
          id: ROUTE_LINE_ID,
          type: 'line',
          source: ROUTE_SOURCE_ID,
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 3.5,
          },
        })
      }

      if (!map.current.getSource(REACH_SOURCE_ID)) {
        map.current.addSource(REACH_SOURCE_ID, {
          type: 'geojson',
          data: featureCollection([]),
        })
        map.current.addLayer({
          id: REACH_FILL_ID,
          type: 'fill',
          source: REACH_SOURCE_ID,
          paint: {
            'fill-color': ['get', 'color'],
            'fill-opacity': ['coalesce', ['get', 'fillOpacity'], 0.1],
          },
        })
        map.current.addLayer({
          id: REACH_OUTLINE_ID,
          type: 'line',
          source: REACH_SOURCE_ID,
          paint: {
            'line-color': ['get', 'color'],
            'line-width': ['coalesce', ['get', 'lineWidth'], 1.4],
            'line-opacity': ['coalesce', ['get', 'lineOpacity'], 0.6],
          },
        })
      }

      if (!map.current.getSource(OVERLAP_SOURCE_ID)) {
        map.current.addSource(OVERLAP_SOURCE_ID, {
          type: 'geojson',
          data: featureCollection([]),
        })
        map.current.addLayer({
          id: OVERLAP_FILL_ID,
          type: 'fill',
          source: OVERLAP_SOURCE_ID,
          paint: {
            'fill-color': '#38bdf8',
            'fill-opacity': 0.35,
          },
        })
      }

      if (!map.current.getSource(BLOB_SOURCE_ID)) {
        map.current.addSource(BLOB_SOURCE_ID, {
          type: 'geojson',
          data: featureCollection([]),
        })
        map.current.addLayer({
          id: BLOB_FILL_ID,
          type: 'fill',
          source: BLOB_SOURCE_ID,
          paint: {
            'fill-color': '#34d399',
            'fill-opacity': 0.25,
          },
        })
        map.current.addLayer({
          id: BLOB_OUTLINE_ID,
          type: 'line',
          source: BLOB_SOURCE_ID,
          paint: {
            'line-color': '#34d399',
            'line-width': 2,
            'line-opacity': 0.6,
          },
        })
      }

    })

    mapLoadTimeout.current = window.setTimeout(() => {
      if (!mapLoaded.current) {
        setMapError('Map is taking too long to load.')
        onStatusChange?.({ state: 'error', message: 'Load timeout' })
      }
    }, 6000)

    return () => {
      if (mapLoadTimeout.current) {
        window.clearTimeout(mapLoadTimeout.current)
      }
      setMapReady(false)
      onStatusChange?.({ state: 'loading' })
      if (map.current) {
        map.current.remove()
        map.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (mapError) {
      onStatusChange?.({ state: 'error', message: mapError })
    } else if (mapReady) {
      onStatusChange?.({ state: 'ready' })
    } else {
      onStatusChange?.({ state: 'loading' })
    }
  }, [mapError, mapReady, onStatusChange])

  useEffect(() => {
    if (!map.current) return

    const updateMap = () => {
      if (!map.current) return

      markers.current.forEach(marker => marker.remove())
      markers.current = []
      midpointMarker.current?.remove()
      midpointMarker.current = null
      poiMarkers.current.forEach(marker => marker.remove())
      poiMarkers.current = []
      transferMarkers.current.forEach(marker => marker.remove())
      transferMarkers.current = []
      selectedPopup.current?.remove()
      selectedPopup.current = null
      vehicleMarkers.current.forEach((entry) => entry.marker.remove())
      vehicleMarkers.current = []
      if (animationFrame.current) {
        cancelAnimationFrame(animationFrame.current)
        animationFrame.current = null
      }

      const participantsWithCity = participants.filter((participant) => participant.city)

      participantsWithCity.forEach((participant, index) => {
        const city = participant.city!
        const color = PARTICIPANT_COLORS[index % PARTICIPANT_COLORS.length]
        const marker = new mapboxgl.Marker({ element: createPinMarker(color) })
          .setLngLat(city.coordinates)
          .setPopup(
            new mapboxgl.Popup({ offset: 18 }).setText(
              `Participant ${index + 1}: ${city.name}`,
            ),
          )
          .addTo(map.current)
        markers.current.push(marker)
      })

      const meetingPointValue = meetingPoint && participantsWithCity.length >= 2 ? meetingPoint : null
      const routeTarget = selectedRecommendation?.coordinates || meetingPointValue

      if (!selectedRecommendation && meetingPointValue && weatherTarget) {
        midpointMarker.current = new mapboxgl.Marker({
          element: createPulseMarker('#22d3ee'),
        })
          .setLngLat(weatherTarget)
          .addTo(map.current)
      }

      const routeSource = map.current.getSource(ROUTE_SOURCE_ID) as mapboxgl.GeoJSONSource | undefined
      const routesForParticipants =
        routeFocusParticipantId && participantsWithCity.length > 1
          ? participantsWithCity.filter((participant) => participant.id === routeFocusParticipantId)
          : participantsWithCity
      if (routeTarget) {
        const lines = routesForParticipants.map((participant, index) => ({
          coordinates: [participant.city!.coordinates, routeTarget],
          color: PARTICIPANT_COLORS[index % PARTICIPANT_COLORS.length],
        }))
        routeSource?.setData(getRouteGeoJSON(lines))
      } else {
        routeSource?.setData(getRouteGeoJSON([]))
      }

      const reachSource = map.current.getSource(REACH_SOURCE_ID) as mapboxgl.GeoJSONSource | undefined
      const overlapSource = map.current.getSource(OVERLAP_SOURCE_ID) as mapboxgl.GeoJSONSource | undefined
      reachSource?.setData(featureCollection([]))
      overlapSource?.setData(featureCollection([]))
      setReachMode(null)

      const blobSource = map.current.getSource(BLOB_SOURCE_ID) as mapboxgl.GeoJSONSource | undefined
      if (blobSource) {
        const blob = buildBlobFeature(recommendations)
        blobSource.setData(blob || featureCollection([]))
        if (blob) {
          const [minX, minY, maxX, maxY] = bbox(blob)
          map.current.fitBounds(
            [
              [minX, minY],
              [maxX, maxY],
            ],
            { padding: 100, duration: 1200, maxZoom: 6.2 },
          )
        }
      }

      if (routeTarget) {
        const now = performance.now()
        routesForParticipants.forEach((participant, index) => {
          const city = participant.city!
          const color = PARTICIPANT_COLORS[index % PARTICIPANT_COLORS.length]
          const distance = haversineDistanceKm(city.coordinates, routeTarget)
          const hours = distance / getSpeedByMode(participant.transportMode)
          const duration = clamp(hours * 1200, 3500, 14000)
          const marker = new mapboxgl.Marker({
            element: createVehicleMarker(participant.transportMode, color),
          })
            .setLngLat(city.coordinates)
            .addTo(map.current!)

          vehicleMarkers.current.push({
            marker,
            start: city.coordinates,
            end: routeTarget,
            duration,
            offset: now + index * 400,
          })
        })

        const animate = (time: number) => {
          let completed = 0
          vehicleMarkers.current.forEach((entry) => {
            const rawProgress = (time - entry.offset) / entry.duration
            const clamped = clamp(rawProgress, 0, 1)
            const eased = easeInOutQuad(clamped)
            const lng = entry.start[0] + (entry.end[0] - entry.start[0]) * eased
            const lat = entry.start[1] + (entry.end[1] - entry.start[1]) * eased
            entry.marker.setLngLat([lng, lat])
            if (clamped >= 1) {
              completed += 1
            }
          })

          if (completed < vehicleMarkers.current.length) {
            animationFrame.current = requestAnimationFrame(animate)
          } else {
            animationFrame.current = null
          }
        }

        animationFrame.current = requestAnimationFrame(animate)
      }

      if (recommendations.length > 0) {
        recommendations.forEach((poi) => {
          const color = PREFERENCE_COLORS[poi.preference] || '#22d3ee'
          const marker = new mapboxgl.Marker({ element: createPoiMarker(color) })
            .setLngLat(poi.coordinates)
            .addTo(map.current!)
          poiMarkers.current.push(marker)
        })
      }

      if (transferStops.length > 0) {
        transferStops.forEach((stop) => {
          const marker = new mapboxgl.Marker({ element: createTransferMarker() })
            .setLngLat(stop.coordinates)
            .setPopup(new mapboxgl.Popup({ offset: 12 }).setText(`Transfer: ${stop.name}`))
            .addTo(map.current!)
          transferMarkers.current.push(marker)
        })
      }

      if (selectedRecommendation) {
        const avgTimeInfo =
          typeof selectedRecommendation.avgTimeHours === 'number'
            ? `<div class="map-popup-muted">Avg travel time: ${selectedRecommendation.avgTimeHours.toFixed(
                1,
              )} h</div>`
            : ''
        const midpointInfo =
          typeof selectedRecommendation.midpointDistanceKm === 'number'
            ? `<div class="map-popup-muted">To midpoint: ${selectedRecommendation.midpointDistanceKm} km</div>`
            : ''
        const scoreInfo =
          typeof selectedRecommendation.score === 'number'
            ? `<div class="map-popup-muted">Rating: ${Math.round(
                selectedRecommendation.score * 100,
              )}</div>`
            : ''
        selectedPopup.current = new mapboxgl.Popup({ offset: 18, closeButton: true })
          .setLngLat(selectedRecommendation.coordinates)
          .setHTML(
            `<div class="map-popup-title">${selectedRecommendation.title}</div>
             <div class="map-popup-text">${
               selectedRecommendation.subtitle || 'Recommended destination'
            }</div>
             ${avgTimeInfo}${midpointInfo}${scoreInfo}`,
          )
          .addTo(map.current)

        map.current.flyTo({
          center: selectedRecommendation.coordinates,
          zoom: 9.5,
          speed: 0.8,
          curve: 1.4,
          pitch: 58,
        })
      } else if (meetingPointValue) {
        map.current.flyTo({
          center: meetingPointValue,
          zoom: 6.8,
          speed: 0.85,
          curve: 1.4,
          pitch: 55,
        })
      } else if (participantsWithCity.length === 1) {
        map.current.flyTo({
          center: participantsWithCity[0].city!.coordinates,
          zoom: 7.5,
          speed: 0.85,
          curve: 1.4,
          pitch: 50,
        })
      } else if (participantsWithCity.length > 1) {
        const bounds = new mapboxgl.LngLatBounds()
        participantsWithCity.forEach((participant) => {
          bounds.extend(participant.city!.coordinates)
        })
        map.current.fitBounds(bounds, {
          padding: { top: 120, bottom: 120, left: 120, right: 120 },
          maxZoom: 6.8,
          duration: 1400,
        })
        map.current.easeTo({ pitch: 50, duration: 1200 })
      }
    }

    if (mapLoaded.current) {
      updateMap()
    } else {
      map.current.once('load', updateMap)
    }
  }, [
    participants,
    recommendations,
    selectedRecommendation,
    weather,
    weatherLoading,
    weatherTarget,
    meetingPoint,
  ])

  return (
    <div className="map-component-wrapper">
      <div ref={mapContainer} className="map-component" />
      {mapError && (
        <div className="map-overlay">
          <span className="map-overlay-title">Map unavailable</span>
          <span className="map-overlay-subtitle">{mapError}</span>
        </div>
      )}
      {!mapError && !mapReady && (
        <div className="map-overlay">
          <span className="map-overlay-title">Loading map</span>
          <span className="map-overlay-subtitle">Fetching tiles and style…</span>
        </div>
      )}
      {!mapError && mapReady && (
        <div className="map-overlay">
          <span className="map-overlay-title">3D mode active</span>
          <span className="map-overlay-subtitle">Rotate the map to change the view</span>
        </div>
      )}
      <div className="map-legend">
        <div className="map-legend-title">Participants & routes</div>
        {reachMode && (
          <div className="map-legend-subtitle">
            Reachability: {reachMode === 'car' ? 'Car' : reachMode === 'train' ? 'Train' : 'Flight'}
          </div>
        )}
        {legendParticipants.length === 0 ? (
          <div className="map-legend-empty">Add participants with cities</div>
        ) : (
          <>
            {legendParticipants.map((participant, index) => (
              <div key={participant.id} className="map-legend-item">
                <span
                  className="map-legend-color"
                  style={{ background: PARTICIPANT_COLORS[index % PARTICIPANT_COLORS.length] }}
                />
                <span className="map-legend-text">{participant.city?.name}</span>
              </div>
            ))}
            {legendParticipants.length > 1 && (
              <div className="map-legend-item">
                <span className="map-legend-color" style={{ background: '#22d3ee' }} />
                <span className="map-legend-text">Overlap area</span>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}