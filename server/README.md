# Server

Minimal backend for Amadeus + Rome2Rio.

## Environment variables

Use a single root `.env` file:

```
AMADEUS_API_HOST=https://test.api.amadeus.com
AMADEUS_API_KEY=your_key
AMADEUS_API_SECRET=your_secret
PORT=5174
ROME2RIO_SCRAPE_ENGINE=scrapingbee
ROME2RIO_SCRAPE_TIMEOUT_MS=20000
SCRAPINGBEE_API_KEY=your_key
SCRAPINGBEE_BASE_URL=https://app.scrapingbee.com/api/v1/
SCRAPINGBEE_RENDER_JS=true
SCRAPINGBEE_WAIT=2000
SCRAPINGBEE_WAIT_BROWSER=domcontentloaded
SCRAPINGBEE_JS_SCENARIO=...  # optional
```

## Start

```
npm install
npm run dev
```

## Rome2Rio scraping (ScrapingBee)

ScrapingBee is the primary scraping engine. It is more stable against Cloudflare
and usually faster than local Playwright.

## Endpoints

- `GET /health`
- `GET /api/amadeus/flight-destinations?origin=WAR&currency=EUR&maxPrice=200`
