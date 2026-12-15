# Production Readiness (`READINESS.md`)

## Live URL

- **Deployed URL:** `https://le-booker-v1.onrender.com` (also declared in `course.json`).
- **How I checked:**
  - Ran `node checks/ex4.mjs`: `GET https://le-booker-v1.onrender.com/health` returned `200 OK` (`13s` on cold wake-up from Render free-tier sleep; `192ms` once warm).
  - Measured `GET /login` (`200 OK`, `1549B`, `61ms`), `GET /styles.css` (`200 OK`, `5141B`, `58ms`), and `GET /login.js` (`200 OK`, `1650B`, `56ms`).

## Environment variables

| Variable | Required | Purpose | Where configured |
| --- | --- | --- | --- |
| `PORT` | Optional (default `3000`) | HTTP listen port | Render / `.env` |
| `DATABASE_URL` | Yes | PostgreSQL connection string for `pg` pool and migrations | Render secret / `.env` |
| `SESSION_SECRET` | Optional (configured in `.env.example`) | Session signing/config secret | Render secret / `.env` |
| `PUBLIC_BASE_URL` | Required for Google OAuth | Base URL used to build OAuth redirect URI | Render env / `.env` |
| `GOOGLE_CLIENT_ID` | Required for Google OAuth | Google OAuth 2.0 client ID | Render secret / `.env` |
| `GOOGLE_CLIENT_SECRET` | Required for Google OAuth | Google OAuth 2.0 client secret | Render secret / `.env` |
| `GEMINI_API_KEY` | Optional (has fallback) | Google AI Studio key for Gemini 2.5 Flash | Render secret / `.env` |
| `MODEL_NAME` | Optional (default `gemini-2.5-flash`) | Gemini model name override | Render env / `.env` |
| `MCP_TOKEN` | Required for authenticated MCP tool (`lab_booking`) | Bearer/session token resolved to a teacher | Local MCP client env |

- **How I checked:** Compared `src/server.js`, `src/routes/authRoutes.js`, `src/services/labsService.js`, `src/services/chatService.js`, `mcp-server/server.js`, and `.env.example`.

## What happens when things fail

- **PostgreSQL unavailable / missing `DATABASE_URL`:** `src/server.js` throws on boot and exits non-zero; during requests, unhandled DB errors are caught by the Express error handler in `src/app.js` and return `500` with `{ error: "An unexpected server error occurred. Please try again." }` (never leaking SQL or stack traces).
- **Gemini key missing, `429` rate limit, or timeout (`10000ms` `AbortController`):** Both `suggestClassForLab` (`src/services/classSuggestionService.js`) and `chatService.reply` (`src/services/chatService.js`) catch the error/abort and return deterministic rule-based fallbacks so the booking UI continues working normally.
- **Google OAuth failure or unverified email:** `authService.exchangeGoogleCode` returns `401`; `authService.loginWithGoogleProfile` returns `403` if `email_verified` is false; `GET /api/auth/google/callback` redirects to `/login` when `?code` is missing or returns JSON error status on failure.
- **How I checked:** Tested all service failure/timeout/fallback branches in `tests/services-coverage.test.js` (`npm run coverage` passes 24/24 tests with 100% branch coverage on `src/services/**`).

## The four states

- **Loading:** Initial `#status-banner` displays `"Loading labs..."` / `"Loading lab timeslots..."`; the AI suggestion button shows `"Thinking..."` and the chat bubble shows `"Thinking..."` while awaiting responses.
- **Empty:** On `/labs`, an empty lab list displays `"No labs are configured yet. Ask an administrator to add labs to the database."` On `/labs/:id`, an empty slot list displays `"No timeslots are available for this date. Choose another date above."`
- **Error:** Every screen renders human-readable error banners (e.g., `"This lab is already booked"`, `"Could not reach the server. Please try again."`)—never raw stack traces or JSON dumps.
- **Success:** Booking/cancelling updates the slot list in place via `loadLabDetails()` and shows a green `.banner-success` confirmation without requiring a full page reload.
- **How I checked:** Inspected `public/login.js`, `public/labs.js`, `public/lab.js`, and `public/chat-bubble.js`, and verified error/success API flows in `tests/acceptance.test.js`.

## The request waterfall

Measured warm requests against `https://le-booker-v1.onrender.com` for the initial sign-in page (`GET /login`):

1. `GET /login` → `200` (`1549B`, `61ms`)
2. `GET /styles.css` → `200` (`5141B`, `58ms`)
3. `GET /login.js` → `200` (`1650B`, `56ms`)

Cold-start wake-up on Render free tier was measured at `13s` (`GET /health` via `node checks/ex4.mjs`). Once signed in, `/labs` loads `labs.html` → `styles.css` + `labs.js` + `chat-bubble.js` → `GET /api/labs`, and `/labs/:id` loads `lab.html` → `styles.css` + `lab.js` + `chat-bubble.js` → parallel `GET /api/auth/me` and `GET /api/labs/:id?date=...`.
- **How I checked:** Ran `fetch()` timing probes against `https://le-booker-v1.onrender.com` and inspected script dependencies in `public/login.html`, `public/labs.html`, and `public/lab.html`.

