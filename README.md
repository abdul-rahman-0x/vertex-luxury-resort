
<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/web/src/assets/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="apps/web/src/assets/logo-light.svg">
    <img alt="VERTEX" src="apps/web/public/favicon.svg" width="64" height="64">
  </picture>

  <h1>VERTEX LUXURY RESORT</h1>

  <p><strong>A real-time hospitality booking platform for luxury suites and private dining—locking rooms during checkout to prevent double-bookings and letting guests verify, manage, and download receipts for their stays effortlessly.</strong></p>

  <p>
    <a href="https://vertex-luxury-resort.vercel.app/"><strong>Explore Live Platform →</strong></a>
    &nbsp;&bull;&nbsp;
    <a href="https://vertex-luxury-resort.onrender.com/api/health"><strong>Live API Health →</strong></a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/React-18-%2361DAFB?style=flat&logo=react&logoColor=black" alt="React 18" />
    <img src="https://img.shields.io/badge/TypeScript-Strict-%233178C6?style=flat&logo=typescript&logoColor=white" alt="TypeScript Strict" />
    <img src="https://img.shields.io/badge/Express.js-REST%20API-%23000000?style=flat&logo=express&logoColor=white" alt="Express.js REST API" />
    <img src="https://img.shields.io/badge/PostgreSQL%2016-btree__gist-%234169E1?style=flat&logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
    <img src="https://img.shields.io/badge/Drizzle%20ORM-Neon-%23C5F74F?style=flat&logo=drizzle&logoColor=black" alt="Drizzle ORM" />
    <img src="https://img.shields.io/badge/Redis%207-Upstash%20TLS-%23DC382D?style=flat&logo=redis&logoColor=white" alt="Redis 7" />
    <img src="https://img.shields.io/badge/TanStack%20Query-v5-%23FF4154?style=flat&logo=reactquery&logoColor=white" alt="TanStack Query v5" />
    <img src="https://img.shields.io/badge/Vitest-7%20Passing-%236E9F18?style=flat&logo=vitest&logoColor=white" alt="Vitest 7 Passing" />
    <a href="https://github.com/abdul-rahman-0x/vertex-luxury-resort/actions/workflows/ci.yml">
      <img src="https://github.com/abdul-rahman-0x/vertex-luxury-resort/actions/workflows/ci.yml/badge.svg" alt="Vertex CI" />
    </a>
  </p>
</div>

---

## Table of Contents

