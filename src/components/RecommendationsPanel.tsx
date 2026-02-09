import { useEffect, useMemo, useState } from 'react'
import { Participant, PoiRecommendation, TripMode, WeatherInfo } from '../types'
import './RecommendationsPanel.css'

interface RecommendationsPanelProps {
  mode?: TripMode
  recommendations: PoiRecommendation[]
  recommendationsLoading: boolean
  recommendationsError: string | null
  selectedRecommendationId: string | null
  onRecommendationSelect: (recommendation: PoiRecommendation) => void
  onConfirmMeeting: () => void
  canConfirmMeeting: boolean
  participants: Participant[]
  weather: WeatherInfo | null
  weatherLoading: boolean
  weatherError: string | null
  hasEnoughParticipants: boolean
}

const WIKI_LANGS = ['ru', 'en']

export default function RecommendationsPanel({
  mode = 'together',
  recommendations,
  recommendationsLoading,
  recommendationsError,
  selectedRecommendationId,
  onRecommendationSelect,
  onConfirmMeeting,
  canConfirmMeeting,
  participants,
  weather,
  weatherLoading,
  weatherError,
  hasEnoughParticipants,
}: RecommendationsPanelProps) {
  const [imageMap, setImageMap] = useState<Record<string, string>>({})
  const fallbackImage = useMemo(
    () => (city: string) =>
      `https://source.unsplash.com/featured/400x300/?${encodeURIComponent(city)}`,
    [],
  )
  const participantIndex = useMemo(() => {
    const map = new Map<string, number>()
    participants.forEach((participant, idx) => map.set(participant.id, idx))
    return map
  }, [participants])

  const pickFastestTravel = (item: PoiRecommendation) => {
    const list = item.travelByParticipant || []
    if (list.length === 0) return null
    return list.reduce((best, current) => (current.timeHours < best.timeHours ? current : best))
  }

  useEffect(() => {
    const cityNames = recommendations.slice(0, 8).map((item) => item.title)
    const missing = cityNames.filter((name) => !imageMap[name])
    if (missing.length === 0) return

    const loadImages = async () => {
      const nextMap: Record<string, string> = {}
      for (const city of missing) {
        let found: string | null = null
        for (const lang of WIKI_LANGS) {
          try {
            const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
              city,
            )}`
            const response = await fetch(url)
            if (!response.ok) continue
            const data = await response.json()
            const imageUrl = data?.thumbnail?.source || data?.originalimage?.source
            if (imageUrl) {
              found = imageUrl
              break
            }
          } catch {
            // Fehler bei dieser Sprache ignorieren und nächste Versuchen (Wikipedia-Thumbnail)
          }
        }
        nextMap[city] = found || fallbackImage(city)
      }

      setImageMap((prev) => ({ ...prev, ...nextMap }))
    }

    loadImages()
  }, [recommendations, imageMap, fallbackImage])

  return (
    <div className="recommendations-panel">
      <div className="recommendations-header">
        <div>
          <h2>{mode === 'solo' ? 'Where to go' : 'Best meeting cities'}</h2>
          <p>
            {mode === 'solo'
              ? 'Selection is based on travel time.'
              : 'Selection is based on common reachable cities.'}
          </p>
        </div>
        <div className="weather-inline">
          <span className="weather-label">Weather</span>
          {!hasEnoughParticipants ? (
            <span>Select 2+ cities</span>
          ) : weatherLoading ? (
            <span>Loading...</span>
          ) : weatherError ? (
            <span>{weatherError}</span>
          ) : weather ? (
            <span>
              {weather.description} · {weather.temperature}°C
            </span>
          ) : (
            <span>No data</span>
          )}
        </div>
      </div>
      {!hasEnoughParticipants ? (
        <div className="recommendations-empty">
          {mode === 'solo' ? 'Select an origin city.' : 'At least two participants are required.'}
        </div>
      ) : recommendationsLoading ? (
        <div className="recommendations-empty">Finding the best cities...</div>
      ) : recommendationsError ? (
        <div className="recommendations-empty">{recommendationsError}</div>
      ) : recommendations.length === 0 ? (
        <div className="recommendations-empty">No suitable cities found.</div>
      ) : (
        <>
          <div className="recommendations-grid">
            {recommendations.slice(0, 8).map((item) => {
              const fastestTravel = pickFastestTravel(item)
              const fastestParticipantId = fastestTravel?.participantId
              const isExpanded = selectedRecommendationId === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`recommendation-card ${isExpanded ? 'active expanded' : ''}`}
                  onClick={() => onRecommendationSelect(item)}
                >
                  <div
                    className="recommendation-image"
                    style={{
                      backgroundImage: `url("${
                        imageMap[item.title] || fallbackImage(item.title)
                      }")`,
                    }}
                  >
                    <div className="recommendation-image-overlay" />
                  </div>
                  <div className="recommendation-body">
                    <div className="recommendation-title-row">
                      <span className="recommendation-title">{item.title}</span>
                    </div>
                    <div className="recommendation-details">
                      <span>{item.subtitle || 'Meeting city'}</span>
                      <span>Top interest: {item.category || 'City'}</span>
                      <span>
                        Rome2Rio:{' '}
                        {item.travelByParticipant?.some((travel) => travel.source === 'rome2rio')
                          ? 'ok'
                          : 'fallback'}
                      </span>
                      {item.travelByParticipant?.map((travel) => (
                        <span key={`${item.id}-${travel.participantId}`}>
                          Participant {(participantIndex.get(travel.participantId) ?? 0) + 1}:{' '}
                          {travel.timeHours} h · {travel.mode}
                          {fastestParticipantId === travel.participantId ? ' (fastest)' : ''}
                        </span>
                      ))}
                    </div>
                    {isExpanded ? (
                      <div className="recommendation-expanded">
                        <div className="recommendation-expanded-title">City snapshot</div>
                        <div>
                          Average travel time: {item.avgTimeHours ?? 'n/a'} h · Balance:{' '}
                          {item.imbalanceHours ?? 'n/a'} h
                        </div>
                        <div>
                          Fastest option:{' '}
                          {fastestTravel
                            ? `${fastestTravel.mode} · ${fastestTravel.timeHours} h`
                            : 'n/a'}
                        </div>
                        <div>Participants: {item.travelByParticipant?.length ?? 0}</div>
                      </div>
                    ) : null}
                  </div>
                </button>
              )
            })}
          </div>
          <div className="recommendations-cta">
            <button type="button" onClick={onConfirmMeeting} disabled={!canConfirmMeeting}>
              Choose meeting point
            </button>
          </div>
        </>
      )}
    </div>
  )
}
