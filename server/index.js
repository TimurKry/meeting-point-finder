import express from 'express'
import cors from 'cors'
import dotenv from 'dotenv'
import path from 'path'
import { fileURLToPath } from 'url'
import fetch from 'node-fetch'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', '.env') })

const app = express()
app.use(cors())
app.use(express.json())

const AMADEUS_API_HOST = process.env.AMADEUS_API_HOST || 'https://test.api.amadeus.com'
const AMADEUS_API_KEY = process.env.AMADEUS_API_KEY || ''
const AMADEUS_API_SECRET = process.env.AMADEUS_API_SECRET || ''
const ROME2RIO_API_KEY = process.env.ROME2RIO_API_KEY || ''
const ROME2RIO_API_BASE =
  process.env.ROME2RIO_API_BASE || 'https://free.rome2rio.com/api/1.4/json/Search'
const ROME2RIO_SCRAPE_ENGINE = process.env.ROME2RIO_SCRAPE_ENGINE || 'scrapingbee'
const ROME2RIO_SCRAPE_TIMEOUT_MS = Number(process.env.ROME2RIO_SCRAPE_TIMEOUT_MS || '20000')
const SCRAPINGBEE_API_KEY = process.env.SCRAPINGBEE_API_KEY || ''
const SCRAPINGBEE_BASE_URL = process.env.SCRAPINGBEE_BASE_URL || 'https://app.scrapingbee.com/api/v1/'
const SCRAPINGBEE_RENDER_JS = process.env.SCRAPINGBEE_RENDER_JS || 'true'
const SCRAPINGBEE_WAIT = process.env.SCRAPINGBEE_WAIT || '2000'
const SCRAPINGBEE_WAIT_BROWSER = process.env.SCRAPINGBEE_WAIT_BROWSER || 'domcontentloaded'
const SCRAPINGBEE_JS_SCENARIO = process.env.SCRAPINGBEE_JS_SCENARIO || ''
const AI_PROVIDER = process.env.AI_PROVIDER || 'ollama'
const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://localhost:11434'
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.1:8b'
const AI_BASE_URL = process.env.AI_BASE_URL || 'https://openrouter.ai/api/v1'
const AI_API_KEY = process.env.AI_API_KEY || ''
const AI_MODEL = process.env.AI_MODEL || 'xiaomi/mimo-v2-flash'
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || ''
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest'
const GEMINI_BASE_URL =
  process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta'
const SERVER_BUILD_TAG = '2026-01-23-ai-gemini-v1'

let tokenCache = {
  accessToken: null,
  expiresAt: 0,
}

const fetchWithTimeout = async (url, options = {}, timeoutMs = 15000) => {
  const controller = new AbortController()
  let timeoutId
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort()
      reject(new Error(`Request timed out after ${timeoutMs}ms`))
    }, timeoutMs)
  })

  try {
    return await Promise.race([fetch(url, { ...options, signal: controller.signal }), timeoutPromise])
  } finally {
    clearTimeout(timeoutId)
  }
}

