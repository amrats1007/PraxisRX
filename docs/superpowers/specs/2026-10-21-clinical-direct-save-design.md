# Clinical direct save

The user explicitly requested removal of the internal clinical signing and approval mechanism, including its states and permissions. Clinical content must save and edit normally, with no sign, approve, review-to-publish, or persisted clinical draft step. Their latest patient-directory button request is complete and must remain full width.

## Contract

- Clinical records use `saved`. `superseded` is technical retained revision history, not an approval state. Local unsaved form drafts remain local form recovery only.
- Ordered tests use `ordered`, `resulted`, `cancelled`; saving a result completes it immediately. External results use `captured`, `superseded`; capture/correction completes immediately. There is no result approval transition.
- POST record creation and dedicated vaccination/profile/result saves return complete authoritative saved rows. PUT `/staff/records/{id}` is ordinary versioned edit, accepting `{version,body,reason?}` and preserving immutable revision/source/visit provenance. Current source and version checks prevent forks. Server validation runs when saving.
- Remove clinical sign/review/revise-draft/amend and vaccination-sign endpoints. Remove clinical finalize. POST `/staff/visits/{id}/finish` accepts `{version}`, uses `visits.finish`, exits only the selected active room session to `post_consultation`, and changes no clinical records. It belongs to the visits application only.
- Retire `clinical.sign`; existing explicit holders migrate to `visits.finish` and `results.read`, never clinical write/create/delete. Read-only grants gain no mutation rights. Current full/doctor presets gain operational finish authority.
- Printing uses saved content, ordinary save author/time and explicit record versions. Guardian reads/files/artifacts/events retain exact bindings, original patient/visit anchors, restrictions and revision integrity, without signing/review conditions. Historical snapshots remain retrievable.
- Existing record IDs, bodies, versions, sources, stock provenance, attachments, issued artifacts and command/audit/outbox receipts stay intact. Legacy signature columns may remain inert for database compatibility, but are neither active response metadata nor gates and receive no new signing writes.
- One transactional migration converts old record draft/signed to saved, old reviewed tests to resulted, old external reviewed_signed to captured. Already superseded/deleted recommendations stay inactive. Parent revisions supersede only within the same patient/kind/visit. Formerly private legacy drafts and pending results remain private using ordinary existing restrictions, avoiding retroactive guardian disclosure. New saves follow ordinary explicit restriction rules.
- Preserve version `1.0.0`, branding PraxisRX, offline delivery, unrelated financial approval, appointment confirmation, print-template publication, authentication, TLS and security audit behavior. This request concerns clinical signing, not authentication signatures or financial controls.

## Acceptance

Ordinary save, edit, prescription printing, patient history, vaccination stock accounting, result attachment upload/correction, finish/re-entry, restricted guardian access, stale-version handling and command replay continue without a signing grant or transition. Signing permission cannot be assigned. Retired URLs cannot mutate data. Both Arabic and English clinical UI show ordinary save/edit and no clinical sign/approval/documentation metadata.
