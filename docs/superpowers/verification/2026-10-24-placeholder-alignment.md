# System placeholder alignment, 2026-10-24

The user's registration screenshot shows an Arabic phone placeholder aligned left because the numeric telephone field deliberately uses LTR direction. The request applies to Arabic and English placeholders across the system, including English technical examples within Arabic pages.

## Change

`placeholder-alignment.ts` assigns presentation metadata from the first alphabetic character in each input/textarea hint, ignoring leading punctuation and numbers. Arabic hints align right; English and neutral technical examples align left. A single observer starts before the shared app mounts, covering workspaces, portals, new dialog controls and later placeholder changes. It observes only additions and the `placeholder` attribute, never typing or form values. Its own metadata changes do not retrigger it; HMR disconnects the previous observer.

`placeholder-alignment.css` applies alignment only while `:placeholder-shown` matches. Existing value direction/alignment, numeric formatting, fields, labels, permissions, values and save behavior remain intact. The narrow `!important` declarations supersede field-specific alignment while a hint is visible. Removed the old contact-phone-only override from `registration-design.css` in favor of this single policy.

CSS choice: [`::placeholder`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Selectors/::placeholder) supports a limited set of properties, so the alignment targets the control while [`:placeholder-shown`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Selectors/:placeholder-shown) is active.

## Verification

- Before the change, the real Arabic registration browser case failed with expected `right`, received `left`. Evidence: `.local/placeholder-alignment/red/`.
- Production TypeScript/Vite build passed: `index-efiNkzeE.js`, `index-DTbtmIef.css`. Existing large-chunk advisory remains.
- All **6/6** focused cases passed on Chromium/WebKit in 12.2 seconds. They exercise Arabic/English registration fields at 1440 and 390 px, typed telephone values remaining LTR, restoring hint alignment after clear, English email hints within Arabic UI, Arabic number hints on an English numeric field, dynamic textarea creation, leading punctuation/numbers, placeholder text changes and preserved focus.
- Arabic Chromium and English WebKit phone screenshots were opened and inspected: `.local/placeholder-alignment/verified/`, filenames `registration-placeholder-ar-390.png` and `registration-placeholder-en-390.png` in their respective case directories. These show the current production app using synthetic fixtures.
- Scoped Prettier and `git diff --check` passed. No real clinic data was accessed or changed; no installer/version change was made.

The development module and stylesheet return HTTP 200 at `http://localhost:5173/`.
