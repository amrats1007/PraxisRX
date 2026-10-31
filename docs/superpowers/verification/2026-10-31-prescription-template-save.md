# Prescription template save failure — verification

## Cause

The frontend was served by Vite on port 5173, proxying to a development server on port 8080 built at 00:37 on 2026-10-31. That executable did not contain the new requested-test style or preview context support. Strict JSON decoding rejected the new template fields with HTTP 400 `invalid_input`, producing the reported Arabic message.

The regression `TestPrescriptionTemplateRequestedTestEditsPersistAfterReload` reproduced the same HTTP 400 against the previous source. With the prescription document changes applied, it saves two consecutive revisions, reloads the template list through HTTP, and verifies the test position, heading, instructions, spacing, font size, visibility and direction.

## Fix and checks

- Built a development server from an isolated HEAD snapshot plus this chat's prescription document changes. Concurrent system-role/access changes were excluded from the snapshot and preserved in the shared worktree.
- The previous-source regression failed with the reported `invalid_input` response; the updated document package passed in 101.892 seconds.
- Created a consistent SQLite backup before replacing the development process. Started the updated executable from `.local/prescription-template-save-20261031-01a1910f/clinic-server.exe` with the same data directory, backup directory and loopback port. Updated `.local/dev/active-development.json` accordingly.
- Verified HTTP 200 from `/api/v1/health` and that the process executable matches the recorded updated path.
- Compared both existing published templates with the backup: their IDs, bodies, names, statuses and versions were preserved.
- `git diff --check` passed.

Persistence checks used an isolated test database, including real document HTTP handlers and SQLite writes; no user template was modified or published as a verification artifact. Browser control was unavailable during this repair. No installer or production service was changed.
