# Le_Booker-v1

<!-- Exercise 2. Write the non-goals first. Every acceptance criterion must be checkable in under a minute.
     Keep these headings exactly as they are: the self-checks look for them by name.
     The full target is on the course site under Resources → The course project. -->

## Project option
<!-- One line: lab booking, study groups, club events, or the own project the lecturer approved. -->
Lab booking.

## Goals
- A teacher signs in, sees all labs and its capacity.
- A teacher can book the lab when the timeslot is free.

## Non-goals
- No payments: every event is free.
- No email or push notifications: members check the site.
- No mobile app: one web UI that also works on a phone screen.

## Constraints
- Node with Express, PostgreSQL, plain HTML and JavaScript in the UI.
- Passwords are stored only as a hash, never as readable text.

## The model feature
<!-- Which model, which modality, and what it does for a user.
     Name three things or the check fails: the input it receives, the output it produces,
     and what happens when the model is slow, rate-limited or wrong. -->
- Model: Gemini 2.5 Flash, text, called exclusively via `src/services/classSuggestionService.js` (for class-type suggestions and for `src/services/chatService.js` powering the in-app Lab Assistant chat bubble).
- Input: For class suggestions, only the lab's seating capacity and hardware specs; for the Lab Assistant chat (`POST /api/chat`), the signed-in teacher's question, recent chat turns, and anonymized lab catalog/free-hour availability (no teacher email, name, or session token leaves the app, and prompts are never logged).
- Output: A suggested class type validated against a fixed list of allowed class types, or a grounded chat reply plus an optional `proposedAction` (`book`) verified against live lab/slot availability.
- When it fails: No key, a timeout, invalid output, or a 429 all return a deterministic rule-based fallback. Nothing is ever saved without the teacher explicitly confirming (pressing book or Confirm booking in the chat bubble), and any model-proposed booking for an invalid or already-booked slot is rejected against real data.

## Auth
<!-- Local sign-in plus at least one provider. Say how an account signing in both ways stays one account. -->
- Local: e-mail and password, stored as a bcrypt hash.
- Provider: Sign in with Google, the authorization-code flow, on the server.
- Linking: matched on Google's account id. An address Google has not marked as verified is never linked to an existing account.

## MCP tools
<!-- At least three tools your own MCP server exposes over this project's data.
     Each tool calls the same service functions the HTTP API calls, so the same rules apply.
     A description shorter than 20 characters is not a description. -->
| Tool | What it does | Who may call it |
| --- | --- | --- |
| `lab_list` | Lists all labs and their specs | anyone |
| `lab_availability` | Lists the available timeslots for the lab | anyone |
| `lab_booking` | Books the lab for a timeslot of 1 hour refusing one that is already booked | the token's owner |

## UI
<!-- Stack, and the three or more screens. The graded checklist lives in docs/UI.md. -->
Plain HTML, CSS, and vanilla JavaScript served by Express (`public/`). Three screens: sign in (`/login`), the list of all labs (`/labs`), and one lab with its specs, 1-hour timeslots, book/cancel actions, and AI class-type suggestion (`/labs/:id`), plus a floating Lab Assistant chat bubble (`public/chat-bubble.js`) on authenticated pages for read Q&A and confirm-to-book proposals. The checklist is in `docs/UI.md`.

## Architecture
<!-- Exercise 3. One request traced through every layer, naming the file for each one,
     plus one place where your own code does not match this layering. -->
Tracing `POST /api/bookings` (a teacher booking a 1-hour lab timeslot) from the browser to the database and back:
1. **Browser View (`public/lab.html`)**: Renders the lab details, date picker (`#booking-date`), `#slots-list`, and `#status-banner`.
2. **Browser State & REST Call (`public/lab.js`)**: Holds page state (`currentTeacherId`, `dateInput.value`, `labId`); `bookSlot()` sends `POST /api/bookings` via `fetch`, then refreshes state via `loadLabDetails()` (`GET /api/labs/:id`) and updates the DOM (`renderSlots`, `showBanner`).
3. **Middleware & HTTP Route (`src/app.js`, `src/routes/bookingsRoutes.js`)**: `src/app.js` resolves `req.teacher` via `authService.getTeacherForToken` and enforces `requireApiAuth` (`401` if signed out). `src/routes/bookingsRoutes.js` reads `{ labId, bookingDate, slotHour }`, calls `bookingsService.bookLab(...)`, and returns `201` (or passes `AppError` to the Express error handler).
4. **Service (`src/services/bookingsService.js`)**: Validates the teacher ID, lab ID, date format, and slot hour (`8..17`), verifies the lab exists via `labsData.getLabById`, checks for an existing booking, and throws `AppError(409, 'ALREADY_BOOKED', 'This lab is already booked')` on conflict (and enforces owner-only `403` in `cancelBooking`).
5. **Data (`src/data/bookingsData.js`)**: Executes the parameterized `INSERT INTO booked ... RETURNING ...` SQL query against PostgreSQL via the `pg` pool (`src/data/db.js`).

