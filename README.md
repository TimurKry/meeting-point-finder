# Trip2Gether (Meeting Point Finder)

Веб‑приложение для поиска лучших мест встречи между городами: учитываются время в пути, достижимость и баланс между участниками. Подходит и для одиночных поездок (режим «Solo»).

---

## Быстрый старт

### Вариант 1: только фронт (карта + рекомендации без API)

Подойдёт для разработки UI и логики рекомендаций. Rome2Rio, AI и билеты работать не будут.

```bash
npm install
cp .env.example .env
# Отредактируйте .env: минимум нужен VITE_MAPBOX_TOKEN (бесплатный ключ: https://account.mapbox.com/)
npm run dev
```

Откройте **http://localhost:5173**.

---

### Вариант 2: фронт + сервер (полный функционал)

Нужны обзор маршрутов (Rome2Rio), AI‑ранжирование и ссылки на билеты.

**Терминал 1 — фронт:**
```bash
npm install
cp .env.example .env
# Заполните .env (см. раздел «Переменные окружения»)
npm run dev
```

**Терминал 2 — сервер:**
```bash
cd server
npm install
# Тот же .env в корне проекта — сервер читает его из корня
npm run dev
```

Фронт: **http://localhost:5173** (запросы к `/api` проксируются на порт 5174).

---

### Вариант 3: Docker

```bash
docker compose up --build
```

- Frontend: **http://localhost:8080**
- API: **http://localhost:5174**

---

## Структура проекта

```
meeting-point-finder/
├── src/
│   ├── App.tsx              # Главный экран, шаги wizard, состояние
│   ├── main.tsx, index.css
│   ├── types.ts             # Общие типы (City, Participant, PoiRecommendation и др.)
│   ├── components/          # UI: форма ввода, карта, панель рекомендаций
│   ├── services/            # Логика: геокодинг, рекомендации, транспорт, погода, AI
│   └── data/
│       └── cities.json      # Локальная база городов для быстрых подсказок
├── server/                  # Backend: /api/ai/rank, /api/rome2rio/search
├── .env.example             # Шаблон переменных окружения
├── package.json             # Фронт (Vite + React)
└── server/package.json      # Сервер (Node)
```

Комментарии в коде: **немецкий** для описания модулей и функций; **русский** в критичных местах (где важен порядок или причина решения).

---

## Переменные окружения

Создайте файл **`.env`** в **корне** проекта (и фронт, и сервер его используют).

### Минимум для работы фронта

| Переменная | Описание |
|------------|----------|
| `VITE_MAPBOX_TOKEN` | Токен Mapbox (карта и автодополнение городов). Получить: https://account.mapbox.com/ |

Без него карта и подсказки городов не заработают (остальное будет из `cities.json`).

### Для полного функционала (сервер)

**Rome2Rio (маршруты):**
| Переменная | Описание |
|------------|----------|
| `ROME2RIO_SCRAPE_ENGINE` | `scrapingbee` (рекомендуется) или `fetch` |
| `SCRAPINGBEE_API_KEY` | Ключ ScrapingBee (если используется scrapingbee) |
| `SCRAPINGBEE_BASE_URL` | `https://app.scrapingbee.com/api/v1/` |
| `ROME2RIO_SCRAPE_TIMEOUT_MS` | Таймаут, например `20000` |

**AI‑ранжирование (опционально):**
| Переменная | Описание |
|------------|----------|
| `AI_PROVIDER` | `ollama` \| `openai` \| `gemini` |
| `OLLAMA_HOST` | Например `http://localhost:11434` (для Ollama) |
| `OLLAMA_MODEL` | Например `llama3.1:8b` |
| Или для OpenRouter/OpenAI: `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` |
| Или для Gemini: `GEMINI_API_KEY`, `GEMINI_MODEL` |

**Партнёрские ссылки (опционально):**  
`VITE_AFFILIATE_SOURCE`, `VITE_AFFILIATE_MEDIUM`, `VITE_AFFILIATE_CAMPAIGN`, а также `VITE_TRAINLINE_*`, `VITE_FLIXBUS_*`, `VITE_GOOGLE_FLIGHTS_*`, `VITE_GOOGLE_MAPS_*` — для UTM и affiliate‑параметров в ссылках на билеты.

Полный список переменных и примеры — в разделе **«Переменные окружения (полный список)»** ниже.

---

## Где что искать

| Задача | Файл(ы) |
|--------|---------|
| Ввод городов, подсказки, режим Solo/Together | `src/components/CityInputForm.tsx`, `src/services/geocoding.ts` |
| Расчёт городов встречи, пересечение списков, Rome2Rio | `src/services/recommendationsV3.ts`, `src/services/rome2rio.ts` |
| AI‑ранжирование списка городов | `src/services/aiRanking.ts`, `server/index.js` (маршрут `/api/ai/rank`) |
| Карта, маркеры, маршруты, пересадки | `src/components/MapComponent.tsx` |
| Карточки рекомендаций, превью города | `src/components/RecommendationsPanel.tsx` |
| Детальная страница города (билеты, POI, погода) | `src/App.tsx` (ветка `resultsView === 'details'`) |
| Билеты, ссылки на Trainline/FlixBus/Google, affiliate | `src/services/transport.ts` |
| Погода в точке | `src/services/weather.ts` (Open-Meteo) |
| Типы (Participant, City, PoiRecommendation и т.д.) | `src/types.ts` |

---

## Частые вопросы

**Карта пустая или не грузится.**  
Проверьте `VITE_MAPBOX_TOKEN` в `.env`. Убедитесь, что в браузере включён WebGL. Статус карты показывается в оверлее на самой карте.

