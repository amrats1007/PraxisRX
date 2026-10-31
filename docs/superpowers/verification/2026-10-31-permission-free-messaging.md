# Permission-free messaging verification

The user explicitly confirmed messaging for all accounts, including guardians. Ordinary conversation reads, creation, sends and conversation files are intrinsic authenticated account capabilities. Messaging entries are hidden from staff and guardian role editors. Existing stored grants remain readable for compatibility.

Conversation membership, active/unrestricted accounts, verified original guardian bindings, consent, closures and clinical-save authority remain enforced. A minimal messaging directory returns only active staff IDs/names without requiring account-administration access. Chat contexts use the clinical/reception matrix for ancillary patient/clinical authority and ignore retired chat matrices. Intrinsic messaging does not grant patient-file or operational-workspace navigation, clinical file access or legacy conversation maintenance authority.

## Checks

- New core tests first reproduced denied zero-grant messaging and the retired chat matrix taking precedence. A later regression reproduced intrinsic create authority incorrectly raising legacy chat to maintenance level 3; exact assigned-grant checks corrected this.
- Full core/auth/clinic Go package suites passed: 120.100s / 167.560s / 96.063s. This includes role propagation, delegation, current guardian feature restrictions, inactive recipients and cache replay guards.
- Focused app messaging/attachment/clinical-file suites passed (21.381s) using synthetic temporary files. The sandbox could not rename vault files; the same checks passed with temporary-file access. OpenAPI registered-route contract check passed (1.501s).
- Initial Chromium checks exposed a retained raw reception gate and an obsolete frontend portal-field filter in the new minimal directory. The fixes preserve message draft identity and uncertain sends' idempotency keys while discarding unauthorized clinical content. Independent source review found no remaining actionable issue in the authority and sanitizer refinements.
- Of 56 Chromium role/workspace/guardian/messaging checks, 55 passed before fixing the minimal-directory filter. The final targeted run passed all eight dedicated messaging cases, all four workspace/directory cases and all six reception-sanitizer cases. The formerly failing minimal-directory case passed with a zero-grant actor and ID/name-only response.
- The targeted run also passed three related read-permission cases. Its one broader failure is the existing resource-visibility assertion expecting the `products` administration application; that ID is absent from the current catalog and the assertion fails before the messaging operation checks. This unrelated catalog expectation is left unresolved.
- All ten additional header-chat and related read-permission checks passed, covering Arabic/English desktop/mobile and intrinsic availability without staff grants.
- Final production frontend build passed (`tsc -b && vite build`), producing `index-DS4w51NR.js`. Existing chunk-size advisory remains. The backend build embedding that exact frontend and the updated messaging-directory contract passed. Scoped whitespace verification reported no errors.
- Arabic mobile role-management screenshot inspected: administrator, guardian, doctor, reception and custom roles remain in the requested order; delete/edit/close share the responsive footer.

## Development activation

Verified the prior PID 35064 against its exact executable, explicit development flag, isolated data path and loopback listener before replacing it. The new backend runs as PID 35276 at `.local/permission-free-messaging-20261031/clinic-server.exe`, preserving the same `.local/dev/accounts-20261015` data/backup arguments and a rollback executable pointer in runtime metadata.

The new minimal staff-directory route requires authentication (401), the embedded frontend serves the exact final bundle (200), and Vite responds (200). A second probe confirmed the process still runs with the expected executable and development flag. No account/role mutations were performed during readiness checks. No production data actions, installer execution, commits or publishing.
