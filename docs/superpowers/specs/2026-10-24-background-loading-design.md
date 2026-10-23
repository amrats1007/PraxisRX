# Stable screens during background refresh

Approved scope: the user asked to implement silent background refresh after the diagnosis in this chat.

- Keep health checks, periodic holiday reads, live events and reconnect reads working, without a visible loading message when already-displayed data is being refreshed.
- Show one loading indicator for initial content, new searches/pages and user commands that need waiting. Delay presentation briefly to avoid flashing for fast requests.
- Preserve drafts, focus, permissions, fresh-submit validation, error/retry handling and current data retention.
- A modal loading indicator must not move its content when appearing.
- Apply to development and production. Preserve PraxisRX version 1.0.0.

Approach: explicitly mark background API reads and classify useResource refreshes against the currently displayed path, access revision and page. Preserve visible loading by default for other requests. Hiding every indicator would remove needed feedback; increasing polling intervals would weaken freshness without addressing the cause.
