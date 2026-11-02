# English / Arabic UI parity audit — 2026-11-02

The follow-up [behavior audit](2026-11-02-language-behavior-parity.md) covers
language-dependent action availability, search, and duplicate test submission.

## Scope

Reviewed the shared shell, public and sign-in pages, doctor and clinical screens,
prescriptions and printing controls, reception and registration, patient files
and merge, guardian portal, messaging, finance, reports, and all 31 administration
applications. Source review included visible text, accessible names, placeholders,
status and enum presentation, bilingual configured names, dates, Cairo time,
Western digits, and RTL/LTR layout. Backend review covered the shared bilingual
error messages, holiday messages, and notification action/category labels.

The TypeScript scan covered all 271 TS/TSX files. Domain reviews included 1,150
reception/family inline translation pairs and 1,334 administrative pairs, with
additional clinical/shared source and stylesheet review. User-entered content
was treated as data. The fallback for optional legacy role names preserves
their configured Arabic text when English text is absent.

## Corrections

- Added missing shared `edit` and `close` translations in both languages.
- Matched the English patient-file and public clinic-service descriptions to Arabic.
- Localized the guardian credential print-window title.
- Corrected the payment-method label, booking approval action, today's-visit
  wording, patient comparison heading, and measurements/vital-signs save notice.
- Made the guardian patient-account action describe the full account view.
- Matched the doctor's completed-consultation metric label to Arabic.
- Standardized the external result field as “Result”.
- Used the existing bilingual result-status helper for full external-result cards,
  replacing raw English `captured` and `superseded` codes.
- Preserved optional legacy role names in English notification recipient and
  exception controls instead of showing blank options.
- Corrected the Arabic recovery-package minimum to 16 characters, matching
  English and backend validation.
- Corrected narrow collections date-field wrapping: native date controls kept
  a 168px intrinsic width inside 125px labels at 320px, overflowing the page by
  14px. Restoring the labels' automatic minimum width lets the flex row wrap.
  Extended responsive coverage to both languages at 320, 390, and 1440px.

Existing test selectors were updated for changed accessible text. Added
`localization-integrity.spec.ts` to check dictionary key/nonempty-value parity,
every literal `t(...)` key used in source, and bilingual empty-state pairs.

## Verification

- Translation guard: the missing-key test failed before the dictionary fix;
  all 3 integrity checks passed afterward. Both dictionaries contain 232 keys.
- External-result regression: both English cases failed on the raw status codes
  before the fix; all 8 Arabic/English Chromium/WebKit cases passed afterward.
- Production build passed, including TypeScript and the 31-application catalog check.
- Changed source files and added/extended regression tests passed Prettier checks;
  `git diff --check` passed.
- Administration sweep passed Arabic desktop (1440px), English desktop (1440px),
  and Arabic phone (390px) scenarios. The English 320px sweep initially identified
  the collections overflow; after correction its full 31-application/14-child
  sweep and all 6 bilingual collections width cases passed (7 Chromium tests).
- The initial focused workspace run completed 20 Chromium cases covering doctor
  pages, guardian patient-account navigation, notification roles, patient merge,
  payment controls, registration, and persistent language/theme choices.
- The first parallel workspace run reached WebKit readiness outside default
  5-second assertions / 45-second test budgets. Trace review found correct labels
  after bootstrap, successful API responses, and no page errors. Serial rechecks
  use a local 15-second assertion / 90-second test budget; repository defaults
  remain unchanged.
- Final serial WebKit recheck: all 17 cases passed, including all previously
  delayed cases, notification-role translation, language/theme persistence, and
  the 6 bilingual collections width cases. No further product or test-default
  changes were needed for readiness timing.
- Spot-checked generated English/Arabic doctor phone screenshots and English
  clinic-identity desktop/320px screenshots, plus the corrected collections view.

## Limits

Source review and synthetic browser fixtures verify the implemented UI. They do
not establish that every possible live clinic-data combination has been exercised.
The translation guard checks literal keys; arbitrary historical record-body keys
and the meaning of user-authored bilingual content require their own data context.
No clinic data was changed, and no runtime restart or external deployment was made.
Unrelated concurrent registration-dialog work and its new stability test were
preserved and are outside this audit's changes.
