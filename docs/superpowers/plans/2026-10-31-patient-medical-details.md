# Patient medical detail presentation

**Goal:** Match patient-file medical data to the clinical visit detail windows, retaining every current and previous visit and all saved values.

**Approach:** Reuse the existing detail body and its content styling for inline visit cards. Keep the growth panel, which already includes the longitudinal growth history. Render patient test orders and external results using the shared clinical test groups, with complete saved order results and attachments in the patient file.

**Constraints:** Arabic/English, responsive layout, read-only patient file, existing resource permissions and independent pagination/retry, preserve unrelated working-tree edits.

- [x] Extend patient-file browser coverage for matching field presentation, chief complaint, all-visit results, attachment access, and older pages.
- [x] Reuse dialog content and shared style scopes in inline clinical visit cards.
- [x] Reuse clinical test groups in patient results, retaining complete results and attachment lists.
- [x] Build and run targeted patient-file and clinical-detail regressions in Chromium and WebKit; inspect responsive screenshots.
