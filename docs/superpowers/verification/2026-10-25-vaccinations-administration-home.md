# Vaccinations administration home

The Vaccinations application now uses the shared administration home and section navigation. The home shows cards for vaccination recording fields, next vaccination fields and the vaccination schedule. The sections use Syringe, CalendarClock and CalendarDays icons respectively. Each section has its own `?section=` URL and opens the existing editor.

## Validation

- `npm run build`: passed, with the existing bundle-size advisory.
- Before implementation, the new home navigation check failed because the shared application navigation was absent.
- With `PLAYWRIGHT_BROWSERS_PATH=C:\Users\amrat\AppData\Local\ms-playwright`, ran:

```powershell
npx playwright test tests/vaccination-settings.spec.ts tests/administration-applications.spec.ts tests/form-record-cancel.spec.ts --project=chromium --grep 'vaccination application has a home|vaccination settings control|vaccination settings fit|every directory card|vaccination sections track|closed vaccination settings|clinic navigation exposes|authorized administration directory'
```

Result: **10 passed (49.1s)**. Coverage includes bilingual home/cards/icons, section selection and reload, all 43 administration application links, existing clinic navigation, vaccination field and schedule saving, independent saved-state handling, closed-form behavior and 390/1440 px layouts.

Arabic home screenshots at 390 and 1440 px were visually inspected. A separate read-only code review found no actionable issues. Scoped `git diff --check` passed.

Checks use local builds and synthetic fixtures. No backend changes, migration, installer rebuild or production deployment were needed.
