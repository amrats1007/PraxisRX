# Saved data form action verification

The workday section is named **الإغلاق التلقائي للزيارات / Automatic visit closure**. The existing schedule configuration, Cairo clock, visit lifecycle and server APIs are unchanged.

## Action contract

| Data state | Form actions |
| --- | --- |
| New data | Save |
| Saved, open | Edit and the existing Close control |
| Editing saved data | Save and Cancel |
| Closed data | Reopen, without Edit |

Cancel restores the authoritative saved values, including repeatable contacts, print formatting, legacy dose state and conditional payment fields. A rejected save retains the editable draft. Existing close/open permissions and explicit create-only append permissions remain enforced.

## Implementation boundaries

- Shared form actions use explicit persisted state; a saved sibling schedule does not establish a saved workday definition.
- Data locks retain their existing document granularity. An unsaved section of a closed shared document still exposes Reopen.
- Custom editors use the same action visibility. Vaccination recording, recommendation and schedule tabs detect saved data separately.
- Patient cancellation hydrates from a local saved snapshot even when the caller holds drafts in a ref without rerendering.
- Reception record editing uses one Cancel action; modal dismissal remains available through the header close control. Receipt recovery and unresolved command safeguards are retained.
- The previously proposed administration heading banner remains a preview awaiting approval; this task does not implement it.

## Evidence

- The shared lifecycle regression initially reproduced the extra Cancel button on new data.
- Further red checks reproduced retained patient contact rows, incorrect vaccination saved state and a conditional transfer field surviving cancellation.
- `npm run build` passed with final asset `index-pbr5vX8x.js`; the existing bundle-size advisory remains. Version remains `1.0.0`.
- The broader targeted run recorded 63 passing cases before reception footer expectations were updated. Exploratory logs are retained under `.local/saved-form-actions-*.txt`; earlier simultaneous Playwright runs used the same artifact directory and produced artifact errors. Final runs use isolated output directories.
- Unrelated older registration payment-option fixtures expect `later` while `HEAD` already defaults new arrival/booking drafts to `cash`; that file was left unchanged and those cases are excluded from acceptance evidence for this task.
- Final cross-browser behavior run: **34 passed (3.3m)** on Chromium and WebKit, exit 0. Log: `.local/saved-form-actions-verified.txt`.
- Arabic saved-state screenshot: `.local/saved-form-actions-verified/clinic-workday-ar-workday--0bf0e--preserves-booking-settings-chromium/workday-ar-desktop.png`.

Read-only review identified controlled cancellation and saved-state edge cases; fixes were followed by targeted browser assertions. No backend restart, real-clinic data writes, installer build, commit or publication was performed for this task.
