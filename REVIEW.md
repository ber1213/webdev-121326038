# Adversarial Review (`REVIEW.md`)

## Findings Summary

| ID | Surface | Finding | Severity | Verdict | Evidence |
| --- | --- | --- | --- | --- | --- |
| R1 | UI / XSS | Stored XSS via `innerHTML` with `bookedByName` | High | confirmed | `public/lab.js:78-80`, `src/services/authService.js:83-89` |
| R2 | Auth / OAuth | Missing OAuth `state` parameter (Login CSRF) | Medium | confirmed | `src/routes/authRoutes.js:46-54,57-76` |
| R3 | Auth / Cookies | Session cookie lacks the `Secure` flag | Medium | confirmed | `src/routes/authRoutes.js:11-15,77-81` |
| R4 | Authorization / CSRF | No CSRF token or `Origin` check on mutating API routes | Medium | confirmed | `src/app.js:21-39`, `src/routes/bookingsRoutes.js:6-31` |
| R5 | Auth / Model | No rate limiting on login or Gemini endpoints (`suggest-class`, `/api/chat`) | Low–Medium | confirmed | `src/routes/authRoutes.js:7-20`, `src/routes/labsRoutes.js:25-33`, `src/routes/chatRoutes.js:9-24` |
| R6 | UI / Routing | Direct static HTML access (`/labs.html`, `/lab.html`) bypasses page auth redirect | Low | confirmed | `src/app.js:64-72` |
| R7 | MCP Server / Authorization | `lab_availability` is callable without `MCP_TOKEN` and exposes `bookedByName` / `bookedByTeacherId` | Medium | confirmed | `mcp-server/server.js:147-155`, `src/app.js:54` |
| R8 | Data / SQL | Potential SQL injection in data layer | High | false positive | `src/data/*.js` uses parameterized `$1, $2` queries |
| R9 | Auth / Google | Account takeover via unverified Google email | High | false positive | `src/services/authService.js:44-46` rejects `emailVerified === false` with `403` |
| R10 | Authorization / IDOR | Unauthorized booking cancellation (`DELETE /api/bookings/:id`) | High | false positive | `src/services/bookingsService.js:63-65` enforces `booking.teacherId === teacherId` (`403`) |

---

## Detailed Findings

### R1 · Stored XSS via `innerHTML` with `bookedByName` (UI)
- **Verdict:** confirmed
- **Severity:** High
- **Evidence:** `public/lab.js` (lines 78–80), `src/services/authService.js` (lines 83–89)
- **How it could be abused:** `profile.name` from Google userinfo is stored unescaped in `teachers.name`, and `renderSlots` interpolates `slot.bookedByName` into `info.innerHTML`. A teacher whose Google display name contains `<img src=x onerror=...>` can execute arbitrary JavaScript in the browser of any signed-in teacher who opens that lab's date, allowing authenticated `fetch('/api/bookings', ...)` calls on their behalf (though `session_token` itself is `httpOnly`).
- **How to verify:** Insert or update a teacher row with `name = '<img src=x onerror=alert(1)>'`, create a booking as that teacher, and open `/labs/1` for that date; the alert fires.

### R2 · Missing OAuth `state` parameter (Login CSRF)
- **Verdict:** confirmed
- **Severity:** Medium
- **Evidence:** `src/routes/authRoutes.js` (lines 46–54 and 57–76)
- **How it could be abused:** `GET /api/auth/google` does not generate or store a random `state` nonce, and `GET /api/auth/google/callback` does not validate `req.query.state`. An attacker can start OAuth with their own Google account, capture the unused callback URL (`/api/auth/google/callback?code=...`), and trick a victim into visiting it—logging the victim into the attacker's account.
- **How to verify:** Request `GET /api/auth/google` without following redirects and inspect the `Location` header: `state=` is absent.

### R3 · Session cookie lacks the `Secure` flag
- **Verdict:** confirmed
- **Severity:** Medium
- **Evidence:** `src/routes/authRoutes.js` (lines 11–15 and 77–81)
- **How it could be abused:** Both `POST /login` and `GET /google/callback` set `session_token` with `{ httpOnly: true, sameSite: 'lax', path: '/' }` and omit `secure: true`. Any plain `http://` request to the host (e.g. via downgrade or mistyped URL on a shared network) would send the session token in cleartext.
- **How to verify:** Sign in on the live HTTPS Render URL and inspect the `Set-Cookie` response header in DevTools; `; Secure` is missing.

### R4 · No CSRF token or `Origin` check on mutating API routes
- **Verdict:** confirmed
- **Severity:** Medium
- **Evidence:** `src/app.js` (lines 21–39), `src/routes/bookingsRoutes.js` (lines 6–31)
- **How it could be abused:** Cookie-authenticated endpoints (`POST /api/bookings`, `DELETE /api/bookings/:id`, `POST /api/labs/:id/suggest-class`, `POST /api/chat`, `POST /api/auth/logout`) rely solely on `sameSite: 'lax'` rather than a CSRF token or `Origin` check. Older browsers or same-site sibling subdomains could trigger state-changing requests.
- **How to verify:** Send `POST /api/bookings` with a valid `Cookie: session_token=...` and `Origin: https://evil.example`; the request succeeds with `201`.

