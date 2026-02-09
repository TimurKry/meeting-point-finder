# Trip2Gether (Meeting Point Finder)

Web-App zum Finden von Treffpunkt-Städten zwischen mehreren Orten: Berücksichtigt werden Erreichbarkeit, Reisezeit und Ausgewogenheit zwischen Teilnehmern. Es gibt auch einen Modus für Einzelreisende (Solo).

---

## Schnellstart

### Nur Frontend (Karte + Empfehlungen, ohne API)

Zum Entwickeln an UI und Empfehlungslogik. Rome2Rio, KI und Buchungslinks funktionieren dabei nicht.

```bash
npm install
cp .env.example .env
# In .env mindestens: VITE_MAPBOX_TOKEN (kostenlos: https://account.mapbox.com/)
npm run dev
```

Öffnen: **http://localhost:5173**

---

### Frontend + Server (volle Funktion)

Für Rome2Rio-Routen, KI-Ranking und Buchungslinks.

**Terminal 1 — Frontend:**
```bash
npm install
cp .env.example .env
# .env ausfüllen (siehe „Umgebungsvariablen“)
npm run dev
```

**Terminal 2 — Server:**
```bash
cd server
npm install
# Derselbe .env im Projektroot — der Server liest ihn von dort
npm run dev
```

Frontend: **http://localhost:5173** (Anfragen an `/api` gehen an Port 5174).

---

### Docker

```bash
docker compose up --build
```

- Frontend: **http://localhost:8080**
- API: **http://localhost:5174**

---

## Was wir konkret nutzen

| Bereich | Dienst / Quelle | Zweck |
|--------|------------------|-------|
| Karte & Städte-Suche | **Mapbox** (Geocoding + Karte) | Koordinaten, Autocomplete, POI um den Treffpunkt |
| Städte-Basis | **cities.json** (lokal) | Schnelle Vorschläge ohne API; Mapbox als Fallback |
| Treffpunkt-Empfehlungen | **recommendationsV3** (eigene Logik) | Erreichbare Städte pro Teilnehmer → Schnittmenge → Sortierung nach Zeit/Imbalance |
| Reisezeiten / Routen-Übersicht | **Rome2Rio** | Dauer/Preis/Umstiege per **Web-Scraping** (ScrapingBee); bei Timeout/Fehler: Schätzung → Status „fallback“ |
| KI-Ranking | **Google Gemini** | Sortiert die Kandidaten-Städte nach festen Regeln (siehe unten) |
| Wetter | **Open-Meteo** | Temperatur, gefühlt, Wind, Beschreibung am Zielort (ohne Key) |
| Stadt-Beschreibung | **Wikipedia** (Summary-API) | Kurztext auf der Detailseite |
| Fotos der Städte | **Wikipedia** (Thumbnail), Fallback **Unsplash** | Bild in den Empfehlungs-Karten; Qualität kann variieren (siehe „Fotos“) |
| Buchungslinks | Eigene Links + **ENV** | Trainline, FlixBus, Google Flights/Maps mit UTM und optionalen Affiliate-Parametern |

---

## Ablauf der Programm-Logik

1. **Eingabe**  
   Nutzer wählt Städte der Teilnehmer (und optional Präferenzen). Vorschläge: zuerst `cities.json`, sonst Mapbox Geocoding.

2. **Kandidaten-Städte**
   - **Solo:** Aus `cities.json` werden Städte ermittelt, die von der Herkunft in `maxTravelHours` erreichbar sind (Haversine + Durchschnittsgeschwindigkeit). Sortierung nach Score (Zeit, Popularität, Hub).
   - **Together:** Pro Teilnehmer dieselbe „erreichbare Städte“-Liste; **Schnittmenge** dieser Listen = gemeinsame Kandidaten. Für jede Kandidaten-Stadt: Reisezeiten pro Teilnehmer (Rome2Rio oder Schätzung), dann Durchschnitt und Imbalance (max − min Zeit). Sortierung: zuerst nach Durchschnittszeit, dann nach Imbalance.

3. **KI-Ranking (Gemini)**  
   Die Kandidaten-Liste wird an den Server geschickt. Gemini sortiert sie strikt nach den unten stehenden Regeln und gibt eine JSON-Liste von Stadtnamen zurück. Das Frontend ordnet die Karten nach dieser Reihenfolge. Ohne gültigen Gemini-Key bleibt die heuristische Reihenfolge.

4. **Karte**  
   Teilnehmer-Orte, Treffpunkt-Kandidaten, Routen; auf der Detailseite: Route des gewählten Teilnehmers und ggf. Umstiegsorte aus Rome2Rio.