**Нет обзора маршрутов / «Route details not available».**  
Запущен ли сервер из `server/`? В `.env` заданы ли `ROME2RIO_SCRAPE_ENGINE` и при использовании ScrapingBee — `SCRAPINGBEE_API_KEY`. Скрапинг Rome2Rio зависит от разметки сайта и иногда может возвращать неполные данные.

**AI не ранжирует / «AI: off».**  
Если используете Ollama: установите Ollama, выполните `ollama pull llama3.1:8b`, запустите Ollama и сервер. В `.env` укажите `AI_PROVIDER=ollama`, `OLLAMA_HOST`, `OLLAMA_MODEL`. Без настроенного AI приложение просто показывает порядок по эвристике (время и дисбаланс).

**Хочу проверить без ключей.**  
Минимум: скопируйте `.env.example` в `.env` и укажите только `VITE_MAPBOX_TOKEN` (бесплатный аккаунт Mapbox). Карта и рекомендации по локальному списку городов будут работать. Остальное (Rome2Rio, AI, билеты) — по желанию.

**Порт 5173 занят.**  
В `package.json` скрипт `dev` запускает Vite без явного порта; при конфликте Vite предложит другой. Для сервера порт задаётся через `PORT` в `.env` (по умолчанию 5174).

---

## Как работает продукт (кратко)

1. **Ввод** — пользователь указывает города участников (и опционально предпочтения). Подсказки: локальный `cities.json` + Mapbox.
2. **Рекомендации** — для каждого участника считаются достижимые за N часов города; берётся **пересечение** списков; для общих городов считаются среднее время и дисбаланс; сортировка по ним.
3. **AI** (если настроен) — переупорядочивает уже отобранный список, не меняя набор городов.
4. **Карта** — участники, кандидаты встречи, маршруты; на детальной странице — маршрут выбранного участника и пересадки из Rome2Rio.
5. **Детали города** — сводка (Wikipedia), POI (Mapbox), погода (Open-Meteo), билеты и обзор маршрутов (Rome2Rio + ссылки с UTM/affiliate).

---

## Переменные окружения (полный список)

Создайте `.env` в **корне** проекта.

**Фронт (обязательно для карты и подсказок):**
```env
VITE_MAPBOX_TOKEN=ваш_токен_mapbox
```

**Фронт (опционально — партнёрские ссылки):**
```env
VITE_AFFILIATE_SOURCE=trip2gether
VITE_AFFILIATE_MEDIUM=referral
VITE_AFFILIATE_CAMPAIGN=meeting_point
VITE_TRAINLINE_AFFILIATE_PARAM=...
VITE_TRAINLINE_AFFILIATE_ID=...
VITE_FLIXBUS_AFFILIATE_PARAM=...
VITE_FLIXBUS_AFFILIATE_ID=...
VITE_GOOGLE_FLIGHTS_AFFILIATE_PARAM=...
VITE_GOOGLE_FLIGHTS_AFFILIATE_ID=...
VITE_GOOGLE_MAPS_AFFILIATE_PARAM=...
VITE_GOOGLE_MAPS_AFFILIATE_ID=...
```

**Сервер — Rome2Rio:**
```env
ROME2RIO_API_KEY=...   # необязательно; без него используется скрапинг
ROME2RIO_API_BASE=https://free.rome2rio.com/api/1.4/json/Search
ROME2RIO_SCRAPE_ENGINE=scrapingbee   # или fetch
ROME2RIO_SCRAPE_TIMEOUT_MS=20000
SCRAPINGBEE_API_KEY=...
SCRAPINGBEE_BASE_URL=https://app.scrapingbee.com/api/v1/
SCRAPINGBEE_RENDER_JS=true
SCRAPINGBEE_WAIT=2000
SCRAPINGBEE_WAIT_BROWSER=domcontentloaded
```

**Сервер — AI:**
```env
AI_PROVIDER=ollama        # ollama | openai | gemini
OLLAMA_HOST=http://localhost:11434
OLLAMA_MODEL=llama3.1:8b

# Вариант OpenRouter/OpenAI:
# AI_BASE_URL=https://openrouter.ai/api/v1
# AI_API_KEY=...
# AI_MODEL=xiaomi/mimo-v2-flash

# Вариант Gemini:
# GEMINI_API_KEY=...
# GEMINI_MODEL=gemini-flash-latest
# GEMINI_BASE_URL=https://generativelanguage.googleapis.com/v1beta
```

**Сервер — прочее:**
```env
PORT=5174
AMADEUS_API_KEY=...
AMADEUS_API_SECRET=...
AMADEUS_API_HOST=https://test.api.amadeus.com
```

---

## Сборка и деплой

- Сборка фронта: `npm run build` (результат в `dist/`).
- Превью собранного фронта: `npm run preview`.
- Полный стек через Docker: `docker compose up --build` (frontend на 8080, API на 5174).

---

## Что работает

- Пошаговый сценарий: ввод → результаты → детальная страница города.
- Рекомендации по эвристике (время + дисбаланс) + опциональное AI‑ранжирование.
- Обзор маршрутов Rome2Rio (API или скрапинг через ScrapingBee).
- Карта с маркерами, маршрутами и пересадками.
- Достопримечательности (POI), описание города (Wikipedia), погода.
- Ссылки на билеты с UTM и affiliate‑параметрами.

## Ограничения

- Скрапинг Rome2Rio зависит от разметки сайта и может иногда давать неполные данные.
- AI‑ранжирование требует настройки (Ollama, OpenRouter, Gemini или другой совместимый провайдер).

Удачной работы с проектом.
