# Permission-free messaging

**Goal:** Make ordinary messaging available to authenticated, unrestricted accounts independently of role permissions, and remove messaging applications and permission rows from role management.

**Approach:** Keep legacy stored grants readable for compatibility while making chat use/send intrinsic account capabilities. Chat contexts take ancillary patient/clinical authority from their clinical or reception workspace, never from the retired chat permission matrix. Conversation membership, live active-account checks, verified guardian bindings, consent, record restrictions and unrelated clinical authority remain enforced. Provide a minimal staff recipient directory instead of requiring account-administration permission.

**Scope:** The user explicitly confirmed all accounts, including guardians. Preserve guardian binding/consent restrictions.

- [x] Add failing tests for zero-grant messaging and inert chat matrices.
- [x] Implement intrinsic core/frontend access and hide role editor entries.
- [x] Verify recipient lookup, private thread membership and thread attachments without granting unrelated account/clinical access.
- [x] Update old permission-gating assertions, build, run affected Go and bilingual browser checks, review and activate the isolated development backend.

**Constraints:** Preserve existing role identities, grants, messages and attachments. No production clinic data actions, commits or publishing. The current development backend can be replaced only after verifying its executable and data directory.
