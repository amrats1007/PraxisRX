# Passive patient names in the reception booking list

Booking patient names now use the same passive text element as waiting-list names. Clicking a name does not select a booking or open the visit editor. The explicit More actions > Edit visit command retains its existing selection, attendance checks, and permissions. The shared booking heading covers both compact and ledger presentations.

- The new regression first failed against the previous production build because clicking the name opened `#reception-registration-dialog`.
- 28 focused Chromium/WebKit cases passed for Arabic/English, desktop/mobile name clicks, explicit editing, unchanged waiting-list behavior, and reopening saved bookings with all four payment choices.
- The booking payment fixture now freezes browser time to its synthetic server day so native date validation remains valid as the real date advances; reopening uses the explicit edit command.
- `npm run build`, scoped `git diff --check`, and Prettier checks passed.
- Verification output: `.local/booking-passive-name/verified`.