5. **Detailseite Stadt**  
   Wikipedia-Summary, POI von Mapbox (`searchPoiRecommendations`), Wetter (Open-Meteo), Rome2Rio-Übersicht, Buchungslinks (mit UTM/Affiliate aus ENV).

---

## KI-Ranking (Gemini) — Prompt und Verhalten

Wir nutzen **nur Google Gemini** für das Ranking. Der Server sendet folgenden Prompt (inhaltlich; Platzhalter werden durch echte Daten ersetzt):

```text
You are ranking meeting cities for travelers. Use ONLY the candidates provided.
Mode: together | solo.

Preferences (optional):
[preferences oder "none"]

Participants:
- #1: [Stadtname] (limit [maxTravelHours]h)
- #2: ...

Candidates:
- [Stadt] | avgTime=[Wert] | imbalance=[Wert] | midpoint=[km] | score=[Wert]
...

Ranking rules (strict):
1) Prioritize cities closest to the midpoint (highest priority).
2) Then prioritize lower average travel time.
3) Then prioritize lower imbalance.
4) Then use score as a tie-breaker.
5) If preferences exist, boost cities that match them, but NEVER violate rules 1–3.
6) Do NOT include cities clearly much farther from the midpoint than others.

Output: ONLY a JSON array of city names (strings), ordered best to worst.
No extra text. Max [requestedLimit] cities.
```

- **Eingabe:** `mode`, `participants` (Stadt + maxTravelHours), `candidates` (title, avgTimeHours, imbalanceHours, midpointDistanceKm, score), optional `preferences`, `limit`.
- **Ausgabe:** JSON-Array von Stadtnamen in der gewünschten Reihenfolge. Das Backend parst dieses Array und das Frontend zeigt die Empfehlungen in dieser Reihenfolge.
- **Konfiguration:** Im Server nur Gemini (siehe Umgebungsvariablen). Andere Provider (Ollama, OpenAI) sind im Code vorhanden, werden hier aber nicht beschrieben; bei Bedarf können sie als Alternative ergänzt werden.

---

## Umgebungsvariablen (nur was wir nutzen)

Alle in einer **`.env`** im **Projektroot** (Frontend und Server lesen sie von dort).

### Pflicht für Karte und Suche

| Variable | Beschreibung |
|----------|--------------|
| `VITE_MAPBOX_TOKEN` | Mapbox Access Token (Karte + Geocoding). Kostenlos: https://account.mapbox.com/ |

### Server: Rome2Rio (nur Web-Scraping, ScrapingBee)

| Variable | Beschreibung |
|----------|--------------|
| `ROME2RIO_SCRAPE_ENGINE` | `scrapingbee` |
| `SCRAPINGBEE_API_KEY` | ScrapingBee API-Key (erforderlich für Rome2Rio) |
| `SCRAPINGBEE_BASE_URL` | `https://app.scrapingbee.com/api/v1/` |
| `ROME2RIO_SCRAPE_TIMEOUT_MS` | Timeout pro Anfrage, Standard `28000`; bei Timeouts ggf. auf 35000 erhöhen |
| `ROME2RIO_CACHE_TTL_MS` | optional, Cache für gleiche Strecke (Standard 10 Min) |

### Server: Gemini (KI-Ranking)

| Variable | Beschreibung |
|----------|--------------|
| `AI_PROVIDER` | `gemini` |
| `GEMINI_API_KEY` | API-Key aus Google AI Studio / Cloud |
| `GEMINI_MODEL` | z. B. `gemini-flash-latest` |
| `GEMINI_BASE_URL` | optional, Standard: `https://generativelanguage.googleapis.com/v1beta` |

### Optional: Affiliate / UTM für Buchungslinks

`VITE_AFFILIATE_SOURCE`, `VITE_AFFILIATE_MEDIUM`, `VITE_AFFILIATE_CAMPAIGN` sowie z. B. `VITE_TRAINLINE_AFFILIATE_PARAM`/`_ID`, `VITE_FLIXBUS_*`, `VITE_GOOGLE_FLIGHTS_*`, `VITE_GOOGLE_MAPS_*` — werden in die Links zu Zug/Bus/Flug eingebaut.

---

## Fotos der Städte

Aktuell:

1. **Wikipedia:** Pro Stadt wird die Summary-API (verschiedene Sprachen) aufgerufen; genutzt wird `thumbnail.source` oder `originalimage.source`.
2. **Fallback:** Wenn kein Bild gefunden wird: Unsplash (`source.unsplash.com/featured/400x300/?[Stadtname]`).

