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
  - Inspect :root in public/styles.css to confirm spacing (--space-*), font sizes (--text-*), radii (--radius-*), and colors come from tokens.
- [x] **Responsive at 380, 768 and 1280 pixels wide.** No horizontal scrollbar, no text running under another element.
  - I set the resolution of my monitors to 720p and 1280p.
- [x] **Nothing jumps while the page loads.** Images and cards reserve their space before their content arrives.
  - I switched to 3G (smartphone hotspot), then hit reload /labs and /labs/1 and confirmed the grid/slot containers hold their geight without content jumping.

## The four states, on every screen

A screen that only handles "it worked" is a screen that lies to the user on the day it matters.

- [x] **Loading.** Something tells the user the app is working, within about 100 ms.
  - I switched to 3G (smartphone hotspot)
- [ ] **Empty.** The screen says what this list is for and what to do next, instead of showing nothing.
  - how I checked:
- [x] **Error.** A sentence a person can read. Never a raw JSON body, never a stack trace, never just "Error".
  - Enter wrong password:
- [x] **Success.** The user can see that what they did took effect, without reloading the page to find out.
  - Enter correct password:

## Keyboard and accessibility

- [x] **The main flow works with the keyboard alone.** Sign in, do the core action, sign out, without touching the mouse.
  - Used keyoboard (tab) to go through the options
- [x] **The focused element is visible.** A `:focus-visible` outline that is not switched off.
  - Used keyoboard (tab) to go through the options
- [ ] **Text contrast is at least 4.5:1.** Name the tool you measured with.
  - how I checked:
- [x] **Every input has a label** a screen reader reads, not just placeholder text.
  - Inspect elements in browser
- [x] **The page has a correct `<title>` and `lang`.**
  - Inspect elements in browser
- [x] **Touch targets are at least 44 pixels.**
  - Inspect elements in browser

## The model feature

- [x] **It shows that it is thinking.** A model call is slow and a free service may have been asleep; a frozen button is the worst possible answer.
  - Text showing the AI thinking
- [x] **It shows when it failed,** and the rest of the screen still works.
  - Text showing it failed
- [x] **The user can tell the model's suggestion from a fact.** It is labelled as a suggestion, not presented as data the app knows.
  - Text "AI suggestion"

## Decisions

- [x] **Dark mode, or a written decision not to have one.**
  - Dark theme is added. Toggles via a button.

## Evidence

<!-- Screenshots of at least the four states of one screen, and of the model feature
     thinking and failing. A link to them is enough; they do not have to be in the repo. -->