### R5 · No rate limiting on login or Gemini model endpoints
- **Verdict:** confirmed
- **Severity:** Low–Medium
- **Evidence:** `src/routes/authRoutes.js` (lines 7–20), `src/routes/labsRoutes.js` (lines 25–33), `src/routes/chatRoutes.js` (lines 9–24)
- **How it could be abused:** Unlimited requests can be sent to `POST /api/auth/login` (brute-forcing local passwords) or `POST /api/labs/:id/suggest-class` and `POST /api/chat` (exhausting the free-tier `GEMINI_API_KEY` quota).
- **How to verify:** Send 20 rapid `POST /api/auth/login` requests with wrong passwords; all return `401` with no `429`.

### R6 · Direct static HTML access bypasses page auth redirect (UI / Routing)
- **Verdict:** confirmed
- **Severity:** Low
- **Evidence:** `src/app.js` (lines 64–72)
- **How it could be abused:** `express.static(PUBLIC_DIR)` on line 72 serves `/labs.html` and `/lab.html` directly with `200 OK` if requested by filename, bypassing `requirePageAuth` on `/labs` and `/labs/:id`. No database data is exposed because `/api/labs` still returns `401`.
- **How to verify:** Run `curl -i http://localhost:3000/labs.html` without cookies; it returns `200 OK` instead of `302` to `/login`.

### R7 · MCP `lab_availability` leaks booking teacher names without authentication
- **Verdict:** confirmed
- **Severity:** Medium
- **Evidence:** `mcp-server/server.js` (lines 147–155), `src/services/labsService.js` (lines 47–48), `src/app.js` (line 54)
- **How it could be abused:** On the HTTP API, `GET /api/labs/:id` is gated by `requireApiAuth`, so unauthenticated callers cannot see `bookedByName` or `bookedByTeacherId`. In `mcp-server/server.js`, `lab_availability` does not call `requireCaller(token)` and serializes `labsService.getLabDetails(...)` directly, exposing teacher names and IDs for booked slots to unauthenticated MCP callers.
- **How to verify:** Invoke `tools/call` for `lab_availability` with `MCP_TOKEN` unset; `result.isError` is `false` and `bookedByName` is present in the JSON payload.

---

## Re-checked and Withdrawn (False Positives)
- **R8 · SQL injection in `src/data/*.js`:** Checked all queries in `labsData.js`, `teachersData.js`, `sessionsData.js`, and `bookingsData.js`—all use parameterized `$1, $2` bindings. **Verdict: false positive.**
- **R9 · Account takeover via unverified Google email:** Checked `src/services/authService.js` (lines 44–46)—`if (!emailVerified)` throws `403` before `findByEmail` or `linkGoogleId`. **Verdict: false positive.**
- **R10 · IDOR on booking cancellation:** Checked `src/services/bookingsService.js` (lines 63–65)—`booking.teacherId !== teacherId` throws `403` in the service layer. **Verdict: false positive.**

---

## Precision per pass

- **Pass 1 (Automated / security scan across `src/` and `public/`):** 10 candidate issues investigated; 7 confirmed (`R1`–`R7`), 3 false positives (`R8`–`R10`) → **70% precision (7/10)**.
- **Pass 2 (UI, model, and MCP parity check):** Confirmed `R1` (UI `innerHTML`), `R5` (model endpoints `suggest-class` and `/api/chat`), `R6` (static `.html` routing), and newly surfaced `R7` (MCP `lab_availability` leaking `bookedByName` without auth).

## What no agent found

- No automated pass caught the UX/accessibility contrast gap check requirement in `docs/UI.md` or the mismatch between `mcp-server/server.js` returning `bookedByName` unauthenticated while `src/app.js` hides `/api/labs/:id` behind `requireApiAuth`—both were found by manual cross-layer review of `SPEC.md` against `mcp-server/server.js` and `public/`.

## Replies

- **R1 (Stored XSS in `public/lab.js`):** Fixed. Added failing regression test in `tests/r1-xss.test.js` (`2e13578`) and replaced `info.innerHTML` with `document.createElement` + `.textContent` (`6d4c769`).
- **R2–R4 (OAuth `state`, `Secure` cookie flag, CSRF `Origin` check):** Confirmed; tracked as open medium-risk items pending explicit approval to modify authentication/session rules (`AGENTS.md`).
- **R5 (Rate limiting):** Confirmed; tracked in `READINESS.md` (`Known gaps`).
- **R6 (Direct `.html` static serving):** Confirmed low severity; API endpoints remain gated by `requireApiAuth` (`401`).
- **R7 (MCP `lab_availability` exposing `bookedByName`):** Confirmed; queued to strip `bookedByTeacherId`/`bookedByName` for unauthenticated callers or gate `lab_availability` behind `requireCaller(token)`.
