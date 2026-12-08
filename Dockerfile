# ── Build: Frontend bündeln ──
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# ── Laufzeit: nur Server + fertiges Frontend ──
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY server ./server
COPY shared ./shared
# Texte aller Sprachen (der Server liest sie beim Start, die App hat sie schon im Bündel)
COPY locales ./locales
# Startseite (nur aktiv mit HOMEPAGE_HOSTS)
COPY site ./site

# Datenbank und Uploads liegen in /data – dort ein dauerhaftes Volume einhängen
RUN mkdir -p /data && chown -R node:node /data /app
USER node
VOLUME /data
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1

CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.ts"]