async function fetchAmadeusToken() {
  if (!AMADEUS_API_KEY || !AMADEUS_API_SECRET) {
    throw new Error('Amadeus credentials missing')
  }

  const now = Date.now()
  if (tokenCache.accessToken && now < tokenCache.expiresAt) {
    return tokenCache.accessToken
  }

  const response = await fetch(`${AMADEUS_API_HOST}/v1/security/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: AMADEUS_API_KEY,
      client_secret: AMADEUS_API_SECRET,
    }),
  })

  if (!response.ok) {
    const text = await response.text()
    throw new Error(`Amadeus token error: ${response.status} ${text}`)
  }

  const data = await response.json()
  tokenCache = {
    accessToken: data.access_token,
    expiresAt: Date.now() + (data.expires_in - 30) * 1000,
  }

  return tokenCache.accessToken
}

app.get('/health', (req, res) => {
  res.json({ ok: true })
})

app.get('/api/ai/status', (req, res) => {
  res.json({
    provider: AI_PROVIDER,
    aiModel: AI_MODEL,
    geminiModel: GEMINI_MODEL,
    geminiBaseUrl: GEMINI_BASE_URL,
    build: SERVER_BUILD_TAG,
  })
})

app.get('/api/amadeus/flight-destinations', async (req, res) => {
  try {
    const origin = String(req.query.origin || '').toUpperCase()
    const maxPrice = req.query.maxPrice ? String(req.query.maxPrice) : undefined
    const nonStop = req.query.nonStop ? String(req.query.nonStop) : undefined
    const currency = String(req.query.currency || 'EUR')

    if (!origin) {
      return res.status(400).json({ error: 'origin is required' })
    }

    const token = await fetchAmadeusToken()
    const url = new URL(`${AMADEUS_API_HOST}/v1/shopping/flight-destinations`)
    url.searchParams.set('origin', origin)
    url.searchParams.set('currency', currency)
    if (maxPrice) url.searchParams.set('maxPrice', maxPrice)
    if (nonStop) url.searchParams.set('nonStop', nonStop)

    const response = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${token}` },
    })

    if (!response.ok) {
      const text = await response.text()
      return res.status(response.status).json({ error: text })
    }

    const data = await response.json()
    return res.json(data)
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Amadeus error' })
  }
})

const decodeHtmlEntities = (value) =>
  value
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'")

const parseJsonSafe = (raw) => {
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

const extractEmbeddedJson = (html) => {
  const pickScript = (pattern) => {
    const match = html.match(pattern)
    if (!match || !match[1]) return null
    return parseJsonSafe(match[1]) || parseJsonSafe(decodeHtmlEntities(match[1]))
  }

  return {
    nextData: pickScript(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/),
    nextDataInline: pickScript(/window\.__NEXT_DATA__\s*=\s*(\{[\s\S]*?\});/),
    apolloState: pickScript(/window\.__APOLLO_STATE__\s*=\s*(\{[\s\S]*?\});/),
    dataState: pickScript(/window\.__data\s*=\s*(\{[\s\S]*?\});/),
    initialState: pickScript(/window\.__INITIAL_STATE__\s*=\s*(\{[\s\S]*?\});/),
  }
}

const fetchHtmlWithScrapingBee = async (targetUrl) => {
  if (!SCRAPINGBEE_API_KEY) {
    throw new Error('SCRAPINGBEE_API_KEY missing')
  }
  const apiUrl = new URL(SCRAPINGBEE_BASE_URL)
  apiUrl.searchParams.set('api_key', SCRAPINGBEE_API_KEY)
  apiUrl.searchParams.set('url', targetUrl)
  apiUrl.searchParams.set('render_js', SCRAPINGBEE_RENDER_JS)
  apiUrl.searchParams.set('wait', SCRAPINGBEE_WAIT)
  apiUrl.searchParams.set('wait_browser', SCRAPINGBEE_WAIT_BROWSER)
  if (SCRAPINGBEE_RENDER_JS !== 'false' && SCRAPINGBEE_JS_SCENARIO) {
    apiUrl.searchParams.set('js_scenario', SCRAPINGBEE_JS_SCENARIO)
  }

  const response = await fetchWithTimeout(apiUrl.toString(), {}, ROME2RIO_SCRAPE_TIMEOUT_MS)
  if (!response.ok) {
    const text = await response.text()
    throw new Error(`ScrapingBee ${response.status}: ${text.slice(0, 500)}`)
  }
  return await response.text()
}

const toNumber = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value)
  }
  return undefined
}

const pickPrice = (prices) => {
  if (!Array.isArray(prices) || prices.length === 0) return undefined
  const price = prices[0]
  return toNumber(price.price ?? price.priceMin ?? price.priceMax ?? price.cost)
}

const pickCurrency = (prices) => {
  if (!Array.isArray(prices) || prices.length === 0) return undefined
  return prices[0].currency
}

