# YATRA

Monorepo (npm workspaces). Source of truth for design: `YATRA_Architecture.md`.

- `backend` — Node.js + Express + Drizzle ORM (PostgreSQL / Supabase). Modular monolith under `src/modules`.
- `frontend` — React + TypeScript + Vite + Tailwind + TanStack Query + i18next (English/Hindi).

## First-time setup

1. Create a free project at https://supabase.com. Copy the **Session pooler** connection string
   (Project → Connect → Session pooler). No local Docker is needed for development.
2. `cp backend/.env.example backend/.env` and fill in `DATABASE_URL` and `SESSION_SECRET`.
3. `npm install`
4. `npm run db:migrate` (enables PostGIS, creates the session table, applies migrations)
5. Optional first admin: set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `backend/.env`, then `npm run db:seed`
6. Run `npm run dev:backend` and `npm run dev:frontend` in two terminals → http://localhost:5173

Emails go through a transactional outbox (`email_outbox`) and are sent by a background worker with retries
(exponential backoff, 6 attempts, then dead-letter). In development the worker runs inside the API
(`RUN_WORKER` defaults to true). In production run it as its own process: `npm run worker:prod -w @yatra/backend`
(or set `RUN_WORKER=true` on the API for a single-instance setup). Without SMTP settings, emails are printed in
the console instead. The worker also expires seat holds and promotes the waitlist, closes applications after their
deadline, and queues 7-day and 24-hour trip reminders.

**Gmail (OAuth2, used first when all four `GMAIL_*` values are set):** in Google Cloud enable the Gmail API, publish the
OAuth app, and create a *Web application* client with the redirect URI `http://localhost:53682/oauth2callback`. Put
`GMAIL_USER`, `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET` in `backend/.env`, then run `npm run gmail:token -w @yatra/backend`
and open the printed link; it saves `GMAIL_REFRESH_TOKEN` for you. `EMAIL_FROM` must use the same Gmail address.

**SMTP (Brevo free tier):** create an account → SMTP & API → SMTP → generate an SMTP key, then set `SMTP_HOST=smtp-relay.brevo.com`,
`SMTP_PORT=587`, `SMTP_USER` (login shown there), `SMTP_PASS` (the key) and `EMAIL_FROM` (a sender you verified in Brevo).

## Commands

`npm run typecheck` · `npm test` · `npm run build` · `npm run db:generate` (after schema changes)

## CORS and cookies

Backend CORS is an allow-list (`backend/src/config/cors.ts`) set by `WEB_ORIGIN` in `backend/.env`
(comma-separated, e.g. `http://localhost:5173,https://yatra.vercel.app`). Unlisted origins are blocked;
credentials and the `X-CSRF-Token` header are allowed.

- **Development:** leave `VITE_API_URL` empty; Vite proxies `/api` to the backend.
- **Production, recommended:** one address. The Docker image serves the website and the API together (`WEB_DIR`), so sign-in works in every browser, including Safari. `render.yaml` sets this up.
- **Production, separate hosts** (Vercel + Render): set `VITE_API_URL` in the frontend to the backend URL,
  add the frontend URL to `WEB_ORIGIN`, and set `CROSS_SITE_COOKIES=true` so the session cookie is
  `SameSite=None; Secure`. Caveat: some browsers restrict third-party cookies, which can break login.
  The more robust setup is one site: custom domains such as `app.yatra.in` and `api.yatra.in`
  (leave `CROSS_SITE_COOKIES=false`), or a Vercel rewrite of `/api/*` to the backend.

## API overview (`/api/v1`)

