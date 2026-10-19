# Prescription flow and pagination implementation plan

> **For agentic workers:** Use dispatching-parallel-agents for the independent frontend and renderer work after the contract below is fixed. The primary agent owns integration and final verification.

**Goal:** Print medicines first and instructions immediately afterwards, with an optional section divider, automatic continuation pages, and one or two medicines per row.

**Architecture:** Add an explicit flow setting to the existing prescription style. A single page allocator produces the shared SVG/PDF scene. Existing published fixed-layout revisions remain unchanged; new templates and edits saved through the formatting UI use flow. Keep the existing preview endpoint and SVG content type, adding a nested SVG for each flow page so the UI can show each sheet with its reference paper.

**Tech stack:** React/TypeScript, Go, go-text shaping, fpdf, Playwright.

**Spec:** User's request in this chat and the rendering contract below.

## Constraints

- Keep PraxisRX version 1.0.0, permissions, signed-record checks, immutable published revisions, and explicit physical-test publication workflow.
- Uploaded paper images remain preview references and are not printed into the PDF.
- No template or clinical-data changes during preview. Preserve existing development accounts and data.
- Medicines and instructions have no independently configured fixed rectangle in flow mode.

## Rendering contract

`prescriptionStyle.flow` is optional for backward compatibility and contains:

```json
{"startX":15,"startY":50,"medicinesPerRow":1,"instructionSeparator":"none"}
```

- `medicinesPerRow` accepts 1 or 2. `instructionSeparator` accepts none, solid, or dashed.
- Each page uses the same paper dimensions, margins, content start, font settings, and static fields. Usable content extends from startX/startY to the paper's right/bottom margins.
- The two existing medicines/instructions fields retain typography and visibility. Their legacy width/height and independent positions do not constrain flow; validate flow geometry independently.
- Numbering is continuous across pages and paired columns. Respect the medicine field's RTL direction for column order.
- A paired row advances by its taller item. Keep a row together if it fits an empty page; split an exceptionally tall row safely across pages without dropping text.
- Instructions begin after the last medicine row. Empty sections consume no space. Avoid a divider stranded at a page bottom and do not add a trailing blank page.
- Static fields repeat on each page. Reject impossible printable geometry rather than clipping content or looping forever.
- Nonempty static fields intersecting the content width reserve a footer boundary two millimeters above their rectangle; fields crossing the content start are rejected. Empty fields do not reserve space.
- Bound each flow document to 100 sheets, 50,000 visible text runes, and a 32 MiB estimated scene budget including repeated static content. Reject excess before serializing either output.
- Legacy layouts without flow retain existing rendering.
- Render returns the PDF and an SVG containing all pages. For flow, the outer SVG has `data-page-count`; direct nested SVG sheets have `data-page="1"` etc., normal sheet viewBox/dimensions, and stacked y positions. The frontend splits them into independent paper previews. All pages must load before print readiness is granted.

## Tasks

- [x] Add failing renderer/HTTP regression tests for sequential instructions, optional dividers, multipage content, same-page settings, two columns, oversized items, and legacy compatibility.
- [x] Implement flow validation and shared page allocation, retaining the same shaped scene for preview and PDF.
- [x] Replace per-section geometry controls with a shared content start and paper margins; add per-row and section-divider controls. New templates use flow; existing layouts are normalized only for the editable draft/preview, with no silent published-revision mutation.
- [x] Display every preview page with its reference image and retain stale-response, error, cleanup, and readiness guards.
- [x] Run affected Go tests, frontend build, meaningful browser scenarios with the actual Go renderer, and inspect Arabic/English desktop/mobile and multi-page examples.
- [x] Independently review pagination edge cases and content preservation; refresh the retained development backend after verification.

## Review focus

- Long Arabic/mixed-language medicines, instructions, and two-column rows must preserve every line and remain inside page bounds.
- No medicines, no instructions, odd medicine count, separator disabled/enabled, and a section that begins at a page break.
- Reference paper repeats in preview but is absent from issued PDFs.
- Read-only printer previews always use the stored published revision.
- Cleanup and failed previews cannot leave stale content printable or report readiness before every sheet loads.

## Verification evidence

- Renderer RED cases reproduced missing pagination, unbounded output, static collisions, and empty-section divider reservation before their fixes.
- All 18 flow renderer regressions and both HTTP integration regressions passed. Final native `go test ./internal/documents -count=1` passed in 25.697s.
- Native `go test ./internal/app -count=1` passed in 37.840s. The initial sandbox-only denied-loopback failure passed both its isolated native rerun and the full native package run.
- Frontend production build passed after the final 100-sheet preview guard; the targeted 101-sheet rejection test was verified RED then GREEN. The existing bundle-size warning remains.
- Independent read-only review confirmed the content, geometry, output-budget, and canonical read-only-preview fixes without further blocking findings.
- The actual-renderer prescription browser suite passed 54/54 cases across Chromium, Firefox, and WebKit in 3.8 minutes. Raster review then found an Amiri mark extending 0.0937 mm above nominal ascent. Two new regressions reproduced it; dynamic flow now measures actual outline extents while static and legacy metrics remain unchanged. Independent review approved the correction.
- After strengthening the fixture to use real RTL instructions and the exact marked Arabic phrase, all 9 affected browser cases passed across the three engines in 1.4 minutes. Desktop English and mobile Arabic captures were visually reviewed.
- Generated and raster-reviewed four synthetic PDFs: single-row short (1 sheet), paired short (1), paired long (5), and landscape long (8). Verified all medicine/instruction text, SVG/PDF page counts and dimensions, and repeated headers. All eight landscape raster header regions were byte-identical.
- Refreshed the retained development server from PID 28360 to PID 5596. Account/role fingerprints, 18 protected tables including templates/assets/artifacts, clinic settings, foreign keys, and SQLite integrity were preserved. Frontend HTTP 200, development=true, required=false, readiness log, and embedded frontend bytes were verified; current bundle is index-DnVucHDT.js.
- Evidence is local and synthetic. Existing published revisions remain unchanged until the operator saves, physically tests, and publishes a new revision. No installer was rebuilt and no physical print was performed.
