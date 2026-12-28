# Production image: the API, which also serves the website. Build from the repo root:
#   docker build -f backend/Dockerfile -t yatra-api .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci
COPY backend backend
COPY frontend frontend
# Shown as the contact on the Terms and Privacy pages
ARG VITE_SUPPORT_EMAIL
ENV VITE_SUPPORT_EMAIL=$VITE_SUPPORT_EMAIL
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci -w @yatra/backend --include-workspace-root --omit=dev
COPY --from=build /app/backend/dist backend/dist
COPY --from=build /app/frontend/dist frontend/dist
COPY backend/drizzle backend/drizzle
ENV WEB_DIR=/app/frontend/dist
WORKDIR /app/backend
EXPOSE 4000
# Worker container: override the command with `node dist/worker.js`
CMD ["sh", "-c", "node dist/db/migrate.js && node dist/server.js"]