## Security

- **Password storage:** Passwords are hashed with `bcryptjs` (never stored or returned in plaintext).
- **Sessions & auth:** Session tokens are stored in `sessions` and sent in `httpOnly`, `sameSite: 'lax'` cookies; all `/api/labs`, `/api/bookings`, and `/api/chat` routes sit behind `requireApiAuth`.
- **SQL injection protection:** All SQL lives in `src/data/*.js` using parameterized `$1, $2, ...` queries via `pg`.
- **Authorization:** `bookingsService.cancelBooking` enforces `booking.teacherId === teacherId` (`403 Forbidden` otherwise).
- **How I checked:** Reviewed `src/app.js`, `src/routes/*.js`, `src/services/*.js`, and `src/data/*.js`; recorded open security gaps in `REVIEW.md`.

## Known gaps

Ranked from highest to lowest risk (see `REVIEW.md` for full details):

1. **High — Stored XSS via `innerHTML` in `public/lab.js` (`R1`):** `renderSlots()` interpolates `slot.bookedByName` into `info.innerHTML`, allowing script execution if a Google profile display name contains HTML/JS.
2. **Medium — Missing OAuth `state` parameter (`R2`):** `GET /api/auth/google` and callback do not validate a CSRF `state` nonce (login CSRF).
3. **Medium — Session cookie lacks `Secure` flag (`R3`):** `authRoutes.js` sets `session_token` without `secure: true` in production HTTPS.
4. **Medium — No CSRF token / `Origin` check on mutating routes (`R4`):** Relies solely on `sameSite: 'lax'`.
5. **Low–Medium — No rate limiting on login or AI endpoints (`R5`):** Allows brute-force attempts on `/api/auth/login` or quota exhaustion on Gemini endpoints.
6. **Low — Direct static HTML bypass (`R6`):** `express.static` serves `/labs.html` and `/lab.html` without redirecting signed-out users (API routes still return `401`).
7. **Low — Empty-state and live-browser evidence gaps:** Live UI screenshots and full browser contrast audits are still to be attached in `docs/UI.md`.

- **How I checked:** Audited `src/` and `public/` during adversarial review (`REVIEW.md`) and `checks/ex4.mjs`.

## The model feature in production

- **Provider & call sites:** Gemini 2.5 Flash (`gemini-2.5-flash`) is called exclusively from `src/services/classSuggestionService.js` (used by `suggestClassForLab` and `src/services/chatService.js`).
- **What data leaves vs stays inside the app:**
  - `suggestClassForLab` sends only lab seating capacity and hardware flags (`hasPcs`, `hasProjector`, `hasLargeScreen`, `hasWifi`).
  - `chatService.reply` sends the teacher's chat message, up to 6 recent chat turns, and anonymized lab specs + free hour integers (`8..17`). Teacher email, teacher name, teacher ID, booking owner names, and session tokens **never** leave the app, and prompts are never logged.
- **Cost estimate (checked 2026-12-15 against Google Gemini 2.5 Flash API pricing):**
  - Free tier on Google AI Studio is `$0` within rate limits.
  - Standard paid tier is `$0.30` per 1M input tokens and `$2.50` per 1M output tokens:
    - One `suggestClassForLab` call (~100 input + ~20 output tokens) costs roughly `$0.00008`.
    - One `chatService` call (~400 input + ~120 output tokens) costs roughly `$0.00042`.
- **When the provider is down or slow:** A `10000ms` timeout (`AbortController`), missing key, or HTTP `429`/error immediately triggers a deterministic rule-based fallback. Any model output is validated against `ALLOWED_CLASS_TYPES` or re-checked via `labsService.getLabDetails` (`verifyProposedBooking`), and bookings are never saved without explicit user confirmation.
- **How I checked:** Read `src/services/classSuggestionService.js` and `src/services/chatService.js`; verified fallback, invalid-output, and timeout paths in `tests/services-coverage.test.js`.

## The MCP server in production

- **Who may call tools:** Anyone with stdio access to `mcp-server/server.js` may call read-only tools (`find_lecture`, `list_lectures`, `lab_list`, `lab_availability`). Calling `lab_booking` requires a valid `MCP_TOKEN` resolved via `authService.getTeacherForToken(token)` and books strictly as that token's teacher.
- **Parity with HTTP API:** Every project MCP tool calls `labsService` or `bookingsService` directly with zero SQL in `mcp-server/server.js`, so identical validation and `409 Already Booked` rules apply.
- **How I checked:** Read `mcp-server/server.js` and verified `lab_list`, `lab_availability`, and `MCP_TOKEN` enforcement in `tests/acceptance.test.js` (`AC-5`) and `tests/services-coverage.test.js`.
