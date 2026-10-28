# Previous visit detail layout

Use the shared Patients history table in reception and doctor workspaces. Order the operational details before measurements: visit type/status, priority/source/payment, booking creation and attendance/registration, paired waiting/examination durations, paired room entry/exit sessions, then complaint/visit notes/doctor note. Preserve exact Arabic labels and all existing permission/measurement filters.

Show two items per row when values fit a single line. A value that wraps at the ordinary half-row width or contains explicit line breaks spans the whole row. Re-evaluate at actual panel widths and on font/content changes; avoid oscillation when an expanded value fits. Keep short doctor notes eligible for pairing. Waiting and examination durations are an adjacent pair; room entry/exit stay paired by session. An odd remaining short item may leave the other half empty.

For an explicitly booked visit, «وقت الحجز» / Booking time is the appointment record's creation timestamp, not its scheduled start or the arrival timestamp. Direct registrations and unknown origins must not invent a booking time merely because an appointment ID exists.

Automatic workday closure already persists open room session exit and visit closedAt at the same saved boundary. Verify that contract. For a closed visit whose last status is in_room and whose historical session lacks an exit, use a valid closedAt as its effective displayed/session-duration endpoint without rewriting history. Recorded exits always win; invalid or reversed dates must not produce invented intervals. Closed durations never keep ticking.

Do not change clinic history, lifecycle/status semantics, workday boundaries, permissions, routes, version, installers, or the globally hidden-scrollbar policy.
