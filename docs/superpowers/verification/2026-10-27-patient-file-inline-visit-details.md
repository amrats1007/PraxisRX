# Patient-file inline visit details

The patient file's Medical data sections now show each loaded visit's full read-only details directly in an expanded card, replacing the summary strips and View details buttons. Cards retain the visit date, lifecycle label and section recording time. The existing detail renderer supplies measurements, saved records and pagination; measurement definitions are shared across cards. Visits with the same timestamp remain separate, and records without a linked visit remain visible.

The clinical examination workspace retains its previous-visit strips and detail dialogs. Test results retain their existing dedicated full-detail presentation. Permissions, older-history loading, retry controls, patient data, version and installers are unchanged.

Verification on final source:

- `npm run build` passed (existing bundle-size advisory remains).
- Prettier and scoped `git diff --check` passed; Git reported its usual LF/CRLF warnings.
- 42 focused Playwright cases passed across Chromium, Firefox and WebKit. Coverage includes Arabic/English at 1440px and 390px, all affected record sections, full measurement values/posture/linked false and zero values, same-time visits, independent card retry, per-visit record pagination, unlinked records, read-only controls, authorized lazy reads and clinical-workspace detail-dialog regressions.
- Inspected Arabic desktop and phone screenshots. Browser evidence is synthetic and stored under `.local/verification/patient-file-inline-history/`.
- Before implementation, the updated diagnosis regression failed because the full visit cards were absent. The initial post-change six-case Chromium run passed, followed by the final 42-case run.

No clinic data was changed; no backend restart, installer build, commit or push was performed.
