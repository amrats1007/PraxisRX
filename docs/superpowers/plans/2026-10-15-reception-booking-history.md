# Reception booking history implementation plan

**Goal:** Open the booking list on tomorrow in Cairo and allow earlier days to be browsed without changing their bookings.

**Architecture:** Keep an explicit date override separate from the default next calendar day. Reuse the reception server clock when available, preserve the booking-only permission boundary, and enforce historical immutability on the server as well as the list.

**Constraints:** Preserve PraxisRX 1.0.0, existing drafts and permissions, today's workflows, and idempotent replay. Do not change installed clinic data or service.

- [x] Frontend: derive Cairo today, default to tomorrow, preserve date selections, show historical booking details without mutation controls, and close editors and retained advance-payment windows when their booking becomes historical.
- [x] Backend: reject staff update, cancellation and no-show for original booking dates before Cairo today; retain existing swap protections and guardian policy.
- [x] Verify: 75 distributed browser cases for date boundaries, history actions and reorder regression; native core/operations suites; frontend build and live synthetic preview. Evidence: `.local/reception-booking-history-20261015/verification.json` and `.local/reception-appointment-history-20261015/verification.json`.
