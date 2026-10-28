# Visit detail row packing and field order

Visit detail bodies now pack consecutive available fields across their internal groups. A group boundary no longer leaves a half-empty row. Values that wrap at the candidate column width or contain recorded line breaks keep their full-width rows. The measurement heading and body remain separate from visit metadata.

Booked cards show type/status, priority/source, visit date/position (or legacy scheduled end), booking/arrival timestamps, payment method, then complaint and notes. Registered visits show type/status, priority/source, linked booking and registration/arrival context, room entry/exit timestamps, waiting/examination durations, payment method, then complaint and notes above the measurements. Missing values remain omitted.

The existing batched, cached width measurement is preserved. The packing pass changes row assembly only; it does not add layout reads, requests, timers or observers.

## Verification

- The new regression reproduced eight short fields taking five rows on the previous frozen build instead of four.
- `npm run build` passed; Vite retains its existing large-bundle advisory.
- All 40 scoped Chromium cases passed without failures, skips or retries. They cover the short-field regression, live changes from short text to wrapped/multiline notes, Arabic/English desktop/mobile field order, repeated resizing, pagination, delayed loading and performance.
- All 22 scoped WebKit cases passed without failures, skips or retries, covering the new packing and live-note regression, field order, repeated resizing, multiline values and scroll stability.
- All four navigation performance cases passed with the previous layout budgets intact: a retained-tab return used one layout pass, a timer tick three, Registered visits six, Booked visits eight, and All 30. First openings used 36–70 passes, matching the preceding performance fix.
- Reviewed Arabic desktop and mobile screenshots. The ten-field booked example uses five complete rows, and the eight-field registered example uses four rows before its separate measurement section.

Evidence and frozen assets are in `.local/patient-file-visit-packing-20261028/`, including before-source copies, the failing regression trace, `dist-confirmed/`, source hashes and browser reports. Browser fixtures are synthetic; clinic data, backend operations and installer delivery were not changed.
