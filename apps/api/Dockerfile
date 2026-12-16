FROM oven/bun:1-alpine

WORKDIR /app

# Copy workspace manifests first for layer caching
COPY package.json bun.lock ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

RUN bun install --frozen-lockfile

# Copy shared + api source
COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

RUN bun --filter @vertex/api build

ENV NODE_ENV=production
EXPOSE 4000

CMD ["bun", "run", "--cwd", "apps/api", "start"]
