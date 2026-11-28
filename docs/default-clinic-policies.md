# Default clinic policies

PraxisRX includes published Arabic and English texts for terms of use, privacy, and refunds. The plain-text sources are in `internal/auth/default-policies/`; they are embedded in the server and do not require internet access.

The defaults describe clinic services, guardian authority, account security, appointments, medical communication, privacy and separate consent, and payment/refund review. They use the clinic's published contact channels without invented identity or contact details. They do not impose arbitrary refund or record-retention deadlines, waive statutory rights, or treat a policy acknowledgement as blanket consent for health data processing. The clinic administrator should tailor the text to the clinic's actual practices, providers, and applicable requirements.

## Initialization and preservation

Normal application startup inserts both languages as published version 1 for each policy kind with no existing rows. Any preexisting version of a kind, including a draft or a policy in only one language, preserves that entire kind: no generic text is added to its other language. This avoids publishing a translation that contradicts an administrator's existing policy. A single transaction initializes all missing kinds; failures roll back the attempt. Repeated startup preserves IDs, content, timestamps, versions, and acknowledgement records.

Initialization is deferred while an offline update maintenance barrier is active or cannot be authenticated. A guarded retry occurs before the first normal request after maintenance. Store opening and restore operations do not seed policies.

## Administrator editing

Open administration settings → Clinic policies → Policy versions (`/staff/admin/policies?section=versions`) and select Edit beside a policy. The existing title and full text are loaded. Kind and language remain fixed while editing. Save new version retains all previous versions; publication makes the new text current for that kind and language. Saving a draft retains the previously published version. Cancel and rejected saves preserve the published text. If a response is lost, check the version history before retrying because the server may have committed the request. Use New policy version to add an independently authored policy or missing translation.

The existing `settings.manage` permission governs policy administration. Footer policy links prefer the current published text for the display language and fall back to another published language when that translation is missing. The landing page's policy section displays policies matching the display language. Guardian acknowledgements remain tied to exact policy IDs: publishing a new version requires a new acknowledgement under the existing language rules. No acknowledgement is created by default initialization.

The Required at Sign-up switch beside each current published version (`PUT /api/v1/staff/policies/requirement` with `kind` and `required`, command `policy.requirement`) decides whether guardians must accept that policy kind. It belongs to the kind, not the language or version, because consent counts a kind accepted in any language; both translations show one choice and a later version keeps it. Every kind is required until the clinic turns it off, and only a kind with a published version can be changed. An optional policy is left out of step three of guardian sign-up and out of the policy review shown after sign-in, and is never needed for portal access or staff-origin approvals. Turning a policy back on asks existing guardians to accept its current version. Refund policy text does not change financial refund approval or execution permissions.

## Drafting references

The texts are editable clinic defaults. Current primary references consulted during drafting include the Egyptian Personal Data Protection Center's [data subject consent guidance](https://pdpc.gov.eg/assets/pdf-data/Guidelines/DSConsent.pdf) and the Consumer Protection Agency's [definitions of services, suppliers, and payment evidence](https://cpa.gov.eg/ar-eg/%D8%AA%D8%B9%D8%B1%D9%8A%D9%81%D8%A7%D8%AA). Goods-return deadlines were not applied to medical services.
