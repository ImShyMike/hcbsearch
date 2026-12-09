# syntax=docker/dockerfile:1

FROM oven/bun:1-alpine AS build
RUN apk upgrade --no-cache && apk add --no-cache nodejs
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN BUILD_OUT=builds/image node node_modules/vite/bin/vite.js build

FROM oven/bun:1-alpine
RUN apk upgrade --no-cache
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY --from=build /app/builds ./builds
COPY crawler ./crawler
COPY db ./db
COPY scripts ./scripts
COPY src/lib ./src/lib
EXPOSE 3000

CMD ["bun", "scripts/start.ts"]