- [Why Vertex](#why-vertex)
- [How the Booking Engine Works](#how-the-booking-engine-works)
  - [Suite Availability & 10-Minute Checkout Holds](#1-suite-availability--10-minute-checkout-holds)
  - [Dining Reservations & Self-Serve Stay Management](#2-dining-reservations--self-serve-stay-management)
  - [In-Browser Server-Verified PDF Receipts](#3-in-browser-server-verified-pdf-receipts)
- [Transactional Lifecycle & Concurrency Flow](#transactional-lifecycle--concurrency-flow)
- [Architecture & Concurrency Guarantees](#architecture--concurrency-guarantees)
- [Testing & CI Pipeline](#testing--ci-pipeline)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Roadmap](#roadmap)
- [License](#license)
- [Author](#author)

---

## Why Vertex

Most hospitality platforms fall into one of two traps: static brochure sites with mocked booking forms, or brittle reservation backends where two guests clicking "Confirm" on the last available suite in the same second trigger silent double-bookings, stale client-side pricing, or duplicate charges on flaky network retries.

**Vertex** pairs an editorial luxury coastal resort experience with a **transactional, race-condition-proof reservation engine**:

- **For Guests:** Live suite availability, transparent multi-night pricing, a locked **10-minute checkout window** with countdown, instant **jsPDF** booking receipts, and self-serve lookup & cancellation on `/my-reservations`.
- **For Engineering Reliability:** Concurrency is enforced inside **PostgreSQL** and **Redis**—never in fragile client-side checks—ensuring zero overlapping stays, zero duplicate retry bookings, and automatic lock release on hold expiration or cancellation.

---

## How the Booking Engine Works

### 1. Suite Availability & 10-Minute Checkout Holds
- **Live Inventory & Capacity Filtering (`GET /api/rooms/availability`):** Automatically sweeps expired checkout holds, checks PostgreSQL `daterange` overlaps, enforces suite guest capacity (`maxGuests`), and computes authoritative stay totals (`nights × pricePerNightCents`) on the server.
- **Exclusive Checkout Lock (`POST /api/bookings/hold`):** Selecting a suite acquires a **10-minute Redis TTL lock** (`SET ... NX EX 600`) paired with a `HELD` ledger record in PostgreSQL, giving the guest a live `MM:SS` countdown while protecting the suite from concurrent checkouts.
- **TanStack Query Synchronization:** Availability queries automatically refresh on window focus and poll during active suite selection, invalidating caches across mutations.

### 2. Dining Reservations & Self-Serve Stay Management
- **Advisory-Locked Dining Seatings (`POST /api/bookings/dining`):** Serializes concurrent table reservations per `(date, timeSlot)` using PostgreSQL `pg_advisory_xact_lock`, enforcing the 24-guest seating cap atomically.
- **My Reservations Portal (`/my-reservations`):** Guests look up suite and dining reservations by email or reference code (`VTX-...` / `VTXD-...`), inspect verified totals and status badges (`CONFIRMED` / `CANCELLED`), and cancel stays—immediately freeing date ranges in PostgreSQL.

### 3. In-Browser Server-Verified PDF Receipts
- **Zero Server Compute Overhead (`generateBookingPDF.ts`):** Uses `jsPDF` to render an itemized, branded PDF receipt (`Vertex-Receipt-VTX-XXXXXX.pdf`) directly in the browser from the server-verified booking ledger, available immediately after confirmation and anytime from `/my-reservations`.

---

## Transactional Lifecycle & Concurrency Flow

```mermaid
sequenceDiagram
    actor Guest
    participant Web as React + TanStack Query
    participant API as Express.js REST API
    participant Redis as Redis 7 (Upstash)
    participant PG as PostgreSQL 16 (btree_gist)

    Guest->>Web: Select check-in, check-out & party size
    Web->>API: GET /api/rooms/availability
    API->>PG: Sweep expired holds + check daterange overlaps
    PG-->>API: Available suites & authoritative totals
    API-->>Web: RoomAvailabilityDto[]

    Guest->>Web: Click "Hold Suite & Continue"
    Web->>API: POST /api/bookings/hold
    API->>PG: INSERT status='HELD' (GiST exclusion check)
    alt Overlapping HELD or CONFIRMED dates exist
        PG-->>API: SQLSTATE 23P01 (exclusion_violation)
        API-->>Web: 409 Conflict (BOOKING_CONFLICT)
    else Dates are free
        API->>Redis: SET hold:{token} NX EX 600
        API-->>Web: 201 Created (holdToken + 10:00 countdown)
        Guest->>Web: Enter guest details & click Confirm
        Web->>API: POST /api/bookings (holdToken + Idempotency-Key)
        API->>Redis: Verify active hold:{token}
        API->>PG: Tx: HELD -> CONFIRMED + save Idempotency-Key
        API->>Redis: DEL hold:{token}
        API-->>Web: 201 Created (VTX-XXXXXX)
        Web->>Guest: Download itemized jsPDF receipt
    end

    Note over Guest,PG: Cancelling via PATCH /api/bookings/:ref/cancel marks status='CANCELLED' and releases the GiST date lock immediately.
```

---

## Architecture & Concurrency Guarantees

Vertex runs as a strict TypeScript **Bun monorepo** (`apps/web`, `apps/api`, `packages/shared`) with end-to-end Zod contracts:

- **Database-Level Double-Booking Prevention (`btree_gist`):** Enforces a PostgreSQL GiST exclusion constraint directly on the `bookings` table (`EXCLUDE USING gist (room_id WITH =, daterange(check_in, check_out, '[)') WITH &&) WHERE (status IN ('HELD', 'CONFIRMED'))`) plus `CHECK (check_out > check_in)`. Half-open `[)` range semantics allow back-to-back check-in on the previous guest's check-out date while rejecting any true overlap with `409 BOOKING_CONFLICT`.
- **Idempotent Checkout (`Idempotency-Key`):** `POST /api/bookings` hashes normalized payloads with **SHA-256** and stores responses in `idempotency_keys` (24-hour TTL). Identical retries replay `200 OK` without duplicate bookings; reusing a key with a modified payload returns `409 IDEMPOTENCY_KEY_REUSED`.
- **Server-Authoritative Pricing & Validation:** Client-submitted totals are never accepted; pricing is calculated strictly from database rates and shared `@vertex/shared` Zod schemas.
- **Production Hardening:** Express `trust proxy`, `helmet` security headers, strict origin CORS, Redis-backed IP rate limiting (`429 RATE_LIMITED` with `Retry-After`), and graceful `SIGINT`/`SIGTERM` pool shutdown.

---

## Testing & CI Pipeline

- **7 Integration Tests Against Live PostgreSQL 16 + Redis 7 (`apps/api/src/tests/concurrency.test.ts`):**
  1. **Room Double-Booking Race (`Promise.all`):** 10 concurrent `POST /api/bookings` requests for identical dates → **1 wins (`201`)**, **9 fail (`409 BOOKING_CONFLICT`)**.
  2. **Checkout Hold Race (`Promise.all`):** 5 concurrent `POST /api/bookings/hold` requests → **1 wins (`201`)** with verified Redis TTL (`<= 600s`), **4 fail (`409 BOOKING_CONFLICT`)**.
  3. **Idempotency Replay & Guard:** Identical `Idempotency-Key` replay returns `200 OK`; mutated payload returns `409 IDEMPOTENCY_KEY_REUSED`.
  4. **Server Pricing & Cancel Release:** Verifies authoritative multi-night billing and confirms cancellation immediately restores availability.
  5. **Dining Advisory Lock Race (`Promise.all`):** 5 concurrent 6-guest dining requests for the same slot → **4 win (`24` guests)**, **1 fails (`409 DINING_SLOT_FULL`)**.
  6. **Half-Open Interval `[)` & Capacity Guard:** Proves back-to-back checkout/check-in succeeds (`201`) while exceeding `maxGuests` returns `400 GUEST_CAPACITY_EXCEEDED`.
  7. **Hold Finalization & Expired Hold Sweep:** Verifies `holdToken` confirmation cleans up Redis keys and expired holds return `409 HOLD_EXPIRED` while releasing dates for new guests.
- **GitHub Actions CI (`.github/workflows/ci.yml`):** Spins up `postgres:16-alpine` and `redis:7-alpine` healthchecked containers and runs `@vertex/shared` + `@vertex/api` typechecks, `@vertex/web` ESLint + Vite build, Drizzle migrations, seed, and Vitest integration tests on every push/PR to `main`.

```bash
bun --filter @vertex/api test   # Run all 7 live Postgres + Redis concurrency tests
```

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Monorepo & Runtime** | Bun Workspaces, TypeScript (Strict Mode) |
| **Frontend** | React 18, Vite, Tailwind CSS, shadcn/ui (Radix), React Hook Form, TanStack Query v5 |
| **Backend API** | Express.js, Helmet, CORS, Zod (`@vertex/shared` contracts) |
| **Database & ORM** | PostgreSQL 16 (`btree_gist` + advisory locks), Drizzle ORM, Neon Serverless Postgres |
| **Cache & Locks** | Redis 7 (`ioredis`, `NX EX 600` holds & rate limiting), Upstash Redis (TLS) |
| **PDF Generation** | jsPDF (Client-side itemized receipts) |
| **Testing & CI** | Vitest, Supertest, Docker Compose, GitHub Actions |
| **Deployment** | Vercel (`apps/web`), Render Docker (`apps/api`), Neon (Postgres), Upstash (Redis) |

---

## Project Structure

```text
vertex-luxury-resort/
├── .github/workflows/ci.yml              # CI: Postgres + Redis services, typecheck, lint, build & Vitest
├── docker-compose.yml                    # Local PostgreSQL 16 + Redis 7 with healthchecks
├── vercel.json                           # Monorepo frontend build & SPA rewrite config
├── package.json                          # Bun workspace scripts
├── packages/
│   └── shared/                           # @vertex/shared: Zod schemas & API DTO contracts
│       └── src/
│           ├── schemas/                  # room.schema.ts, booking.schema.ts
│           └── types/api.types.ts
├── apps/
│   ├── api/                              # @vertex/api: Express.js + Drizzle + Redis REST server
│   │   ├── Dockerfile                    # Production Bun container image
│   │   ├── drizzle.config.ts
│   │   ├── vitest.config.ts
│   │   └── src/
│   │       ├── config/                   # Zod env validation, pg Pool, ioredis client
│   │       ├── db/                       # Schema, migrations (btree_gist lock), seed
│   │       ├── middleware/               # Zod validator, PG 23P01->409 errorHandler, Redis rateLimiter
│   │       ├── modules/
│   │       │   ├── rooms/                # Availability queries & server-authoritative pricing
│   │       │   └── bookings/             # Holds, idempotent checkout, dining locks, lookup & cancel
│   │       ├── tests/concurrency.test.ts # 7 live Postgres + Redis concurrency tests
│   │       ├── app.ts
│   │       └── server.ts
│   └── web/                              # @vertex/web: Vite + React 18 SPA
│       └── src/
│           ├── components/BookingModal.tsx   # Suite hold countdown, dining & checkout modal
│           ├── hooks/useBookingQueries.ts    # TanStack Query hooks & cache invalidation
│           ├── lib/api-client.ts             # Typed REST client + Idempotency-Key support
│           ├── lib/generateBookingPDF.ts     # Itemized jsPDF booking receipt generator
│           └── pages/MyReservations.tsx      # Email/Ref lookup, PDF download & cancel flow
```

---

## Getting Started

### 1. Prerequisites
- **Bun 1.3+** (`curl -fsSL https://bun.sh/install | bash`)
- **Docker & Docker Compose**

### 2. Clone & Install
```bash
git clone https://github.com/abdul-rahman-0x/vertex-luxury-resort.git
cd vertex-luxury-resort
bun install
```

### 3. Configure Environment & Boot Infrastructure
```bash
cp .env.example .env
docker compose up -d
```

### 4. Migrate & Seed PostgreSQL
```bash
bun --filter @vertex/api db:migrate
bun --filter @vertex/api db:seed
```

### 5. Run Locally
Start the Express API (`:4000`) and Vite Frontend (`:8080`) in separate terminals (or run both together):
```bash
bun run dev:api
bun run dev:web
```
Open `http://localhost:8080` in your browser.

---

## Roadmap

- [x] Full-stack Bun monorepo (`apps/web`, `apps/api`, `packages/shared`) with Docker Compose.
- [x] PostgreSQL `btree_gist` range-exclusion locks, Redis 10-minute holds, and `Idempotency-Key` checkout.
- [x] `/my-reservations` server lookup, cancellation, and itemized `jsPDF` receipt downloads.
- [x] 7 Vitest + Supertest concurrency integration tests & GitHub Actions CI.
- [ ] Stripe PaymentIntent checkout integration for online deposit capture.
- [ ] Transactional confirmation & cancellation emails via Resend.

---

## License

Distributed under the [MIT License](LICENSE).

---

## Author

Crafted by **[Abdul Rahman](https://github.com/abdul-rahman-0x)**

