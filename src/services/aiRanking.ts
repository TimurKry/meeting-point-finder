/**
 * AI-Ranking: Kandidaten werden per Backend-API (/api/ai/rank) neu sortiert.
 * Bei Fehler oder fehlender Konfiguration bleibt die ursprüngliche Reihenfolge.
 */
import { Participant, PoiRecommendation, TripMode, TravelPreference } from '../types'

type AiRankResponse = {
  available?: boolean
  ordered?: string[]
  reason?: string
}

export type AiRankStatus = {
  available: boolean
  reason?: string
}

export type AiRankResult = {
  ranked: PoiRecommendation[]
  orderedNames: string[]
  status: AiRankStatus
}

export async function rankWithAi(
  mode: TripMode,
  participants: Participant[],
  candidates: PoiRecommendation[],
  preferences: TravelPreference[],
): Promise<AiRankResult> {
  if (candidates.length === 0) {
    return {
      ranked: [],
      orderedNames: [],
      status: { available: false, reason: 'No candidates' },
    }
  }

  const payload = {
    mode,
    participants: participants
      .filter((participant) => participant.city)
      .map((participant) => ({
        cityName: participant.city?.name,
        maxTravelHours: participant.maxTravelHours,
      })),
    candidates: candidates.map((item) => ({
      title: item.title,
      avgTimeHours: item.avgTimeHours,
      imbalanceHours: item.imbalanceHours,
      midpointDistanceKm: item.midpointDistanceKm,
      score: item.score,
    })),
    preferences,
    limit: 50,
  }

  // Важно: ответ API задаёт порядок названий городов; кандидаты переупорядочиваются по этому порядку, лишние — в конец
  try {
    const response = await fetch('/api/ai/rank', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })

    if (!response.ok) {
      return {
        ranked: candidates,
        orderedNames: [],
        status: { available: false, reason: `HTTP ${response.status}` },
      }
    }

    const data = (await response.json()) as AiRankResponse
    if (!data.available || !Array.isArray(data.ordered)) {
      return {
        ranked: candidates,
        orderedNames: [],
        status: { available: false, reason: data.reason || 'No AI response' },
      }
    }

  const order = data.ordered.map((name) => String(name).toLowerCase())
  const map = new Map(candidates.map((item) => [item.title.toLowerCase(), item]))
  const ranked: PoiRecommendation[] = []
  order.forEach((name) => {
    const item = map.get(name)
    if (item) ranked.push(item)
  })
  const rest = candidates.filter((item) => !order.includes(item.title.toLowerCase()))
    return {
      ranked: [...ranked, ...rest],
      orderedNames: data.ordered.map((name) => String(name)),
      status: { available: true },
    }
  } catch (error) {
    return {
      ranked: candidates,
      orderedNames: [],
      status: { available: false, reason: 'AI request failed' },
    }
  }
}
