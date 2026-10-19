# Independent application read access and closure

> **For agentic workers:** Use executing-plans for the shared transaction guard and dispatching-parallel-agents for independent read/UI work.

**Goal:** Each application can be viewed without mutation rights, closed independently, and reopened only by an actor with its opening and deletion authority.

**Architecture:** Persist application closure outside business data. Enforce closure in the command transaction before effects and cached responses. Record the original affected applications beside command receipts. Shared settings derive applications from canonical changes, rather than trusting a client application identifier. External backup work holds an application read lease so closing waits for in-flight work to finish.

**Scope confirmed by user:** Each application independently, across the system including patient and clinical work. Closed applications remain readable. Close uses the application's existing edit grant. Open requires `applications.<id>.open` AND its deletion grant. Where the application has no destructive data operation, a dedicated deletion-authority grant controls reopening without introducing hard deletion. Signed medical and financial records retain existing integrity rules.

**Global constraints:** Preserve existing data, credentials and grants; add access through a single durable migration, never login expansion. Keep PraxisRX version 1.0.0. Preserve drafts while closed. Reads, searching, navigation and nonmutating exports remain available under existing read authority. Portable backup export creates a fresh snapshot and retains its existing backup-management authority plus local-backup closure enforcement; backup read alone never exposes the full clinical database. Authentication, password replacement, policy acknowledgement and personal notification markers remain available.

- [x] Core application catalog, exact close/open authorization, versioned state, transaction guard and original application receipts.
- [x] Read grants, GET-only routing, read-only screen visibility and permission labels.
- [x] Application state API and shared toolbar; disable mutation across forms and alternate entry points without disabling search or clearing drafts.
- [x] Scope classification for compound commands and canonical shared settings changes.
- [x] Serialize backup effects against closure, including background backups.
- [x] Tests: read-only cannot mutate; edit cannot open; opening without delete rejected; stale versions and revocation rejected; closed direct mutations/replays rejected; unchanged closed sibling permits independent settings updates; cross-application mutation rolls back.
- [x] Build and focused backend/browser suites, then safely refresh the retained development runtime.

**Exact copy:** `يجب إدخال هذا القياس عند تسجيل دخول المريض لغرفة الكشف`.

## Verification

- Frontend production build passed; Chromium and WebKit: 106/106 cases passed in one final run. Initial component fixtures required the new application-state provider and explicit open-state responses; product gates remained fail closed.
- Full relevant Go suites passed across core, auth, store, operations, clinic, documents, platform and app. Final core/clinic/documents/platform run covers review fixes; Windows platform tests used a fresh normal-user temporary directory with native path separators.
- Independent review findings fixed: legacy compound receipt scopes, omitted shared-settings siblings, source-task cancellation on draft revision, guardian request ownership, and standalone prescription buttons.
- Arabic desktop and 390px mobile closed-state screenshots inspected; no horizontal overflow.
- Updated retained development backend to `.local/application-access-review-20261018/clinic-server-final.exe`, PID 2212. Frontend HTTP 200, setup development=true/required=false, embedded `index-CrSmxghh.js` matches build.
- Before/after SQLite backup checks preserve both account/role credential fingerprints, 15 clinical tables, and clinic/schedule/measurement settings; integrity and foreign keys pass. New read/open grants migrated once. Version remains 1.0.0.
- No installer, production installation, or release packaging was performed.

- Final guardian-path check also freezes public guardian account creation and own-profile updates when guardians is closed; profile reads and authentication remain available. Focused core/auth regressions passed after this final scope alignment, and the rebuilt retained development runtime was reverified.
