# Production image for the API (used by Render/Fly/etc.). Build from the repo root:
#   docker build -f backend/Dockerfile -t yatra-api .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci -w @yatra/backend --include-workspace-root
COPY backend backend
RUN npm run build -w @yatra/backend

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci -w @yatra/backend --include-workspace-root --omit=dev
COPY --from=build /app/backend/dist backend/dist
COPY backend/drizzle backend/drizzle
WORKDIR /app/backend
EXPOSE 4000
# Worker container: override the command with `node dist/worker.js`
CMD ["sh", "-c", "node dist/db/migrate.js && node dist/server.js"]