| Area | Endpoints |
|---|---|
| Auth | `GET /auth/csrf`, `POST /auth/register`, `/login`, `/logout`, `/verify-email`, `/resend-verification`, `GET /auth/me` |
| Profile | `GET/PATCH /profiles/me`, `PUT /profiles/me/preferences` |
| Organizer onboarding | `POST /organizers/applications`, `GET /organizers/applications/me` |
| Trips (organizer) | `POST /trips`, `GET /trips/mine`, `PATCH /trips/:id` (drafts only), `POST /trips/:id/submit`, `/withdraw`, `/close-applications`, `/confirm-trip`, `/cancel` |
| Discovery (public) | `GET /trips?q=&state=&category=&pace=&accommodation=&interests=a,b&dateFrom=&dateTo=&budgetMin=&budgetMax=&lat=&lng=&radiusKm=&sort=&page=&pageSize=`, `GET /trips/:id` |
| Selection (Stage 3) | `POST /applications/:id/select` (organizer, 30-min hold), `/confirm`, `/cancel-seat` (traveller). `GET /trips/:id/applications` now includes advisory compatibility and seat counts |
| Trip space (Stage 5, members only) | `GET /trips/:id/hub`, `GET/PUT /trips/:id/itinerary` (versioned), `GET/PUT /trips/:id/emergency`, `GET /trips/:id/messages`, `DELETE /trips/:id/messages/:messageId`, `PUT /trips/:id/mutes/:userId`, `GET/POST /trips/:id/reviews`; public `GET /trips/:id/organizer-reviews` |
| Safety | `POST /trips/:id/incidents`, `GET /trips/:id/incidents/mine`, `POST /reports` |
| Privacy (Stage 6) | `GET /privacy`, `POST /privacy/accept`, `PUT /privacy/reminder-emails`, `POST /privacy/exports`, `GET /privacy/exports/:id`, `POST /privacy/deletion`, `POST /privacy/deletion/cancel`; `POST /auth/forgot-password`, `/reset-password` |
| System (admin) | `GET /admin/system`, `GET/POST /admin/moderators`, `DELETE /admin/moderators/:id`; public `GET /health`, `/health/worker` |
| Moderation (admin, moderator) | `GET /moderation/incidents`, `GET/PATCH /moderation/incidents/:id`, `GET /moderation/staff`, `GET /moderation/reports`, `POST /moderation/reports/:id/resolve` |
| Admin email ops | `GET /admin/email-outbox?status=dead` (delivery status, recent jobs), `POST /admin/email-outbox/:id/resend` (audited) |
| Admin | `GET /admin/organizer-applications`, `POST /admin/organizer-applications/:id/decision`, `GET /admin/trips`, `POST /admin/trips/:id/approve`, `/reject`, `/cancel` |

All non-GET requests need the `x-csrf-token` header (from `GET /auth/csrf` or the login response).

## Tests and operations

- `npm test`: fast unit tests, no database.
- `npm run test:integration -w @yatra/backend`: real API, chat, privacy and backup tests against `DATABASE_URL`. Each file
  creates and drops its own temporary schema and never touches your tables. Slow against a remote database (about 80 seconds).
- GitHub Actions runs both, plus a Docker build, on every push.
- Deploying, backups, restore and incidents: [docs/RUNBOOK.md](docs/RUNBOOK.md).

## Trip chat

Live chat uses a WebSocket at `/api/v1/ws/trips/:id/chat` with the normal session cookie. The connection's origin must be in
`WEB_ORIGIN`. Vercel rewrites do not carry WebSockets, so in production set `VITE_API_URL` to the backend's own domain.
Messages are broadcast in memory: run a single API instance, or add Postgres `LISTEN/NOTIFY` before scaling out.

## Database access

`npm run db:migrate` enables row-level security on every table with no policies, which blocks Supabase's public Data API.
The backend connects as the table owner and is unaffected.

## Deployment (Docker)

Docker is used only for deployment: `docker build -f backend/Dockerfile -t yatra-api .` (run from the repo root).
The container applies migrations on start, then serves the API on `PORT`. Set the `.env` values as host environment variables.

## Browser tests

`npm run test:e2e` builds the website and drives it in Chrome: sign-up, organizer approval, applications, seats, chat, safety reports, reviews, privacy and password reset. It uses a temporary database schema and sends no real email.
