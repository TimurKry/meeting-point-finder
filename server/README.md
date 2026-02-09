# Server

Backend für Rome2Rio (Routen-Scraping) und KI-Ranking (Gemini).

## Umgebungsvariablen

Eine gemeinsame `.env` im Projektroot verwenden:

```
PORT=5174
ROME2RIO_SCRAPE_ENGINE=scrapingbee
ROME2RIO_SCRAPE_TIMEOUT_MS=20000
SCRAPINGBEE_API_KEY=your_key
SCRAPINGBEE_BASE_URL=https://app.scrapingbee.com/api/v1/
SCRAPINGBEE_RENDER_JS=true
SCRAPINGBEE_WAIT=2000
SCRAPINGBEE_WAIT_BROWSER=domcontentloaded

AI_PROVIDER=gemini
GEMINI_API_KEY=your_key
GEMINI_MODEL=gemini-flash-latest
GEMINI_BASE_URL=https://generativelanguage.googleapis.com/v1beta
```

## Start

```
npm install
npm run dev
```

## Endpoints

- `GET /health` — Liveness
- `GET /api/ai/status` — KI-Provider und Modell
- `POST /api/ai/rank` — Ranking der Kandidaten-Städte (Gemini)
- `GET /api/rome2rio/search?origin=...&destination=...` — Routen-Übersicht (ScrapingBee oder HTML-Fetch)
