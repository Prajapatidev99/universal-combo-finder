FROM node:22-slim AS builder

WORKDIR /app

# Install dependencies cleanly for root, server, and client
COPY package*.json ./
COPY server/package*.json ./server/
COPY client/package*.json ./client/

RUN npm ci --prefix server && npm ci --prefix client

# Copy source and build server + client bundles
COPY server ./server
COPY client ./client

RUN npm --prefix server run build && npm --prefix client run build

FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
COPY server/package*.json ./server/
RUN npm ci --omit=dev --prefix server

COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["sh", "-c", "node server/dist/db/init.js && node server/dist/scripts/importCsv.js --if-empty && node server/dist/index.js"]