const pickDurationHours = (route) => {
  const candidates = [
    ['durationMinutes', route.durationMinutes],
    ['totalDurationMinutes', route.totalDurationMinutes],
    ['duration', route.duration],
    ['totalDuration', route.totalDuration],
    ['timeMinutes', route.timeMinutes],
    ['time', route.time],
    ['travelTimeMinutes', route.travelTimeMinutes],
    ['travelTime', route.travelTime],
  ]
  for (const [key, value] of candidates) {
    const num = toNumber(value)
    if (!num) continue
    if (key.toLowerCase().includes('minute')) return num / 60
    if (key.toLowerCase().includes('hour')) return num
    if (num > 48) return num / 60
    return num
  }
  return undefined
}

const isRouteLike = (item) => {
  if (!item || typeof item !== 'object') return false
  const keys = Object.keys(item)
  const hasLabel = keys.some((key) => /name|title|label|kind|type|summary/i.test(key))
  const hasDuration = keys.some((key) => /duration|time/i.test(key))
  const hasPrice =
    keys.some((key) => /price|cost|fare/i.test(key)) || Array.isArray(item.indicativePrices)
  const hasSegments = Array.isArray(item.segments) || Array.isArray(item.legs)
  return hasLabel && (hasDuration || hasPrice || hasSegments)
}

const mapRouteOverview = (route) => {
  const label = route.name || route.title || route.summary || route.kind || route.type
  if (!label) return null
  return {
    label,
    mode: route.kind || route.type,
    durationHours: pickDurationHours(route),
    transfers: toNumber(route.transfers ?? route.transferCount ?? route.changes),
    price: pickPrice(route.indicativePrices),
    currency: pickCurrency(route.indicativePrices),
  }
}

const collectRoutesFromEmbedded = (embedded) => {
  const results = []
  const visited = new Set()
  const walk = (node, depth = 0) => {
    if (depth > 7 || results.length >= 8) return
    if (!node || typeof node !== 'object') return
    if (visited.has(node)) return
    visited.add(node)

    if (Array.isArray(node)) {
      const candidates = node.filter(isRouteLike).map(mapRouteOverview).filter(Boolean)
      if (candidates.length > 0) {
        candidates.forEach((item) => {
          if (results.length < 8) results.push(item)
        })
      }
      node.forEach((item) => walk(item, depth + 1))
      return
    }

    Object.values(node).forEach((value) => walk(value, depth + 1))
  }

  Object.values(embedded || {}).forEach((payload) => walk(payload, 0))
  return results
}

const buildEmbeddedSummary = (embedded) => {
  const entries = Object.entries(embedded || {})
  return entries.reduce((acc, [key, value]) => {
    acc[key] = value ? Object.keys(value).slice(0, 12) : null
    return acc
  }, {})
}

const buildHtmlSnippets = (html, patterns) =>
  patterns
    .map((pattern) => {
      const matchIndex = html.search(pattern)
      if (matchIndex === -1) return null
      const start = Math.max(0, matchIndex - 200)
      const end = Math.min(html.length, matchIndex + 600)
      return html.slice(start, end)
    })
    .filter(Boolean)

const extractJsonLd = (html) => {
  const results = []
  const regex = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g
  let match
  while ((match = regex.exec(html)) !== null) {
    const parsed = parseJsonSafe(match[1].trim()) || parseJsonSafe(decodeHtmlEntities(match[1].trim()))
    if (parsed) results.push(parsed)
  }
  return results
}

const normalizeFraction = (value) => {
  if (!value) return value
  return value
    .replace(/¼/g, '.25')
    .replace(/½/g, '.5')
    .replace(/¾/g, '.75')
}

const stripTags = (value) =>
  value
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/?[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const decodeHtml = (value) =>
  decodeHtmlEntities(value)
    .replace(/&nbsp;/g, ' ')
    .replace(/&ndash;/g, '-')
    .replace(/&mdash;/g, '-')

const parseDurationFromLabel = (label) => {
  const normalized = normalizeFraction(label)
  const hoursMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hour|hours)/i)
  const minutesMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(?:min|m|mins|minutes)/i)
  const hours = hoursMatch ? Number(hoursMatch[1]) : 0
  const minutes = minutesMatch ? Number(minutesMatch[1]) : 0
  const total = hours + minutes / 60
  return Number.isFinite(total) && total > 0 ? total : undefined
}

