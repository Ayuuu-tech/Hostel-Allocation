# Build context: monorepo root (needs /shared).
FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY shared shared
RUN npm ci -w shared -w backend --include-workspace-root

FROM deps AS build
COPY backend backend
RUN npx -w backend prisma generate && npm run build -w backend

FROM build AS runtime
ENV NODE_ENV=production
WORKDIR /app/backend
EXPOSE 4000
# Apply pending migrations, seed (idempotent), then start the API.
CMD ["sh", "-c", "npx prisma migrate deploy && npx prisma db seed && node dist/main.js"]
