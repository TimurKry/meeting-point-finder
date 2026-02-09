/**
 * Haupt-App: Wizard (Schritt 1 = Eingabe, Schritt 3 = Ergebnisse/Details), Teilnehmer, Empfehlungen, Karte, Wetter, Transport.
 */
import { Component, useEffect, useMemo, useState } from 'react'
import MapComponent from './components/MapComponent'
import CityInputForm from './components/CityInputForm.tsx'
import RecommendationsPanel from './components/RecommendationsPanel.tsx'
import {
  City,
  Participant,
  PoiRecommendation,
  TravelDateRange,
  TravelPreference,
  TripMode,
  WeatherInfo,
  TransportAvailability,
} from './types'
import {
  buildMeetingRecommendationsForCities,
  buildParticipantCandidates,
  getMeetingRecommendations,
  getSoloRecommendations,
} from './services/recommendationsV3'
import { fetchWeather } from './services/weather'
import { AiRankStatus, rankWithAi } from './services/aiRanking'
import { fetchTransportOptions } from './services/transport'
import { fetchRome2RioOverview } from './services/rome2rio'
import { searchPoiRecommendations, geocodeCity } from './services/geocoding'
import './App.css'

const buildDefaultDates = (): TravelDateRange => {
  const today = new Date()
  const dateFrom = new Date(today)
  dateFrom.setDate(today.getDate() + 14)
  const dateTo = new Date(today)
  dateTo.setDate(today.getDate() + 30)
  return {
    dateFrom: dateFrom.toISOString().slice(0, 10),
    dateTo: dateTo.toISOString().slice(0, 10),
  }
}

class ErrorBoundary extends Component<{ children: React.ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="error-boundary">
          <div className="error-boundary-title">UI Error</div>
          <div className="error-boundary-text">{this.state.error.message}</div>
        </div>
      )
    }
    return this.props.children
  }
}

