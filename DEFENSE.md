# Defence notes

## What it does

`Le_Booker-v1` is a lab-booking web app for university teachers. A teacher signs in with their institutional email/password or Google account, views all labs with their capacities and hardware specs, and books or cancels 1-hour timeslots without double-booking conflicts.

## The three files I will open

1. `src/services/bookingsService.js`, because it enforces the core domain rules—validating lab IDs, dates, and `8..17` hour slots, rejecting duplicate bookings with `409 Conflict` (including PostgreSQL `23505` race conditions), and restricting cancellations to the booking owner (`403 Forbidden`).
2. `src/app.js`, because it shows the strict boundary between HTTP transport and services: session cookies/Bearer tokens are resolved once into `req.teacher`, `requireApiAuth` gates `/api/labs`, `/api/bookings`, and `/api/chat`, and `AppError` exceptions map cleanly to HTTP status codes without leaking SQL or stack traces.
3. `mcp-server/server.js`, because it demonstrates the second front door into the same system: `lab_list`, `lab_availability`, and `lab_booking` call `labsService` and `bookingsService` directly with zero SQL, authenticating `lab_booking` via `MCP_TOKEN` so MCP callers obey identical rules.

## Decisions I can defend

- **Stack:** Node.js with Express 5, PostgreSQL (`pg`), and plain HTML/CSS/vanilla JS (`public/`). I rejected a heavy frontend framework or ORM because plain Express + parameterized SQL + vanilla modules keep the request waterfall tiny, avoid build-step drift, and satisfy the course constraints directly. I would reconsider if the UI grew into complex multi-view client state.
- **Where the rules live:** All business rules live in `src/services/` (`authService.js`, `labsService.js`, `bookingsService.js`, `classSuggestionService.js`, `chatService.js`), while `src/routes/` only translates HTTP inputs/outputs and `src/data/` only runs parameterized SQL. I rejected putting validation in route handlers or SQL triggers alone because both HTTP and MCP share `src/services/`.
- **Authentication and authorization:** Local sign-in uses `bcryptjs` password hashes; Google sign-in uses server-side OAuth2 authorization code exchange, refuses unverified Google emails (`403`), and links existing accounts by verified email/Google ID without creating duplicate `teachers` rows. Sessions live in PostgreSQL (`sessions`) behind `httpOnly`, `sameSite: 'lax'` cookies, and only the booking creator may cancel their booking (`403`).
- **The model, and why that one:** Gemini 2.5 Flash (`gemini-2.5-flash`) is called from one module (`src/services/classSuggestionService.js`) for both class-type suggestions (`suggestClassForLab`) and the floating Lab Assistant (`chatService.js`). It has a free tier with low latency, `10000ms` `AbortController` timeouts, deterministic rule-based fallbacks, and strict output validation against real lab/slot data before anything is shown or saved.
- **What the MCP server exposes, and what it deliberately does not:** It exposes read-only `lab_list` and `lab_availability` plus authenticated `lab_booking` (`MCP_TOKEN`). It deliberately does not expose admin writes, raw SQL queries, or unauthenticated bookings so no caller can bypass service validation.
- **The database shape:** Three numbered SQL migrations (`001_create_labs.sql`, `002_create_teachers_and_bookings.sql`, `003_seed_second_teacher.sql`) define `labs`, `teachers`, `sessions`, and `booked`, with a uniqueness constraint preventing overlapping bookings on `(lab_id, booking_date, slot_hour)`.

## How I know it works

- `npm run coverage` passes **25/25** tests across `tests/acceptance.test.js` (`AC-1` through `AC-12`), `tests/data-layer.test.js`, `tests/labs-migration.test.js`, `tests/r1-xss.test.js`, and `tests/services-coverage.test.js`, achieving **100.00% line, branch, and function coverage** in `src/services/**` and **95.87% line coverage** across `src/**`.
- Coverage proves no service branch was skipped, though tests use an in-memory store (`tests/helpers/memoryStore.js`) and fake Gemini/OAuth clients rather than live PostgreSQL or external APIs; live deployment health was checked separately against `https://le-booker-v1.onrender.com/health` (`200 OK`).

## What is wrong with it

Ranked from highest to lowest risk (see `READINESS.md` and `REVIEW.md`):

1. **Medium — Missing OAuth `state` nonce (`R2`):** Google OAuth login does not yet bind and verify a random `state` parameter against login CSRF.
2. **Medium — Session cookie lacks `Secure` flag (`R3`):** `authRoutes.js` should set `secure: true` behind HTTPS in production.
3. **Medium — No CSRF token / `Origin` check (`R4`):** Mutating routes rely solely on `sameSite: 'lax'`.
4. **Medium — MCP `lab_availability` exposes `bookedByName` unauthenticated (`R7`):** Unlike `GET /api/labs/:id`, the MCP tool does not strip teacher names for unauthenticated callers.
5. **Low–Medium — No rate limiting (`R5`):** `/api/auth/login` and the Gemini endpoints have no request throttling.
6. **Low — Direct `.html` static serving (`R6`) & live screenshot/empty-state evidence (`docs/UI.md`):** `/labs.html` serves static HTML without redirecting (`API` routes still return `401`), and live empty-state screenshots remain to be captured.

## The thing in this repository I did not write and cannot explain

Parts of the course-provided scaffolding—specifically the internal Node experimental coverage runner behavior and some regex edge cases inside `checks/lib.mjs`—were supplied by the template rather than written from scratch; I verified how the checks evaluate `SPEC.md`, `READINESS.md`, `REVIEW.md`, and `DEFENSE.md` by reading `checks/*.mjs` before relying on them.
