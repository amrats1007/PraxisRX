# Fixed guardian authority implementation plan

**Goal:** Apply the same immutable-role policy to the guardian: all current family portal features at their supported maximum, no Edit/Close controls, and no direct or cached role mutation.

**Architecture:** Share the fixed-role classification used by administrator and guardian guards. Read guardian grants from the current guardian catalog rather than historical reductions; preserve the guardian namespace and no staff permissions. Keep portal enablement, account activity, policy consent, verified bindings and record visibility checks.

**Ownership:** Root owns production code, core regression checks, builds and isolated development activation. Parallel UI work owns web role-editor test updates. Parallel backend test work owns auth/app test updates. No concurrent edits to the same files; no frontend build/emptying while Go is compiling embedded assets.

- [x] Observe failing guardian maximum/immutability and UI checks.
- [x] Extend fixed-role policy and remove guardian editing/closure controls.
- [x] Replace obsolete role-revocation scenarios with fixed-authority checks while retaining account/policy/binding/visibility guards; run affected checks and review.
- [x] Build, activate only the isolated development runtime and record evidence.

No commit, push, production installation, portal enablement change or patient-data deletion.