Dadurch können Bilder manchmal unpassend oder veraltet sein. Mögliche Verbesserungen (nicht im Code umgesetzt):

- Andere Quellen einbinden (z. B. Pexels, Pixabay, Flickr API), mit Lizenzprüfung.
- Statt Stadtname einen Ortstyp nutzen (z. B. „city skyline [Stadt]“).
- Placeholder oder feste Bilder pro Stadt, wenn eine kleine Redaktion gewünscht ist.

Die Logik für Bilder steht in `src/components/RecommendationsPanel.tsx` (Wikipedia-URLs, Fallback, `imageMap`).

---

## Projektstruktur

```
meeting-point-finder/
├── src/
│   ├── App.tsx              # Hauptbildschirm, Wizard-Schritte, State
│   ├── types.ts             # Gemeinsame Typen (City, Participant, PoiRecommendation …)
│   ├── components/          # CityInputForm, MapComponent, RecommendationsPanel
│   ├── services/            # geocoding, recommendationsV3, transport, weather, aiRanking, rome2rio …
│   └── data/cities.json     # Lokale Städte für schnelle Vorschläge
├── server/                  # Backend: /api/ai/rank (Gemini), /api/rome2rio/search
├── .env.example
└── package.json
```

Kommentare im Code: **Deutsch** für Module und Funktionen; **Russisch** an kritischen Stellen (z. B. warum zuerst Cache, warum Schnittmenge).

---

## Wo was steht

| Thema | Datei(en) |
|-------|-----------|
| Städte-Eingabe, Autocomplete | `src/components/CityInputForm.tsx`, `src/services/geocoding.ts` |
| Treffpunkt-Kandidaten, Rome2Rio-Zeiten, Schnittmenge | `src/services/recommendationsV3.ts`, `src/services/rome2rio.ts` |
| KI-Ranking (Aufruf + Antwort) | `src/services/aiRanking.ts`, `server/index.js` (Route `/api/ai/rank`) |
| Karte, Marker, Routen | `src/components/MapComponent.tsx` |
| Empfehlungs-Karten, Stadt-Fotos | `src/components/RecommendationsPanel.tsx` |
| Detailseite (Beschreibung, POI, Wetter, Tickets) | `src/App.tsx` (Zweig `resultsView === 'details'`) |
| Buchungslinks, Affiliate-Parameter | `src/services/transport.ts` |
| Wetter | `src/services/weather.ts` |
| Typen | `src/types.ts` |

---

## Häufige Fragen

**Karte bleibt leer.**  
`VITE_MAPBOX_TOKEN` in `.env` setzen. WebGL im Browser aktiv. Status der Karte wird auf der Karte angezeigt.

**„Rome2Rio: fallback“ / keine echten Routen.**  
Rome2Rio läuft bei uns **nur per Web-Scraping** (ScrapingBee). `SCRAPINGBEE_API_KEY` und `ROME2RIO_SCRAPE_ENGINE=scrapingbee` müssen gesetzt sein. Die App macht Anfragen parallel und mit Cache; bei Timeout oder fehlgeschlagenem Scraping wird geschätzt (fallback). Bei vielen Fallbacks: `ROME2RIO_SCRAPE_TIMEOUT_MS` auf 30000–35000 erhöhen.

**KI sortiert nicht / „AI: off“.**  
`AI_PROVIDER=gemini`, `GEMINI_API_KEY` und `GEMINI_MODEL` in `.env`. Server neu starten. Ohne gültigen Key bleibt die heuristische Sortierung.

**Ohne Keys testen.**  
Nur `VITE_MAPBOX_TOKEN` setzen; Karte und Empfehlungen über `cities.json` funktionieren. Rome2Rio und KI optional.

---

## Build & Deploy

- Frontend bauen: `npm run build` (Ausgabe in `dist/`).
- Vorschau: `npm run preview`.
- Mit Docker: `docker compose up --build` (Frontend auf 8080, API auf 5174).

---

## Kurz: Was funktioniert

- Wizard: Eingabe → Ergebnisse → Detailseite.
- Empfehlungen nach Heuristik (Zeit + Imbalance) + optional Gemini-Ranking.
- Rome2Rio-Übersicht (ScrapingBee).
- Karte mit Markern, Routen, Umstiegen.
- POI (Mapbox), Stadt-Beschreibung (Wikipedia), Wetter (Open-Meteo).
- Buchungslinks mit UTM/Affiliate.

## Einschränkungen

- Rome2Rio-Scraping hängt von der aktuellen Seitenstruktur ab.
- KI-Ranking braucht einen konfigurierten Gemini-Key.
