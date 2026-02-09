import { useEffect, useMemo, useRef, useState } from 'react'
import { City, Participant, TravelDateRange, TravelPreference, TripMode } from '../types'
import { geocodeCity, searchCitySuggestions } from '../services/geocoding'
import './CityInputForm.css'

interface CityInputFormProps {
  mode: TripMode
  onModeChange: (mode: TripMode) => void
  participants: Participant[]
  onParticipantUpdate: (id: string, patch: Partial<Participant>) => void
  onParticipantAdd: () => void
  onParticipantRemove: (id: string) => void
  commonPreferences: TravelPreference[]
  onCommonPreferencesChange: (preferences: TravelPreference[]) => void
  travelDates: TravelDateRange
  onTravelDatesChange: (range: TravelDateRange) => void
  canSearch: boolean
  onSearch: () => void
  showModePicker?: boolean
  showChat?: boolean
  showFilters?: boolean
  showDates?: boolean
  showSearchButton?: boolean
  showTimeLimits?: boolean
}

const TRAVEL_PREFERENCES: { value: TravelPreference; label: string; emoji: string }[] = [
  { value: 'beach', label: 'Beach', emoji: '🏖️' },
  { value: 'mountains', label: 'Mountains', emoji: '⛰️' },
  { value: 'city', label: 'City', emoji: '🏙️' },
  { value: 'nature', label: 'Nature', emoji: '🌲' },
  { value: 'culture', label: 'Culture', emoji: '🎭' },
  { value: 'nightlife', label: 'Nightlife', emoji: '🌃' },
  { value: 'food', label: 'Food', emoji: '🍽️' },
  { value: 'shopping', label: 'Shopping', emoji: '🛍️' },
]

