FROM node:20-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

COPY . .

# Playwright browsers (needed when ROME2RIO_SCRAPE_ENGINE=playwright)
RUN npx playwright install --with-deps chromium

EXPOSE 5174
CMD ["node", "index.js"]