MCP requests (`mcp-server/server.js`) enter at the service layer: `lab_booking` authenticates `MCP_TOKEN` via `authService.getTeacherForToken` and calls `bookingsService.bookLab(...)` directly without writing SQL.

Where the codebase does not strictly follow `routes/ -> services/ -> data/`: `src/services/classSuggestionService.js` (`suggestClassForLab`) has no `data/` file because it reads no database table (only calls Gemini / deterministic fallback), and `src/routes/authRoutes.js` (`GET /me`) returns `req.teacher` directly because `src/app.js` already resolved the session in middleware. Both are intentional and kept as-is to avoid empty pass-through wrappers.

## Acceptance criteria
<!-- Every criterion carries an id. A test proves it by naming that id in its title, for example
     test('AC-3 a booking that overlaps another is refused with 409', ...).
     Say who acts, what they see, and what must be true in the database. -->
- [AC-1] A signed-in teacher who opens `/labs` sees only list of all labs.
- [AC-2] A signed-in teacher who books already booked lab sees the message "This lab is already booked" and no new row appears in the `booked` table.
- [AC-3] A signed-in teacher who opens a lab sees the lab's specs and available timeslots.
- [AC-4] A lab that is already booked, but the book button is pressed gets 409 and no new row appears in the 'booked' table.
- [AC-5] The MCP tool `lab_booking` refuses an already booked lab with the same message the API returns.
- [AC-6] Cancelling a booking frees the lab, and the lab accepts a new booking immediately.
- [AC-7] A signed-in teacher who books an available one-hour timeslot sees a confirmation, and one matching row appears in the `booked` table.
- [AC-8] A signed-in teacher who opens a lab sees its seat capacity and whether it has PCs, a projector, a large screen and WiFi, matching the lab's stored specs.
- [AC-9] Signing in with Google using an address that already has a password account signs into that account: no second row appears in `teachers`.

### Slice 1: sign-in and <list screen>
- [AC-10] A user who opens `/labs` without signing in lands on `/login` instead.
- [AC-11] After signing in with a seeded account, `/labs` shows the list of labs, each with its number, specs and available timeslots.
- [AC-12] Deleting a booking row in the database and reloading `/labs` removes that booking the lab.
- [AC-13] Booking a timeslot that has already passed is refused with 400 ("Cannot book a timeslot that has already passed.") via the HTTP API and MCP `lab_booking`, and no row appears in `booked`.

## Traceability
<!-- Filled in from Exercise 3 onward: each AC id, and the test that names it. -->
| Criterion | Test |
| --- | --- |
| AC-1 | `tests/acceptance.test.js` (`AC-1 A signed-in teacher who opens /labs sees only list of all labs`) |
| AC-2 | `tests/acceptance.test.js` (`AC-2 A signed-in teacher who books already booked lab sees "This lab is already booked" and no new row appears in booked`) |
| AC-3 | `tests/acceptance.test.js` (`AC-3 A signed-in teacher who opens a lab sees the lab specs and available timeslots`) |
| AC-4 | `tests/acceptance.test.js` (`AC-4 A lab that is already booked gets 409 and no new row appears in booked`) |
| AC-5 | `tests/acceptance.test.js` (`AC-5 The MCP tool lab_booking refuses an already booked lab with the same message the API returns`) |
| AC-6 | `tests/acceptance.test.js` (`AC-6 Cancelling a booking frees the lab, and the lab accepts a new booking immediately`) |
| AC-7 | `tests/acceptance.test.js` (`AC-7 A signed-in teacher who books an available 1-hour timeslot sees confirmation and one row appears in booked`) |
| AC-8 | `tests/acceptance.test.js` (`AC-8 A signed-in teacher who opens a lab sees seat capacity and PCs, projector, large screen, WiFi`) |
| AC-9 | `tests/acceptance.test.js` (`AC-9 Signing in with Google using an existing password account email signs into that account with no second row`) |
| AC-10 | `tests/acceptance.test.js` (`AC-10 A user who opens /labs without signing in lands on /login instead`) |
| AC-11 | `tests/acceptance.test.js` (`AC-11 After signing in with seeded account, /labs shows labs with number, specs, and available timeslots`) |
| AC-12 | `tests/acceptance.test.js` (`AC-12 Deleting a booking row in the database and reloading /labs removes that booking`) |
| AC-13 | `tests/acceptance.test.js` (`AC-13 Booking a timeslot that has already passed is refused with 400 via API and MCP, and no row appears in booked`) |

## Spec vs result
<!-- After the agent builds the slice: which criteria passed, which it missed or reinterpreted, and what you changed in this spec because of it. -->
All 12 acceptance criteria (`AC-1` through `AC-12`) pass against the Express app and in-memory data store in `tests/acceptance.test.js`. During alignment we updated `SPEC.md` so the UI uses plain HTML/CSS/vanilla JS served by Express (matching `## Constraints` instead of Astro) and aligned the Gemini 2.5 Flash model feature to text mode in `src/services/classSuggestionService.js` (suggesting a class type from a fixed allowlist rather than parsing a date from a poster).
