# Clinic date policy

Numeric Gregorian dates follow the selected interface language, independently of the browser or operating-system locale:

| Interface | Required display and entry    | Example: 7 November 2026 |
| --------- | ----------------------------- | ------------------------ |
| Arabic    | `YYYY/MM/DD` (year/month/day) | `2026/11/07`             |
| English   | `DD/MM/YYYY` (day/month/year) | `07/11/2026`             |

Use four digits for the year and two for the month/day. Numeric date text is left-to-right in both interfaces, including inside RTL pages. Placeholders, format hints, validation messages, calendars, report ranges and numeric dates in patient records follow this policy. Headings with a spelled-out month may use the interface language.

For 1 February 2026 the Arabic value is `2026/02/01` and the English value is `01/02/2026`. For 11 July 2026 they are `2026/07/11` and `11/07/2026`. Switching language reformats the same date without changing its identity or the submitted ISO value.

Use `NumericDateInput` for calendar-day fields and `NumericDateTimeInput` for a date with a local time. `Field type="date"` and `Field type="datetime-local"` delegate to these editors. Booking/follow-up fields retain their holiday-aware calendar through `HolidayDateField`. Use `numericDate(value, lang)` for canonical calendar days and `fileDate(value, lang)` / `fileDateTime(value, lang)` for numeric record dates and timestamps. Pass the current language explicitly.

Editors validate the actual Gregorian day (including leap years), required values and minimum/maximum constraints. Eastern Arabic digits may be entered in the same language-specific order. ISO input, the other interface's order and incomplete dates are rejected rather than guessed.

Domain state, form payloads, API requests and storage retain ISO `YYYY-MM-DD`. Date-time payloads retain their existing ISO local-time contract. Calendar days are converted by their parts; timestamps display in `Africa/Cairo` independently of workstation timezone.

Named hidden controls contain canonical ISO values; labelled visible editors contain the language-specific date text. Tests should enter dates via accessible labels. Draft restoration calls `syncNumericDates(form)` after assigning canonical controls.

Regression coverage: `web/tests/clinic-date-policy.spec.ts`, `visit-date-consistency.spec.ts`, `holiday-calendar.spec.ts`, and report/field suites.