const parsePriceFromLabel = (label) => {
  const normalized = label.replace(/\u2013/g, '-')
  const currencyMatch = normalized.match(
    /(US\$|USD|EUR|GBP|AUD|CAD|NZD|ZAR|NOK|SEK|DKK|CHF|PLN|CZK|HUF|R|kr|€|\$|£)\s*([\d.,-]+)/i,
  )
  if (!currencyMatch) return { price: undefined, currency: undefined }
  const currencyRaw = currencyMatch[1].toUpperCase()
  const currency =
    currencyRaw === '$'
      ? 'USD'
      : currencyRaw === '€'
        ? 'EUR'
        : currencyRaw === '£'
          ? 'GBP'
          : currencyRaw === 'R'
            ? 'ZAR'
            : currencyRaw === 'KR'
              ? 'NOK'
              : currencyRaw.replace('US$', 'USD')
  const range = currencyMatch[2].split('-')[0].replace(/,/g, '')
  const price = Number(range)
  return { price: Number.isFinite(price) ? price : undefined, currency }
}

const extractRoutesFromHtml = (html, serpSection) => {
  const routes = []
  const seen = new Set()

  if (serpSection) {
    const parts = serpSection.split(/data-testid="trip-search-result-/i).slice(1)
    parts.forEach((part) => {
      const chunk = part.slice(0, 20000)
      const modeMatch = chunk.match(/<h1[^>]*>(.*?)<\/h1>/i)
      const hrefMatch = chunk.match(/#r\/([^/]+)\//i)
      const modeLabel = modeMatch
        ? decodeHtml(stripTags(modeMatch[1]))
        : hrefMatch
          ? decodeURIComponent(hrefMatch[1]).replace(/-/g, ' ')
          : null
      if (!modeLabel) return
      const text = decodeHtml(stripTags(chunk))
      const durationHours = parseDurationFromLabel(text)
      const key = `${modeLabel.toLowerCase()}-${durationHours ?? 'x'}`
      if (seen.has(key)) return
      seen.add(key)
      routes.push({
        label: modeLabel,
        mode: modeLabel.toLowerCase(),
        durationHours,
      })
    })
  }

  const ariaSource = serpSection || html
  const labels = Array.from(ariaSource.matchAll(/aria-label="([^"]+)"/g)).map((match) => match[1])
  const filtered = labels.filter(
    (label) =>
      /(^|\b)(Fly|Train|Bus|Drive|Car|Rideshare|Night train|Ferry|Metro|Subway|Tram)/i.test(label) &&
      /(h|min|hour)/i.test(label),
  )
  const ariaRoutes = []
  filtered.forEach((label) => {
    const [modePart] = label.split('.')
    const modeLabel = modePart?.trim()
    if (!modeLabel) return
    const key = `${modeLabel.toLowerCase()}-${label}`
    if (seen.has(key)) return
    seen.add(key)
    const durationHours = parseDurationFromLabel(label)
    const { price, currency } = parsePriceFromLabel(label)
    ariaRoutes.push({
      label: modeLabel,
      mode: modeLabel.toLowerCase(),
      durationHours,
      price,
      currency,
    })
  })

  if (routes.length === 0) return ariaRoutes

  const ariaByMode = new Map()
  ariaRoutes.forEach((route) => {
    const key = route.mode || route.label.toLowerCase()
    if (!ariaByMode.has(key)) {
      ariaByMode.set(key, route)
    }
  })

  routes.forEach((route) => {
    const key = route.mode || route.label.toLowerCase()
    const fallback = ariaByMode.get(key)
    if (!fallback) return
    if (route.durationHours == null) route.durationHours = fallback.durationHours
    if (route.price == null) route.price = fallback.price
    if (route.currency == null) route.currency = fallback.currency
  })

  ariaRoutes.forEach((route) => {
    const key = route.mode || route.label.toLowerCase()
    if (!routes.some((item) => (item.mode || item.label.toLowerCase()) === key)) {
      routes.push(route)
    }
  })

  return routes
}

const markFastestRoute = (routes) => {
  const withDuration = routes.filter((route) => typeof route.durationHours === 'number')
  if (withDuration.length === 0) return routes
  const fastest = withDuration.reduce((best, item) =>
    (item.durationHours ?? Infinity) < (best.durationHours ?? Infinity) ? item : best,
  )
  return routes.map((route) => ({
    ...route,
    isFastest: route === fastest,
  }))
}

app.get('/api/rome2rio/search', async (req, res) => {
  try {
    const origin = String(req.query.origin || '').trim()
    const destination = String(req.query.destination || '').trim()
    const currency = String(req.query.currency || 'EUR')
    const languageCode = String(req.query.languageCode || 'en')

    if (!origin || !destination) {
      return res.status(400).json({ error: 'origin and destination are required' })
    }

    if (ROME2RIO_API_KEY) {
      const url = new URL(ROME2RIO_API_BASE)
      url.searchParams.set('key', ROME2RIO_API_KEY)
      url.searchParams.set('oName', origin)
      url.searchParams.set('dName', destination)
      url.searchParams.set('currency', currency)
      url.searchParams.set('languageCode', languageCode)
      url.searchParams.set('noRideshare', 'true')

      const response = await fetchWithTimeout(url.toString(), {}, ROME2RIO_SCRAPE_TIMEOUT_MS)
      if (!response.ok) {
        const text = await response.text()
        return res.status(response.status).json({ error: text })
      }

      const data = await response.json()
      return res.json({
        source: 'api',
        url: `https://www.rome2rio.com/map/${encodeURIComponent(origin)}/${encodeURIComponent(destination)}`,
        routes: data.routes || [],
        data,
      })
    }

    try {
      const url = new URL(ROME2RIO_API_BASE)
      url.searchParams.set('oName', origin)
      url.searchParams.set('dName', destination)
      url.searchParams.set('currency', currency)
      url.searchParams.set('languageCode', languageCode)
      url.searchParams.set('noRideshare', 'true')
      const response = await fetchWithTimeout(url.toString(), {}, ROME2RIO_SCRAPE_TIMEOUT_MS)
      if (response.ok) {
        const data = await response.json()
        return res.json({
          source: 'api',
          url: `https://www.rome2rio.com/map/${encodeURIComponent(origin)}/${encodeURIComponent(destination)}`,
          routes: data.routes || [],
          data,
        })
      }
    } catch (error) {
      console.warn('Rome2Rio API fallback failed:', error)
    }

    const pageUrl = `https://www.rome2rio.com/map/${encodeURIComponent(origin)}/${encodeURIComponent(
      destination,
    )}`
    const includeDebug = String(req.query.debug || '') === '1'

    if (ROME2RIO_SCRAPE_ENGINE === 'scrapingbee') {
      try {
        const renderedHtml = await fetchHtmlWithScrapingBee(pageUrl)
        const renderedEmbedded = extractEmbeddedJson(renderedHtml)
        let renderedRoutes = collectRoutesFromEmbedded(renderedEmbedded)
        const isCloudflareChallenge =
          renderedHtml.includes('Just a moment...') ||
          renderedHtml.includes('cf-chl') ||
          renderedHtml.includes('challenge-error')
        const htmlSignals = {
          hasNextData: renderedHtml.includes('__NEXT_DATA__'),
          hasApolloState: renderedHtml.includes('__APOLLO_STATE__'),
          hasInitialState: renderedHtml.includes('__INITIAL_STATE__'),
          hasDataState: renderedHtml.includes('__data'),
          isCloudflareChallenge,
        }
        const htmlSnippets = buildHtmlSnippets(renderedHtml, [
          /data-testid/i,
          /route/i,
          /itinerary/i,
          /Train/i,
          /Bus/i,
          /Flight/i,
          /Car/i,
          /EUR|€|\$/i,
          /hour|hr|min/i,
          /Prague|Berlin/i,
        ])
        const serpIndex = renderedHtml.indexOf('data-testid="serp-heading"')
        const serpSection =
          serpIndex === -1 ? null : renderedHtml.slice(serpIndex - 500, serpIndex + 60000)
        const jsonLd = extractJsonLd(renderedHtml)
        if (renderedRoutes.length === 0) {
          renderedRoutes = extractRoutesFromHtml(renderedHtml, serpSection)
        }

        return res.json({
          source: 'scrapingbee',
          url: pageUrl,
          routes: markFastestRoute(renderedRoutes),
          ...(includeDebug
            ? {
                embedded: renderedEmbedded,
                embeddedSummary: buildEmbeddedSummary(renderedEmbedded),
                htmlSignals,
                htmlSnippet: renderedHtml.slice(0, 500),
                htmlSnippets,
                serpSection,
                jsonLdSummary: jsonLd.map((item) =>
                  item && typeof item === 'object' ? Object.keys(item).slice(0, 12) : null,
                ),
              }
            : {}),
          htmlLength: renderedHtml.length,
          warning: isCloudflareChallenge ? 'cloudflare_challenge' : undefined,
        })
      } catch (error) {
        console.warn('ScrapingBee scrape failed:', error)
        return res.status(502).json({
          source: 'scrapingbee',
          url: pageUrl,
          routes: [],
          warning: 'scrapingbee_failed',
          error: error?.message || String(error),
        })
      }
    }

    let response
    try {
      response = await fetchWithTimeout(
        pageUrl,
        {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml',
          },
        },
        ROME2RIO_SCRAPE_TIMEOUT_MS,
      )
    } catch (error) {
      console.warn('Rome2Rio HTML fetch failed:', error)
      return res.status(504).json({
        source: 'html',
        url: pageUrl,
        routes: [],
        warning: 'html_fetch_failed',
        error: error?.message || String(error),
      })
    }
    if (!response.ok) {
      const text = await response.text()
      return res.status(response.status).json({ error: text })
    }
    const html = await response.text()
    const isCloudflareChallenge =
      html.includes('Just a moment...') || html.includes('cf-chl') || html.includes('challenge-error')
    const embedded = extractEmbeddedJson(html)
    const routes = collectRoutesFromEmbedded(embedded)
    return res.json({
      source: 'html',
      url: pageUrl,
      routes: markFastestRoute(routes),
      ...(includeDebug ? { embedded, embeddedSummary: buildEmbeddedSummary(embedded) } : {}),
      htmlLength: html.length,
      warning: isCloudflareChallenge ? 'cloudflare_challenge' : undefined,
    })
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Rome2Rio error' })
  }
})

app.post('/api/ai/rank', async (req, res) => {
  try {
    const { mode, participants, candidates, preferences, limit } = req.body || {}
    if (!Array.isArray(participants) || !Array.isArray(candidates)) {
      return res.status(400).json({ error: 'participants and candidates are required' })
    }

    const requestedLimit = Math.max(1, Math.min(Number(limit) || 50, 50))
    const trimmedCandidates = candidates.slice(0, 50)
    const prompt = `
You are ranking meeting cities for travelers. Use ONLY the candidates provided.
Mode: ${mode === 'solo' ? 'solo' : 'together'}.

Preferences (optional):
${Array.isArray(preferences) && preferences.length > 0 ? preferences.join(', ') : 'none'}

Participants:
${participants
  .map(
    (p, idx) =>
      `- #${idx + 1}: ${p.cityName || 'Unknown'} (limit ${p.maxTravelHours || 6}h)`,
  )
  .join('\n')}

Candidates:
${trimmedCandidates
  .map(
    (c) =>
      `- ${c.title} | avgTime=${c.avgTimeHours ?? 'n/a'} | imbalance=${
        c.imbalanceHours ?? 'n/a'
      } | midpoint=${c.midpointDistanceKm ?? 'n/a'} | score=${c.score ?? 'n/a'}`,
  )
  .join('\n')}

Ranking rules (strict):
1) Prioritize cities closest to the midpoint (highest priority).
2) Then prioritize lower average travel time.
3) Then prioritize lower imbalance.
4) Then use score as a tie-breaker.
5) If preferences exist, boost cities that match them, but NEVER violate rules 1–3.
6) Do NOT include cities clearly much farther from the midpoint than others.