function App() {
  const [mode, setMode] = useState<TripMode>('together')
  const [step, setStep] = useState<1 | 3>(1)
  const [resultsView, setResultsView] = useState<'results' | 'details'>('results')
  const [participants, setParticipants] = useState<Participant[]>([
    {
      id: 'participant-1',
      name: 'Participant 1',
      city: null,
      maxTravelHours: 6,
      transportMode: 'train',
    },
    {
      id: 'participant-2',
      name: 'Participant 2',
      city: null,
      maxTravelHours: 6,
      transportMode: 'train',
    },
  ])
  const [commonPreferences, setCommonPreferences] = useState<TravelPreference[]>([])
  const [recommendations, setRecommendations] = useState<PoiRecommendation[]>([])
  const [loadingRecommendations, setLoadingRecommendations] = useState(false)
  const [recommendationError, setRecommendationError] = useState<string | null>(null)
  const [selectedRecommendation, setSelectedRecommendation] = useState<PoiRecommendation | null>(null)
  const [aiStatus, setAiStatus] = useState<AiRankStatus>({ available: false, reason: 'AI not configured' })
  const [perParticipantCities, setPerParticipantCities] = useState<
    Array<{ participantId: string; cities: City[] }>
  >([])
  const [mapStatus, setMapStatus] = useState<{ state: 'loading' | 'ready' | 'error'; message?: string }>({
    state: 'loading',
  })
  const [weather, setWeather] = useState<WeatherInfo | null>(null)
  const [weatherLoading, setWeatherLoading] = useState(false)
  const [weatherError, setWeatherError] = useState<string | null>(null)
  const [travelDates, setTravelDates] = useState<TravelDateRange>(buildDefaultDates())
  const [activeParticipantId, setActiveParticipantId] = useState<string | null>(null)
  const [editingParticipantId, setEditingParticipantId] = useState<string | null>(null)
  const [nameDrafts, setNameDrafts] = useState<Record<string, string>>({})
  const [poiHighlights, setPoiHighlights] = useState<PoiRecommendation[]>([])
  const [poiLoading, setPoiLoading] = useState(false)
  const [poiError, setPoiError] = useState<string | null>(null)
  const [transportInfo, setTransportInfo] = useState<TransportAvailability | null>(null)
  const [transportLoading, setTransportLoading] = useState(false)
  const [transportError, setTransportError] = useState<string | null>(null)
  const [routeOverviewLoading, setRouteOverviewLoading] = useState(false)
  const [routeOverviewError, setRouteOverviewError] = useState<string | null>(null)
  const [transferStops, setTransferStops] = useState<Array<{ name: string; coordinates: [number, number] }>>([])
  const [citySummary, setCitySummary] = useState<string | null>(null)
  const [citySummaryLoading, setCitySummaryLoading] = useState(false)
  const [citySummaryError, setCitySummaryError] = useState<string | null>(null)

  useEffect(() => {
    if (mode !== 'solo') return
    setParticipants((prev) => (prev.length > 1 ? [prev[0]] : prev))
  }, [mode])

  const meetingPoint = useMemo<[number, number] | null>(() => {
    const cities = participants.map((p) => p.city).filter(Boolean)
    if (cities.length < 2) return null
    const total = cities.reduce(
      (acc, city) => {
        acc[0] += city!.coordinates[0]
        acc[1] += city!.coordinates[1]
        return acc
      },
      [0, 0],
    )
    return [total[0] / cities.length, total[1] / cities.length]
  }, [participants])

  const weatherTarget = useMemo<[number, number] | null>(() => {
    if (selectedRecommendation) {
      return selectedRecommendation.coordinates
    }
    return meetingPoint
  }, [selectedRecommendation, meetingPoint])

  const hasEnoughParticipants = useMemo(() => {
    const count = participants.filter((participant) => participant.city).length
    return mode === 'solo' ? count >= 1 : count >= 2
  }, [participants, mode])

  const participantsWithCity = useMemo(
    () => participants.filter((participant) => participant.city),
    [participants],
  )

  const activeParticipant = useMemo(
    () => participantsWithCity.find((participant) => participant.id === activeParticipantId) || null,
    [participantsWithCity, activeParticipantId],
  )

  const participantLabels = useMemo(() => {
    return participants
      .filter((participant) => participant.city)
      .map((participant) => participant.city?.name ?? '')
      .filter(Boolean)
      .join(' · ')
  }, [participants])

  // Важно: при смене участников/режима пересчитываем рекомендации — solo: один участник + getSoloRecommendations; together: пересечение списков + buildMeetingRecommendationsForCities + AI-Ranking
  useEffect(() => {
    const fetchRecommendations = async () => {
      if (!hasEnoughParticipants) {
        setRecommendations([])
        setRecommendationError(null)
        setPerParticipantCities([])
        return
      }

      setLoadingRecommendations(true)
      setRecommendationError(null)

      try {
        if (mode === 'solo') {
          const origin = participants.find((item) => item.city)?.city
          if (!origin) {
            setRecommendations([])
            setPerParticipantCities([])
            return
          }
          const maxHours = participants[0]?.maxTravelHours || 6
          const result = getSoloRecommendations(origin, maxHours)
          const aiRanked = await rankWithAi(mode, participants, result.recommendations, [])
          setRecommendations(aiRanked.ranked)
          setSelectedRecommendation(aiRanked.ranked[0] || null)
          setAiStatus(aiRanked.status)
          setPerParticipantCities([])
        } else {
          const result = await getMeetingRecommendations(participants)
          setPerParticipantCities(result.perParticipantCities)

          const rankedCitySets: City[][] = []
          for (const entry of result.perParticipantCities) {
            const participant = participants.find((item) => item.id === entry.participantId)
            if (!participant || !participant.city) continue
            const candidates = buildParticipantCandidates(participant.city, entry.cities)
            const aiRanked = await rankWithAi('solo', [participant], candidates, [])
            setAiStatus(aiRanked.status)
            rankedCitySets.push(
              aiRanked.ranked.slice(0, 25).map((item) => ({
                name: item.title,
                coordinates: item.coordinates,
                country: item.subtitle,
              })),
            )
          }

          const allCities = result.perParticipantCities.map((entry) => entry.cities)
          const baseSets = rankedCitySets.length > 0 ? rankedCitySets : allCities

          const commonMap = new Map<string, City>()
          baseSets[0]?.forEach((city) => commonMap.set(city.name.toLowerCase(), city))
          for (let i = 1; i < baseSets.length; i += 1) {
            const nextSet = new Map(baseSets[i].map((city) => [city.name.toLowerCase(), city]))
            for (const key of Array.from(commonMap.keys())) {
              if (!nextSet.has(key)) {
                commonMap.delete(key)
              }
            }
          }

          const commonCities = Array.from(commonMap.values())
          const recommendations = await buildMeetingRecommendationsForCities(commonCities, participants)
          const finalRanked = await rankWithAi(mode, participants, recommendations, [])
          setRecommendations(finalRanked.ranked.slice(0, 8))
          setAiStatus(finalRanked.status)
        }
      } catch (error) {
        console.error('Recommendations error:', error)
        setRecommendationError('Failed to load recommendations. Please try again.')
        setRecommendations([])
        setAiStatus({ available: false, reason: 'AI error' })
        setPerParticipantCities([])
      } finally {
        setLoadingRecommendations(false)
      }
    }

    fetchRecommendations()
  }, [participants, mode, hasEnoughParticipants])

  useEffect(() => {
    if (recommendations.length === 0) {
      setSelectedRecommendation(null)
      return
    }

    setSelectedRecommendation((prev) => {
      if (!prev) return recommendations[0]
      const exists = recommendations.find((item) => item.id === prev.id)
      return exists || recommendations[0]
    })
  }, [recommendations])

  useEffect(() => {
    if (resultsView !== 'details') return
    if (participantsWithCity.length === 0) {
      setActiveParticipantId(null)
      return
    }
    if (!activeParticipantId || !participantsWithCity.some((p) => p.id === activeParticipantId)) {
      setActiveParticipantId(participantsWithCity[0].id)
    }
  }, [resultsView, participantsWithCity, activeParticipantId])

  const buildPoiPreferences = (category?: string): TravelPreference[] => {
    if (commonPreferences.length > 0) return commonPreferences
    const value = (category || '').toLowerCase()
    if (value.includes('culture')) return ['culture', 'city']
    if (value.includes('food')) return ['food', 'city']
    if (value.includes('nightlife')) return ['nightlife', 'city']
    if (value.includes('nature')) return ['nature', 'mountains']
    if (value.includes('mountains')) return ['mountains', 'nature']
    if (value.includes('sea') || value.includes('beach')) return ['beach', 'nature']
    return ['city', 'culture', 'food']
  }

  useEffect(() => {
    if (resultsView !== 'details' || !selectedRecommendation) {
      setPoiHighlights([])
      setPoiError(null)
      setCitySummary(null)
      setCitySummaryError(null)
      setTransferStops([])
      return
    }

    const loadSummary = async () => {
      setCitySummaryLoading(true)
      setCitySummaryError(null)
      try {
        const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
          selectedRecommendation.title,
        )}`
        const response = await fetch(url)
        if (!response.ok) {
          throw new Error('Wikipedia request failed')
        }
        const data = await response.json()
        setCitySummary(data?.extract || null)
      } catch (error) {
        console.warn('City summary error:', error)
        setCitySummary(null)
        setCitySummaryError('Summary not available.')
      } finally {
        setCitySummaryLoading(false)
      }
    }

    const loadHighlights = async () => {
      setPoiLoading(true)
      setPoiError(null)
      try {
        const prefs = buildPoiPreferences(selectedRecommendation.category)
        const results = await searchPoiRecommendations(prefs, selectedRecommendation.coordinates, 3)
        setPoiHighlights(results)
      } catch (error) {
        console.warn('POI error:', error)
        setPoiHighlights([])
        setPoiError('Highlights not available.')
      } finally {
        setPoiLoading(false)
      }
    }

    loadSummary()
    loadHighlights()
  }, [resultsView, selectedRecommendation, commonPreferences])

  useEffect(() => {
    if (resultsView !== 'details' || !selectedRecommendation || !activeParticipant) {
      setTransportInfo(null)
      setTransportError(null)
      setRouteOverviewError(null)
      setTransferStops([])
      return
    }

    const loadTransport = async () => {
      setTransportLoading(true)
      setTransportError(null)
      try {
        const results = await fetchTransportOptions(
          [activeParticipant],
          {
            name: selectedRecommendation.title,
            country: selectedRecommendation.subtitle || '',
            coordinates: selectedRecommendation.coordinates,
          },
          travelDates,
        )
        setTransportInfo(results[0] || null)
      } catch (error) {
        console.warn('Transport error:', error)
        setTransportInfo(null)
        setTransportError('Transport options not available.')
      } finally {
        setTransportLoading(false)
      }
    }

    const loadRouteOverview = async () => {
      setRouteOverviewLoading(true)
      setRouteOverviewError(null)
      try {
        const overview = await fetchRome2RioOverview(
          activeParticipant.city?.name || '',
          selectedRecommendation.title,
        )
        const routesWithTime = overview.routes.filter(
          (route) => typeof route.durationHours === 'number',
        )
        const fastest = routesWithTime.reduce((best, item) =>
          (item.durationHours || Infinity) < (best.durationHours || Infinity) ? item : best,
        )
        if (fastest?.label) {
          const viaMatch = fastest.label.match(/via\s+(.+)/i)
          if (viaMatch?.[1]) {
            const viaNames = viaMatch[1].split(/,| and /i).map((name) => name.trim()).filter(Boolean)
            const stops: Array<{ name: string; coordinates: [number, number] }> = []
            for (const name of viaNames.slice(0, 2)) {
              const geo = await geocodeCity(name)
              if (geo) {
                stops.push({ name: geo.name, coordinates: geo.coordinates })
              }
            }
            setTransferStops(stops)
          } else {
            setTransferStops([])
          }
        } else {
          setTransferStops([])
        }
      } catch (error) {
        console.warn('Route overview error:', error)
        setTransferStops([])
        setRouteOverviewError('Route details not available.')
      } finally {
        setRouteOverviewLoading(false)
      }
    }

    loadTransport()
    loadRouteOverview()
  }, [resultsView, selectedRecommendation, activeParticipant, travelDates])

  const rome2RioStatus = useMemo(() => {
    if (recommendations.length === 0) return 'unknown'
    const hasRome2Rio = recommendations.some((item) =>
      item.travelByParticipant?.some((travel) => travel.source === 'rome2rio'),
    )
    return hasRome2Rio ? 'ok' : 'fallback'
  }, [recommendations])

  const comparisonStatus = useMemo(() => {
    if (perParticipantCities.length === 0) return 'Lists: n/a'
    const counts = perParticipantCities.map((entry, index) => `P${index + 1} ${entry.cities.length}`)
    const commonMap = new Map<string, boolean>()
    perParticipantCities[0]?.cities.forEach((city) => commonMap.set(city.name.toLowerCase(), true))
    for (let i = 1; i < perParticipantCities.length; i += 1) {
      const nextSet = new Set(perParticipantCities[i].cities.map((city) => city.name.toLowerCase()))
      for (const key of Array.from(commonMap.keys())) {
        if (!nextSet.has(key)) {
          commonMap.delete(key)
        }
      }
    }
    return `Lists: ${counts.join(', ')} · Common ${commonMap.size}`
  }, [perParticipantCities])

  useEffect(() => {
    const loadWeather = async () => {
      if (!weatherTarget) {
        setWeather(null)
        setWeatherError(null)
        return
      }

      setWeatherLoading(true)
      setWeatherError(null)

      try {
        const [lon, lat] = weatherTarget
        const data = await fetchWeather(lat, lon)
        setWeather(data)
      } catch (error) {
        console.error('Weather error:', error)
        setWeatherError('Failed to load weather data.')
        setWeather(null)
      } finally {
        setWeatherLoading(false)
      }
    }

    loadWeather()
  }, [weatherTarget])

  const updateParticipant = (id: string, patch: Partial<Participant>) => {
    setParticipants((prev) =>
      prev.map((participant) => (participant.id === id ? { ...participant, ...patch } : participant)),
    )
  }

  const addParticipant = () => {
    if (mode === 'solo') return
    setParticipants((prev) => [
      ...prev,
      {
        id: `participant-${prev.length + 1}`,
        name: `Participant ${prev.length + 1}`,
        city: null,
        maxTravelHours: 6,
        transportMode: 'train',
      },
    ])
  }

  const removeParticipant = (id: string) => {
    setParticipants((prev) => prev.filter((participant) => participant.id !== id))
  }

  const handleSearch = () => {
    if (!hasEnoughParticipants) return
    setStep(3)
    setResultsView('results')
  }

  const beginEditName = (participant: Participant, index: number) => {
    const fallback = participant.name || `Participant ${index + 1}`
    setEditingParticipantId(participant.id)
    setNameDrafts((prev) => ({ ...prev, [participant.id]: prev[participant.id] || fallback }))
  }

  const saveParticipantName = (participantId: string, fallbackLabel: string) => {
    const nextName = (nameDrafts[participantId] || '').trim() || fallbackLabel
    updateParticipant(participantId, { name: nextName })
    setEditingParticipantId(null)
    setNameDrafts((prev) => ({ ...prev, [participantId]: '' }))
  }

  return (
    <div className="app">
      <ErrorBoundary>
        <div className="wizard">
        {step === 1 && (
          <div className="wizard-card">
            <div className="wizard-header">
              <div className="brand-mark">T2G</div>
              <div>
                <h1>Trip2Gether</h1>
                <p>Plan your trip in minutes</p>
              </div>
            </div>
            <CityInputForm
              mode={mode}
              onModeChange={(nextMode) => setMode(nextMode)}
              participants={participants}
              onParticipantUpdate={updateParticipant}
              onParticipantAdd={addParticipant}
              onParticipantRemove={removeParticipant}
              commonPreferences={commonPreferences}
              onCommonPreferencesChange={setCommonPreferences}
              travelDates={travelDates}
              onTravelDatesChange={setTravelDates}
              canSearch={hasEnoughParticipants}
              onSearch={handleSearch}
              showChat={false}
              showFilters={false}
              showDates={false}
              showTimeLimits={false}
              showSearchButton
            />
            <div className="planet-hero">
              <div className="planet-glow" />
              <div className="planet-orbit">
                <span className="plane-icon">✈</span>
              </div>
              <div className="planet-core" />
            </div>
          </div>
        )}

        {step === 3 && resultsView === 'results' && (
          <div className="results-layout">
            <div className="results-header">
              <button type="button" className="ghost-button" onClick={() => setStep(1)}>
                Edit inputs
              </button>
              <h2>Results</h2>
            </div>
            <div className="results-bar">
              <div className="results-bar__title">
                {mode === 'solo' ? 'Solo trip' : 'Together trip'}
              </div>
              <div className="results-bar__cities">
                {participantLabels || 'Add your cities to start'}
              </div>
            </div>
            <div className="map-container">
              <MapComponent
                participants={participants}
                recommendations={recommendations}
                selectedRecommendation={selectedRecommendation}
                onStatusChange={setMapStatus}
                weather={weather}
                weatherLoading={weatherLoading}
                weatherTarget={weatherTarget}
                meetingPoint={meetingPoint}
                routeFocusParticipantId={null}
              />
              {mapStatus.state !== 'ready' && (
                <div className="map-status-overlay">
                  <div className="map-status-title">Map status</div>
                  <div className="map-status-text">
                    {mapStatus.state}
                    {mapStatus.message ? ` — ${mapStatus.message}` : ''}
                  </div>
                </div>
              )}
            </div>
            <div className="results-status">
              <div className="status-item">
                AI: {aiStatus.available ? 'ok' : `off${aiStatus.reason ? ` (${aiStatus.reason})` : ''}`}
              </div>
              <div className="status-item">Rome2Rio: {rome2RioStatus}</div>
              <div className="status-item">{comparisonStatus}</div>
              <div className="status-item">
                Map: {mapStatus.state}
                {mapStatus.message ? ` (${mapStatus.message})` : ''}
              </div>
            </div>
            <RecommendationsPanel
              mode={mode}
              recommendations={recommendations}
              recommendationsLoading={loadingRecommendations}
              recommendationsError={recommendationError}
              selectedRecommendationId={selectedRecommendation?.id || null}
              onRecommendationSelect={setSelectedRecommendation}
              onConfirmMeeting={() => setResultsView('details')}
              canConfirmMeeting={Boolean(selectedRecommendation) && hasEnoughParticipants}
              participants={participants}
              weather={weather}
              weatherLoading={weatherLoading}
              weatherError={weatherError}
              hasEnoughParticipants={hasEnoughParticipants}
            />
          </div>
        )}

        {step === 3 && resultsView === 'details' && selectedRecommendation && (
          <div className="details-layout">
            <div className="details-header">
              <button type="button" className="ghost-button" onClick={() => setResultsView('results')}>
                Back to results
              </button>
              <div>
                <h2>{selectedRecommendation.title}</h2>
                <p>{selectedRecommendation.subtitle || 'Meeting city'}</p>
              </div>
            </div>

            <div className="details-toolbar">
              <div className="participant-tabs">
                {participantsWithCity.map((participant, index) => {
                  const displayName = participant.name || `Participant ${index + 1}`
                  const isActive = participant.id === activeParticipantId
                  const isEditing = participant.id === editingParticipantId
                  return (
                    <div key={participant.id} className={`participant-tab ${isActive ? 'active' : ''}`}>
                      {isEditing ? (
                        <div className="participant-edit">
                          <input
                            value={nameDrafts[participant.id] ?? displayName}
                            onChange={(e) =>
                              setNameDrafts((prev) => ({ ...prev, [participant.id]: e.target.value }))
                            }
                            placeholder={displayName}
                            autoFocus
                            onKeyDown={(event) => {
                              event.stopPropagation()
                              if (event.key === 'Enter') {
                                saveParticipantName(participant.id, displayName)
                              }
                            }}
                            onClick={(event) => event.stopPropagation()}
                          />
                          <button
                            type="button"
                            onClick={() => saveParticipantName(participant.id, displayName)}
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="participant-tab-main"
                            onClick={() => setActiveParticipantId(participant.id)}
                          >
                            <span>{displayName}</span>
                            <span className="participant-tab-city">{participant.city?.name}</span>
                          </button>
                          <button
                            type="button"
                            className="participant-edit-btn"
                            onClick={() => beginEditName(participant, index)}
                          >
                            ✎
                          </button>
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="details-grid">
              <div className="details-card details-map">
                <div className="map-container">
                  <MapComponent
                    participants={participants}
                    recommendations={[selectedRecommendation]}
                    selectedRecommendation={selectedRecommendation}
                    onStatusChange={setMapStatus}
                    weather={weather}
                    weatherLoading={weatherLoading}
                    weatherTarget={weatherTarget}
                    meetingPoint={meetingPoint}
                    routeFocusParticipantId={activeParticipantId}
                    transferStops={transferStops}
                  />
                  {mapStatus.state !== 'ready' && (
                    <div className="map-status-overlay">
                      <div className="map-status-title">Map status</div>
                      <div className="map-status-text">
                        {mapStatus.state}
                        {mapStatus.message ? ` — ${mapStatus.message}` : ''}
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <div className="details-side">
                <div className="details-card details-city">
                  <h3>Meeting city</h3>
                  <div className="details-city-name">{selectedRecommendation.title}</div>
                  <div className="details-city-meta">
                    <span>{selectedRecommendation.subtitle || 'Meeting city'}</span>
                    <span>Top interest: {selectedRecommendation.category || 'City'}</span>
                    <span>Avg travel time: {selectedRecommendation.avgTimeHours ?? 'n/a'} h</span>
                  </div>
                  <div className="details-city-summary">
                    {citySummaryLoading ? (
                      <span>Loading city summary...</span>
                    ) : citySummaryError ? (
                      <span>{citySummaryError}</span>
                    ) : (
                      <span>{citySummary || 'No summary available.'}</span>
                    )}
                  </div>
                </div>
                <div className="details-card details-places">
                  <h3>Highlights</h3>
                  {poiLoading ? (
                    <p>Loading highlights...</p>
                  ) : poiError ? (
                    <p>{poiError}</p>
                  ) : poiHighlights.length === 0 ? (
                    <p>No highlights found.</p>
                  ) : (
                    <ul className="details-highlight-list">
                      {poiHighlights.map((poi) => (
                        <li key={poi.id}>
                          <strong>{poi.title}</strong>
                          <span>{poi.subtitle || poi.category}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              <div className="details-card details-full">
                <h3>Tickets & routes</h3>
                {transportLoading ? (
                  <p>Loading transport options...</p>
                ) : transportError ? (
                  <p>{transportError}</p>
                ) : transportInfo ? (
                  <div className="details-transport-list">
                    {transportInfo.options.map((option) => (
                      <div key={option.id} className="details-transport-row">
                        <div>
                          <div className="details-transport-label">{option.mode}</div>
                          <div className="details-transport-meta">
                            {option.durationHours ? `${option.durationHours} h` : 'n/a'}
                            {option.price
                              ? ` · ~${option.price} ${option.currency || 'EUR'}`
                              : ''}
                          </div>
                        </div>
                        {option.bookingLink ? (
                          <a href={option.bookingLink.url} target="_blank" rel="noreferrer">
                            {option.bookingLink.label}
                          </a>
                        ) : (
                          <span>—</span>
                        )}
                      </div>
                    ))}
                    {transportInfo.overview?.routes?.length ? (
                      <div className="details-overview">
                        <div className="details-overview-title">Rome2Rio overview</div>
                        {transportInfo.overview.routes.map((route, idx) => (
                          <div key={`${route.label}-${idx}`} className="details-overview-row">
                            <span>
                              {route.label}
                              {route.isFastest ? ' (fastest)' : ''}
                            </span>
                            <span>
                              {route.durationHours ? `${route.durationHours} h` : 'n/a'}
                              {route.price ? ` · ${route.price} ${route.currency || ''}` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <p>No transport options yet.</p>
                )}
              </div>
              <div className="details-card details-full">
                <h3>Transfers</h3>
                {routeOverviewLoading ? (
                  <p>Loading route details...</p>
                ) : routeOverviewError ? (
                  <p>{routeOverviewError}</p>
                ) : transferStops.length === 0 ? (
                  <p>No transfer cities detected for the fastest route.</p>
                ) : (
                  <ul className="details-transfer-list">
                    {transferStops.map((stop) => (
                      <li key={stop.name}>{stop.name}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
        </div>
      </ErrorBoundary>
    </div>
  )
}

export default App