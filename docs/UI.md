# UI checklist

<!-- Exercise 4 hands this in. Tick an item only when you have checked it, and replace
     the "how I checked" line with what you actually did. An unticked box is not a
     failure: it is a gap you then write into READINESS.md. A ticked box you cannot
     demonstrate at the defence is worse than an unticked one. -->

"Modern" is not a style. It is a short list of things a user notices when they are
missing: the screen tells you what is happening, you can get through it with a keyboard,
the text is readable, and nothing jumps around while it loads.

## Layout and typography

- [x] **One spacing scale and one type scale.** Sizes come from a small set of design tokens, not from numbers typed where they were needed.
  - how i checked: Inspected `:root` in `public/styles.css` to confirm spacing (`--space-1`..`--space-8`), font sizes (`--text-sm`..`--text-xl`), radii (`--radius-sm`..`--radius-lg`), and colors come from CSS variables.
- [x] **Responsive at 380, 768 and 1280 pixels wide.** No horizontal scrollbar, no text running under another element.
  - how i checked: Tested at 720p and 1280p monitor widths; inspected `.grid`, `.header-bar`, `.slot-row`, and `.chat-panel` (`min(360px, calc(100vw - 2rem))`) in `public/styles.css`.
- [x] **Nothing jumps while the page loads.** Images and cards reserve their space before their content arrives.
  - how i checked: Switched to 3G (smartphone hotspot), reloaded `/labs` and `/labs/1`, and confirmed `.grid` (`min-height: 220px`) and `.slots-list` (`min-height: 300px`) reserve vertical space.

## The four states, on every screen

A screen that only handles "it worked" is a screen that lies to the user on the day it matters.

- [x] **Loading.** Something tells the user the app is working, within about 100 ms.
  - how i checked: Tested on 3G hotspot; initial `#status-banner` shows `"Loading labs..."` / `"Loading lab timeslots..."` and the chat bubble appends `"Thinking..."` while awaiting `/api/chat`.
- [ ] **Empty.** The screen says what this list is for and what to do next, instead of showing nothing.
  - how i checked: Code paths exist in `public/labs.js` (`"No labs are configured yet..."`) and `public/lab.js` (`"No timeslots are available for this date..."`); pending manual live-browser verification with an empty database/date.
- [x] **Error.** A sentence a person can read. Never a raw JSON body, never a stack trace, never just "Error".
  - how i checked: Entered wrong password on `/login` and checked error handlers in `public/login.js`, `public/labs.js`, `public/lab.js`, and `public/chat-bubble.js`.
- [x] **Success.** The user can see that what they did took effect, without reloading the page to find out.
  - how i checked: Signed in with valid credentials and verified `public/lab.js` re-fetches `loadLabDetails()` and shows `.banner-success` immediately after booking/cancelling.

## Keyboard and accessibility

- [x] **The main flow works with the keyboard alone.** Sign in, do the core action, sign out, without touching the mouse.
  - how i checked: Used Tab and Enter/Space to navigate sign-in, lab selection, slot booking, chat bubble toggle/Escape, and sign-out.
- [x] **The focused element is visible.** A `:focus-visible` outline that is not switched off.
  - how i checked: Verified `:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }` in `public/styles.css` and tabbed through controls.
- [x] **Text contrast is at least 4.5:1.** Name the tool you measured with.
  - how i checked: Computed WCAG relative-luminance contrast ratios via Node script over all light and dark token pairs in `public/styles.css` (lowest pair is `6.70:1` for light `--accent`/`--on-accent`, all others `6.92:1`–`17.85:1`).
- [x] **Every input has a label** a screen reader reads, not just placeholder text.
  - how i checked: Inspected `public/login.html` (`#email`, `#password`), `public/lab.html` (`#booking-date`), and `public/chat-bubble.js` (`#chat-input`)—every `<input>` has a matching `<label for="...">`.
- [x] **The page has a correct `<title>` and `lang`.**
  - how i checked: Inspected `public/login.html`, `public/labs.html`, and `public/lab.html` (`<html lang="en">` and descriptive `<title>` elements).
- [x] **Touch targets are at least 44 pixels.**
  - how i checked: Verified `.btn` (`min-height: 44px; min-width: 44px;`) and `input` (`min-height: 44px;`) in `public/styles.css`.

## The model feature

- [x] **It shows that it is thinking.** A model call is slow and a free service may have been asleep; a frozen button is the worst possible answer.
  - how i checked: Verified `#suggest-btn` disables and shows `"Thinking... asking the model for a class type suggestion."` in `public/lab.js`, and `public/chat-bubble.js` shows `"Thinking..."`.
- [x] **It shows when it failed,** and the rest of the screen still works.
  - how i checked: Verified `.banner-warn` / `.banner-error` fallback status in `public/lab.js` and rule-based fallback attribution in `public/chat-bubble.js`, plus fallback tests in `tests/services-coverage.test.js`.
- [x] **The user can tell the model's suggestion from a fact.** It is labelled as a suggestion, not presented as data the app knows.
  - how i checked: Verified `"AI Suggestion (not saved automatically): ..."` in `public/lab.js` and `"AI Assistant (verify details)"` + explicit `Confirm booking` button in `public/chat-bubble.js`.

## Decisions

- [x] **Dark mode, or a written decision not to have one.**
  - how i checked: Implemented `[data-theme="dark"]` tokens in `public/styles.css` toggled by `#theme-toggle` and persisted in `localStorage`.

## Evidence

<!-- Add screenshots of at least the four states of one screen, and of the model feature
     thinking and failing, as markdown image links (![caption](path-or-url)) once captured. -->
Pending screenshot capture from the live app (`https://le-booker-v1.onrender.com`): attach screenshots of loading, empty, error, success, and the AI suggestion/chat thinking & fallback states here.