Output: ONLY a JSON array of city names (strings), ordered best to worst.
No extra text. Max ${requestedLimit} cities.
    `.trim()

    let content = ''
    try {
      if (AI_PROVIDER === 'gemini') {
        if (!GEMINI_API_KEY) {
          return res.json({ available: false, reason: 'GEMINI_API_KEY missing' })
        }
        const modelName = GEMINI_MODEL.startsWith('models/')
          ? GEMINI_MODEL.slice('models/'.length)
          : GEMINI_MODEL
        const normalizedBase = GEMINI_BASE_URL.includes('/v1')
          ? GEMINI_BASE_URL
          : `${GEMINI_BASE_URL.replace(/\/$/, '')}/v1beta`
        const baseWithSlash = normalizedBase.endsWith('/') ? normalizedBase : `${normalizedBase}/`
        console.log('[AI] Gemini base:', GEMINI_BASE_URL, '=>', baseWithSlash)
        const url = new URL(
          `models/${encodeURIComponent(modelName)}:generateContent`,
          baseWithSlash,
        )
        url.searchParams.set('key', GEMINI_API_KEY)
        const safeUrl = new URL(url.toString())
        safeUrl.searchParams.set('key', 'REDACTED')
        console.log('[AI] Gemini URL:', safeUrl.toString())
        const response = await fetch(url.toString(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.1 },
          }),
        })
        if (!response.ok) {
          const text = await response.text()
          const details = text && text.trim().length > 0 ? text : response.statusText || 'No body'
          return res.json({
            available: false,
            reason: `Gemini ${response.status}: ${details.slice(0, 300)} (${safeUrl.toString()})`,
          })
        }
        const data = await response.json()
        content = data?.candidates?.[0]?.content?.parts?.[0]?.text || ''
      } else if (AI_PROVIDER === 'openai') {
        if (!AI_API_KEY) {
          return res.json({ available: false, reason: 'AI_API_KEY missing' })
        }
        const url = new URL('/chat/completions', AI_BASE_URL)
        const response = await fetch(url.toString(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${AI_API_KEY}`,
          },
          body: JSON.stringify({
            model: AI_MODEL,
            temperature: 0.1,
            messages: [{ role: 'user', content: prompt }],
          }),
        })
        if (!response.ok) {
          const text = await response.text()
          return res.json({
            available: false,
            reason: `AI provider ${response.status}: ${text.slice(0, 300)}`,
          })
        }
        const data = await response.json()
        content = data?.choices?.[0]?.message?.content || ''
      } else {
        const response = await fetch(`${OLLAMA_HOST}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: OLLAMA_MODEL,
            stream: false,
            messages: [{ role: 'user', content: prompt }],
          }),
        })
        if (!response.ok) {
          const text = await response.text()
          return res.json({
            available: false,
            reason: `Ollama ${response.status}: ${text.slice(0, 300)}`,
          })
        }
        const data = await response.json()
        content = data?.message?.content || ''
      }
    } catch (error) {
      return res.json({
        available: false,
        reason: `AI request failed: ${error.message || 'unknown error'}`,
      })
    }
    const jsonMatch = content.match(/\[[\s\S]*\]/)
    if (!jsonMatch) {
      return res.json({ available: false, reason: 'No JSON response' })
    }
    let ordered = []
    try {
      ordered = JSON.parse(jsonMatch[0])
    } catch {
      return res.json({ available: false, reason: 'Invalid JSON' })
    }
    if (!Array.isArray(ordered)) {
      return res.json({ available: false, reason: 'Invalid JSON format' })
    }
    const normalized = ordered.map((item) => String(item)).slice(0, requestedLimit)
    return res.json({ available: true, ordered: normalized })
  } catch (error) {
    return res.json({ available: false, reason: error.message || 'AI ranking error' })
  }
})

const port = process.env.PORT || 5174
app.listen(port, () => {
  console.log(`Server running on http://localhost:${port}`)
})
