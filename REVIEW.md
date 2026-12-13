# Security Review (`REVIEW.md`)

## Findings

### R1 · Stored XSS via `innerHTML` with `bookedByName`
- **Status:** evidence
- **Severity:** High
- **File & line:** `public/lab.js` (lines 78–80), `src/services/authService.js` (lines 83–89)
- **How it could be abused:** `profile.name` from Google userinfo is stored unescaped in `teachers.name`, and `renderSlots` interpolates `slot.bookedByName` into `info.innerHTML`. A teacher whose Google display name contains `<img src=x onerror=...>` can execute arbitrary JavaScript in the browser of any signed-in teacher who opens that lab's date, allowing authenticated `fetch('/api/bookings', ...)` calls on their behalf (though `session_token` itself is `httpOnly`).
- **How to verify:** Insert or update a teacher row with `name = '<img src=x onerror=alert(1)>'`, create a booking as that teacher, and open `/labs/1` for that date; the alert fires.

### R2 · Missing OAuth `state` parameter (Login CSRF)
- **Status:** evidence
- **Severity:** Medium
- **File & line:** `src/routes/authRoutes.js` (lines 46–54 and 57–76)
- **How it could be abused:** `GET /api/auth/google` does not generate or store a random `state` nonce, and `GET /api/auth/google/callback` does not validate `req.query.state`. An attacker can start OAuth with their own Google account, capture the unused callback URL (`/api/auth/google/callback?code=...`), and trick a victim into visiting it—logging the victim into the attacker's account.
- **How to verify:** Request `GET /api/auth/google` without following redirects and inspect the `Location` header: `state=` is absent.

### R3 · Session cookie lacks the `Secure` flag
- **Status:** evidence
- **Severity:** Medium
- **File & line:** `src/routes/authRoutes.js` (lines 11–15 and 77–81)
- **How it could be abused:** Both `POST /login` and `GET /google/callback` set `session_token` with `{ httpOnly: true, sameSite: 'lax', path: '/' }` and omit `secure: true`. Any plain `http://` request to the host (e.g. via downgrade or mistyped URL on a shared network) would send the session token in cleartext.
- **How to verify:** Sign in on the live HTTPS Render URL and inspect the `Set-Cookie` response header in DevTools; `; Secure` is missing.

### R4 · No CSRF token or `Origin` check on mutating API routes
- **Status:** evidence
- **Severity:** Medium
- **File & line:** `src/app.js` (lines 16–28), `src/routes/bookingsRoutes.js` (lines 6–28)
- **How it could be abused:** Cookie-authenticated endpoints (`POST /api/bookings`, `DELETE /api/bookings/:id`, `POST /api/labs/:id/suggest-class`, `POST /api/auth/logout`) rely solely on `sameSite: 'lax'` rather than a CSRF token or `Origin` check. Older browsers or same-site sibling subdomains could trigger state-changing requests.
- **How to verify:** Send `POST /api/bookings` with a valid `Cookie: session_token=...` and `Origin: https://evil.example`; the request succeeds with `201`.

### R5 · No rate limiting on login or Gemini suggestion endpoints
- **Status:** evidence
- **Severity:** Low–Medium
- **File & line:** `src/routes/authRoutes.js` (lines 7–20), `src/routes/labsRoutes.js` (lines 25–33)
- **How it could be abused:** Unlimited requests can be sent to `POST /api/auth/login` (brute-forcing local passwords) or `POST /api/labs/:id/suggest-class` (exhausting the free-tier `GEMINI_API_KEY` quota).
- **How to verify:** Send 20 rapid `POST /api/auth/login` requests with wrong passwords; all return `401` with no `429`.

### R6 · Direct static HTML access bypasses page auth redirect
- **Status:** evidence
- **Severity:** Low (Informational)
- **File & line:** `src/app.js` (lines 64–71)
- **How it could be abused:** `express.static(PUBLIC_DIR)` on line 71 serves `/labs.html` and `/lab.html` directly with `200 OK` if requested by filename, bypassing `requirePageAuth` on `/labs` and `/labs/:id`. No database data is exposed because `/api/labs` still returns `401`.
- **How to verify:** Run `curl -i http://localhost:3000/labs.html` without cookies; it returns `200 OK` instead of `302` to `/login`.

---

## Re-checked and Withdrawn
- **SQL injection in `src/data/*.js`:** Checked all queries in `labsData.js`, `teachersData.js`, `sessionsData.js`, and `bookingsData.js`—all use parameterized `$1, $2` bindings. **Withdrawn.**
- **Account takeover via unverified Google email:** Checked `src/services/authService.js` (lines 45–52)—`if (!emailVerified)` throws `403` before `findByEmail` or `linkGoogleId`. **Withdrawn.**
- **IDOR on booking cancellation:** Checked `src/services/bookingsService.js` (lines 57–59)—`booking.teacherId !== teacherId` throws `403` in the service layer. **Withdrawn.**
