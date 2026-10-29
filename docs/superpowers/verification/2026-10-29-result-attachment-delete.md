# Result attachment deletion — 29 October 2026

Added a trash icon beside preview/download for saved requested-test and external-result attachments. It appears only while editing and requires attachment deletion authority. Selecting it stages removal; Cancel restores the selection, while Save persists removal with the result.

The server validates the exact original patient and test/result binding, excludes unrelated attachments and payment proofs, checks application and canonical data locks, removes attachment metadata and result references transactionally, increments result versions, and supports idempotent retries. Encrypted blob storage is not physically purged by this endpoint.

Verification completed:

- `npm run build` in `web/`: passed; the existing Vite large-bundle advisory remains.
- `npx playwright test tests/clinical-investigations-groups.spec.ts tests/external-result-summary.spec.ts --project=chromium --reporter=line --output=test-results/attachment-delete-final-20261029`: **37 passed**.
- `go test ./internal/core ./internal/app -run 'Test(ResultAttachment|ExternalResult|OrderAttachment|DataAccess|CommandApplication|ApplicationScope)' -count=1 -timeout=180s`: both packages passed.
- Scoped `git diff --check`: passed.

Coverage includes edit-only visibility, cancelled staged deletion, persisted deletion with exact source ids, preserving sibling attachments, denied deletion without authority, closed attachment/source locks, cached deletion retry, post-removal result versions after rejection, and blank-text retry for report-only results. Visual inspection confirmed the Arabic trash icon position alongside preview/download.

This follow-up was verified in Chromium. Other browser limitations from the preceding result-card verification remain outside this run.
