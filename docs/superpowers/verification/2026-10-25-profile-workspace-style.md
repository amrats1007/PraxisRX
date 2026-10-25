# Consistent staff profile presentation across workspaces

Date: 2026-10-25

## Reproduced differences

With the same synthetic account and 1440px Arabic viewport:

| Profile opened from | Heading height | Main top padding | Description font |
| --- | ---: | ---: | ---: |
| Reception | 132px | 20px | 16px |
| Doctor | 126.75px | 30px | 13px |
| Administration | 72px | 28px | 16px |

The profile already shares its identity card, tabs and forms. Administration did
not receive the shared heading banner/home presentation. Operational workspace
CSS also changed its outer padding, description size and mobile heading margin.

## Changes

- Enable the shared heading banner and home action for a staff profile opened
  from administration. Its home action returns to administration home.
- Scope consistent padding and heading typography/spacing to the account page.
  Operational pages retain their existing workspace styles.
- Keep the existing profile fields, editing permissions, password flow and
  guardian presentation.

## Verification setup

The build and browser fixtures use an isolated production bundle under
`.local/profile-workspace-style-20261025/isolated-dist`. All profile writes and
session operations are intercepted synthetic responses.

The local comparison probe checks reception, doctor and administrator accounts,
including operational accounts opening their profile from administration. It
compares computed styles, exercises personal-detail saving and returns to the
administration home. Screenshots and comparison results are kept alongside the
isolated bundle.

## Results

- TypeScript/Vite build, Prettier and diff whitespace checks passed.
- The final Chromium account-profile suite passed all 15 cases, including
  personal editing, draft preservation, password/session handling, read-only
  access, guardian behavior and responsive layouts at 320/390/1487px.
- All 20 computed-style comparisons and synthetic profile saves passed. The
  matrix covers Arabic/light and English/dark at 1440px and 390px; each checks
  reception/work, reception/admin, doctor/work, doctor/admin and administrator.
- Returning from the administration profile opens `/staff/admin` and closes
  the profile in every account/viewport combination.
- Compared properties include spacing, typography, colors, borders, surfaces,
  display, minimum control height and text alignment. The comparison caught and
  resolved the doctor's extra mobile heading margin before the final run.