export default function CityInputForm({
  mode,
  onModeChange,
  participants,
  onParticipantUpdate,
  onParticipantAdd,
  onParticipantRemove,
  commonPreferences,
  onCommonPreferencesChange,
  travelDates,
  onTravelDatesChange,
  canSearch,
  onSearch,
  showModePicker = true,
  showChat = true,
  showFilters = true,
  showDates = true,
  showSearchButton = true,
  showTimeLimits = true,
}: CityInputFormProps) {
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const [suggestions, setSuggestions] = useState<Record<string, City[]>>({})
  const [loading, setLoading] = useState<Record<string, boolean>>({})
  const [errors, setErrors] = useState<Record<string, string | null>>({})
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [modeChosen, setModeChosen] = useState(false)
  const [chatQuery, setChatQuery] = useState('')
  const debounceTimers = useRef<Record<string, number>>({})

  useEffect(() => {
    setInputs((prev) => {
      const next = { ...prev }
      participants.forEach((participant) => {
        if (next[participant.id] === undefined) {
          next[participant.id] = ''
        }
      })
      return next
    })

    setSuggestions((prev) => {
      const next = { ...prev }
      participants.forEach((participant) => {
        if (!next[participant.id]) {
          next[participant.id] = []
        }
      })
      return next
    })

    setErrors((prev) => {
      const next = { ...prev }
      participants.forEach((participant) => {
        if (next[participant.id] === undefined) {
          next[participant.id] = null
        }
      })
      return next
    })
  }, [participants])

  useEffect(() => {
    participants.forEach((participant) => {
      const value = inputs[participant.id]?.trim() || ''

      if (debounceTimers.current[participant.id]) {
        window.clearTimeout(debounceTimers.current[participant.id])
      }

      if (!value) {
        setSuggestions((prev) => ({ ...prev, [participant.id]: [] }))
        return
      }

      debounceTimers.current[participant.id] = window.setTimeout(async () => {
        const data = await searchCitySuggestions(value)
        setSuggestions((prev) => ({ ...prev, [participant.id]: data }))
      }, 320)
    })

    return () => {
      Object.values(debounceTimers.current).forEach((timer) => window.clearTimeout(timer))
    }
  }, [participants, inputs])

  const handleCitySearch = async (participantId: string) => {
    const query = inputs[participantId]?.trim()
    if (!query) return

    setLoading((prev) => ({ ...prev, [participantId]: true }))
    setErrors((prev) => ({ ...prev, [participantId]: null }))

    try {
      const city = await geocodeCity(query)
      if (city) {
        onParticipantUpdate(participantId, { city })
        setInputs((prev) => ({ ...prev, [participantId]: '' }))
        setSuggestions((prev) => ({ ...prev, [participantId]: [] }))
      } else {
        setErrors((prev) => ({
          ...prev,
          [participantId]: 'City not found. Try another one.',
        }))
      }
    } catch (error) {
      console.error('Geocoding error:', error)
      setErrors((prev) => ({
        ...prev,
        [participantId]: 'City lookup failed. Check your connection.',
      }))
    } finally {
      setLoading((prev) => ({ ...prev, [participantId]: false }))
    }
  }

  const handleSuggestionSelect = (participantId: string, city: City) => {
    onParticipantUpdate(participantId, { city })
    setInputs((prev) => ({ ...prev, [participantId]: '' }))
    setSuggestions((prev) => ({ ...prev, [participantId]: [] }))
  }

  const toggleCommonPreference = (pref: TravelPreference) => {
    if (commonPreferences.includes(pref)) {
      onCommonPreferencesChange(commonPreferences.filter((item) => item !== pref))
    } else {
      onCommonPreferencesChange([...commonPreferences, pref])
    }
  }

  const sectionTitle = useMemo(
    () => (mode === 'solo' ? 'Traveler' : `Participants (${participants.length})`),
    [participants.length, mode],
  )
  const handleDateFromChange = (value: string) => {
    const next = {
      dateFrom: value,
      dateTo: travelDates.dateTo < value ? value : travelDates.dateTo,
    }
    onTravelDatesChange(next)
  }
  const handleDateToChange = (value: string) => {
    const next = {
      dateFrom: travelDates.dateFrom,
      dateTo: value < travelDates.dateFrom ? travelDates.dateFrom : value,
    }
    onTravelDatesChange(next)
  }

  const isModeReady = showModePicker ? modeChosen : true

  return (
    <div className="city-input-form">
      {showModePicker && (
        <div className="form-section">
          <h2 className="center-title">Choose your mode</h2>
          <div className="mode-picker">
            <button
              type="button"
              className={`mode-card ${mode === 'solo' ? 'active' : ''}`}
              onClick={() => {
                onModeChange('solo')
                setModeChosen(true)
              }}
            >
              <span className="mode-icon">🧍</span>
              <span className="mode-title">Solo</span>
              <span className="mode-subtitle">Solo trip ideas</span>
            </button>
            <button
              type="button"
              className={`mode-card ${mode === 'together' ? 'active' : ''}`}
              onClick={() => {
                onModeChange('together')
                setModeChosen(true)
              }}
            >
              <span className="mode-icon">👥</span>
              <span className="mode-title">Together</span>
              <span className="mode-subtitle">Best meeting spot</span>
            </button>
          </div>
        </div>
      )}

      {isModeReady && (
        <>
          {showChat && (
            <div className="form-section chat-panel">
              <div className="chat-message">
                <div className="chat-avatar">AI</div>
                <div className="chat-bubble">
                  {mode === 'solo'
                    ? 'Tell me where you start and how many hours you want to travel.'
                    : 'Tell me where you are and I will find a fair meeting city.'}
                </div>
              </div>
              <div className="chat-input-row">
                <input
                  type="text"
                  placeholder={
                    mode === 'solo'
                      ? 'e.g., “From Berlin, 6 hours, I like city trips”'
                      : 'e.g., “We are in Minsk and Moscow, 6 hours”'
                  }
                  value={chatQuery}
                  onChange={(e) => setChatQuery(e.target.value)}
                />
                <button type="button" onClick={onSearch} disabled={!canSearch || !isModeReady}>
                  Search
                </button>
              </div>
            </div>
          )}

          <div className="form-section">
            <h2>{sectionTitle}</h2>
            <p className="preferences-hint">
              {mode === 'solo'
                ? 'Enter your origin city and time limit.'
                : 'Add 2+ participants and set the origin cities.'}
            </p>
            <div className="participants-list">
              {participants.map((participant, index) => (
                <div key={participant.id} className="participant-card">
                  <div className="participant-header">
                    <span className="participant-title">
                      {mode === 'solo' ? 'Traveler' : `Participant ${index + 1}`}
                    </span>
                    {mode === 'together' && participants.length > 2 && (
                      <button
                        type="button"
                        className="participant-remove"
                        onClick={() => onParticipantRemove(participant.id)}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="input-group">
                    <label>Origin city</label>
                    <div className="input-with-button">
                      <input
                        type="text"
                        placeholder="e.g., Minsk"
                        value={inputs[participant.id] || ''}
                        onChange={(e) =>
                          setInputs((prev) => ({ ...prev, [participant.id]: e.target.value }))
                        }
                        onKeyDown={(e) => e.key === 'Enter' && handleCitySearch(participant.id)}
                        onFocus={() => setFocusedId(participant.id)}
                        onBlur={() => setFocusedId(null)}
                        disabled={loading[participant.id]}
                      />
                      <button
                        onClick={() => handleCitySearch(participant.id)}
                        disabled={loading[participant.id] || !inputs[participant.id]?.trim()}
                      >
                        {loading[participant.id] ? '...' : 'Find'}
                      </button>
                    </div>
                    {focusedId === participant.id && suggestions[participant.id]?.length > 0 && (
                      <div className="suggestions-list">
                        {suggestions[participant.id].map((city) => (
                          <button
                            key={`${participant.id}-${city.name}-${city.country || ''}`}
                            className="suggestion-item"
                            onMouseDown={() => handleSuggestionSelect(participant.id, city)}
                            type="button"
                          >
                            <span>{city.name}</span>
                            <span className="suggestion-country">{city.country}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {errors[participant.id] && <div className="error">{errors[participant.id]}</div>}
                    {participant.city && (
                      <div className="city-badge">
                        ✅ {participant.city.name}{' '}
                        {participant.city.country && `(${participant.city.country})`}
                        <button
                          onClick={() => onParticipantUpdate(participant.id, { city: null })}
                          className="remove-btn"
                        >
                          ×
                        </button>
                      </div>
                    )}
                  </div>
                  {showTimeLimits && (
                    <div className="input-group">
                      <label>Max travel time</label>
                      <div className="time-options">
                        {[2, 4, 6, 8, 12].map((hours) => (
                          <button
                            key={`${participant.id}-${hours}`}
                            type="button"
                            className={`time-chip ${participant.maxTravelHours === hours ? 'active' : ''}`}
                            onClick={() => onParticipantUpdate(participant.id, { maxTravelHours: hours })}
                          >
                            {hours} h
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {mode === 'together' && (
              <button type="button" className="participant-add" onClick={onParticipantAdd}>
                + Add participant
              </button>
            )}
          </div>

          {showFilters && (
            <div className="form-section">
              <h2>Filters</h2>
              <p className="preferences-hint">
                Optional preferences to personalize recommendations.
              </p>
              <div className="preferences-grid">
                {TRAVEL_PREFERENCES.map((pref) => (
                  <button
                    key={pref.value}
                    className={`preference-btn ${commonPreferences.includes(pref.value) ? 'active' : ''}`}
                    onClick={() => toggleCommonPreference(pref.value)}
                  >
                    <span className="emoji">{pref.emoji}</span>
                    <span>{pref.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {showDates && (
            <div className="form-section">
              <h2>Travel dates</h2>
              <p className="preferences-hint">Used for ticket search and routes.</p>
              <div className="date-range">
                <label className="date-field">
                  <span>From</span>
                  <input
                    type="date"
                    value={travelDates.dateFrom}
                    onChange={(e) => handleDateFromChange(e.target.value)}
                  />
                </label>
                <label className="date-field">
                  <span>To</span>
                  <input
                    type="date"
                    value={travelDates.dateTo}
                    onChange={(e) => handleDateToChange(e.target.value)}
                  />
                </label>
              </div>
            </div>
          )}

          {showSearchButton && (
            <div className="form-section">
              <button
                type="button"
                className="search-button"
                onClick={onSearch}
                disabled={!canSearch || !isModeReady}
              >
                Search
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
