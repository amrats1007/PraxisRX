# Installer and application design QA — PraxisRX 1.0.0-rc.5

Review date: 2026-10-07. This report supersedes the rc.4 design review. The user's new target is a bilingual, light/dark installer with a localized product name and no product-logo symbol. The previous mark-present comparison and its wordmark-weight follow-up no longer define acceptance.

**Findings**

No actionable P0, P1 or P2 findings remain in the reviewed source and visual scope. The exact rc.5 installers satisfy the seven requested changes. Native GDI and browser rendering are coherent adaptations of the same application design; this review does not claim pixel equality between their different forms.

**Acceptance against the user's request**

| Requested change | Evidence and result |
| --- | --- |
| Arabic/English and light/dark like the application | Passed. All four combinations were opened in initial and completed states, with running states compared together. Language and theme controls identify their destination. The catalog translates captions, public setup stages, completion instructions and UI dialogs. State tests preserve paths, checks and credential masking through switches. |
| Remove the product logo from installer and application | Passed. Final installer and fresh application headers contain the product name without the HeartPulse brand symbol. Source review also confirms its removal from public header, sidebar and login. Clinic-logo upload/rendering remains separate and intact. |
| Improve operation-mode radio buttons | Passed. Native auto-radio buttons now appear as consistent tiles with clear selected border, tint and indicator. The real group retains exclusive click/Space/arrow behavior. A regression checks arrow wrapping in the actual wizard rather than a two-control surrogate. |
| Correct vertical scrolling | Passed. Short status text has no redundant scrollbar; long completion text has a themed native vertical scrollbar on the left in Arabic and right in English. Range/page follow the real wrapped EDIT lines. Tests exercise line/page/thumb positions, native keyboard notifications, wheel deltas, both palettes and owner cleanup. A same-language theme change preserves the current reading position. |
| Remove the Windows sentence | Passed. The former Windows 10/11 and 32/64-bit caption is absent from all final installer variants. |
| Remove the installation subtitle | Passed. The former sentence about installing on the clinic computer is absent. The separate clinic-setup heading and relevant form instructions remain. |
| Localize the name and place it according to direction | Passed. Arabic shows “براكسيس أر إكس” on the right; English shows “PraxisRX” on the left. The flow, labels and choices mirror appropriately while paths and credentials keep their natural LTR handling. |

**Source visual truth and comparison boundaries**

- User-provided reference: `C:/Users/amrat/AppData/Local/Temp/codex-clipboard-e85be09b-ea5c-4f7f-8ebf-4c0a92934f8d.png`, 906 × 755 pixels, including Windows frame and the user's red change annotations. This is a previous-screen baseline with requested edits, not a requirement to preserve its marked elements.
- Fresh application truth: `.local/app-brand-review/app-arabic-light.jpg` and `.local/app-brand-review/app-english-dark.jpg`, both 1265 × 712 desktop viewport images. They show the actual application setup view and updated header. The reviewer did not independently remeasure browser CSS viewport or deviceScaleFactor; the comparisons retain the supplied image pixels without resampling.
- Application design source: `web/src/main.tsx`, `auth.tsx`, `i18n.ts` and `style.css`. These files were independently reviewed again. The actual application screenshots confirm visible header language/direction, product-symbol removal, font/palette continuity and clinic-logo upload controls.
- Native implementation: the exact delivered `bin/installers/PraxisRX-Setup-x64.exe` and `PraxisRX-Setup-x86.exe`. Captures use the production native window, controls and GDI renderer with fixed fictional paths and masked dummy credentials. They are not HTML mockups or evidence of an installation on a clinic host.
- The web source is a clinic-identity form; the installer is a storage/network/recovery form. Their content, viewport widths and action hierarchy serve different tasks. Shared typography, palette, surfaces, spacing and language direction are compared without copying web-only fields or its development banner into the installer.
- Native previews capture the client area and exclude Windows title bar/taskbar. The previous-user-screen comparison retains its frame; that frame difference is not scored as a design defect. Application captures are viewport captures, not full-page form captures.

**Combined evidence actually opened**

| Comparison input | Purpose |
| --- | --- |
| `.local/installer-bilingual-review/final-before-after.png` | User-annotated previous screen beside exact final Arabic/light installer; removal and radio/status improvements. |
| `.local/installer-bilingual-review/final-app-native-ar-light.png` | Actual Arabic/light application and exact native installer together at their original pixels. |
| `.local/installer-bilingual-review/final-app-native-en-dark.png` | Actual English/dark application and exact native installer together at their original pixels. |
| `.local/installer-bilingual-review/final-app-native-header-ar-light.png` | Focused original-pixel header comparison: Arabic name, right alignment and symbol removal. |
| `.local/installer-bilingual-review/final-app-native-header-en-dark.png` | Focused original-pixel header comparison: English name, left alignment and dark surfaces. |
| `.local/installer-bilingual-review/final-running-four-variants.png` | All four running variants together; preserved layout, readable fixed paths and frozen actions. |

All four final initial and completion images were additionally opened individually. The final initial/completion contact sheets are available as `final-initial-four-variants.png` and `final-complete-four-variants.png`. Development-only sheets from the earlier review are retained separately and are not substituted for final rc.5 evidence.

**Native capture coverage and density**

The logical native client is 900 × 720. Pixel dimensions follow the requested DPI with integer rounding. No CSS viewport applies to the native window.

| Exact-bundle evidence | Language/theme coverage | Pixel dimensions | State/scale |
| --- | --- | --- | --- |
| `final-x64-{ar,en}-{light,dark}-{initial,running,complete}-96dpi.png` | All four combinations | 900 × 720 | Initial, running, complete; 96 DPI / 1× |
| `final-x64-{ar,en}-{light,dark}-initial-78dpi.png` | All four combinations captured; compact Arabic/dark and English/dark opened independently | 731 × 585 | Initial; 78 DPI / 0.8125× |
| `final-x64-{ar,en}-{light,dark}-initial-120dpi.png` | All four combinations captured; Arabic/light and English/dark opened independently | 1125 × 900 | Initial; 120 DPI / 1.25× |
| `final-x86-{ar,en}-{light,dark}-{initial,complete}-96dpi.png` | All four combinations | 900 × 720 | Initial and complete; 96 DPI / 1× |

There are 28 exact-bundle PNGs in these groups. The reviewer independently verified SHA-256 equality for all eight equivalent x86/x64 initial/completion PNG pairs. The x86 Arabic/dark completion and English/light initial images were also opened independently. Compact and larger views were judged at their own sizes; DPI differences were not treated as mismatches against the 96-DPI images.

**Required fidelity surfaces**

- Fonts and typography: Arabic body/headings/name use privately bundled Noto Sans Arabic regular/semibold; English uses Inter regular/semibold. The Arabic product name now selects the Arabic face directly rather than depending on Inter fallback. The native headings and labels form a readable hierarchy, and no relevant label/action is clipped in the inspected initial, running, completed, compact or larger views. Browser/GDI antialiasing and optical weight differ. The native name is a plain localized caption; the web name retains its existing teal text accent. These are acceptable platform treatments, not a remaining requirement to reproduce the removed logo lockup.
- Spacing and layout rhythm: 24-pixel logical outer spacing, rounded cards, thin borders, separated mode/storage/recovery sections and consistent button/input spacing follow the application. Arabic and English mirror the flow without collisions. All footer actions remain visible in the inspected compact and larger client views. Real frame/work-area fitting is separately covered by tests.
- Colors and tokens: light tokens follow `#f4f7fa`, white surface, `#23354a`, `#5f7085`, `#e3e9ef`, `#087778`, `#e7f5f2` and `#17334e`. Dark tokens follow application `#14212e`, `#1b2c3b`, `#e1eaf1`, `#a0afbf`, `#314556`, `#6ed3c5` and `#24433f`. Active choices, primary actions, fixed paths and status surfaces use the active palette. Fixed data/backup paths are readonly and selectable with explicit muted text, avoiding Windows' forced low-contrast disabled-EDIT gray in dark mode.
- Image quality and asset fidelity: removal of the product-logo symbol is intentional and verified; no replacement medical illustration, handcrafted logo or placeholder asset appears. The native theme embeds fonts only. Asset documentation no longer claims a logo is embedded or asks to rebuild one. The application retains the clinic-selected logo controls; its browser/PWA icon and unrelated clinical decorative icons are outside the requested beside-name symbol removal.
- Copy and content: UI copy is available in both languages, with coherent ready/running/completed labels and separate recovery-phrase/setup-token actions. Removed Windows/subtitle copy stays absent. Public completion text retains the URL and recovery/certificate handoff while omitting both private values. Masked dummy fields are clearly distinct. Unknown technical diagnostics and dynamic paths remain intact rather than being replaced by invented translations.

**Review history and corrections**

1. The user changed the rc.4 target: add both languages/themes, remove the product symbol and two captions, improve choices/scrolling, and localize the name/direction. Exact final before/after and application/native comparisons show those intentional changes. The old mark-present QA and wordmark-weight P3 are superseded.
2. [P2, resolved] The native radio group had no boundary after LAN, so an arrow moved focus into the data path instead of wrapping. This was reproduced independently with exact Win32 styles (`focused id=103`). A WS_GROUP boundary now starts on the following input, initial radio Tab-stop handling is corrected, and the actual-wizard arrow-wrap regression passes.
3. [P2, resolved] Arabic product text initially selected Inter SemiBold and relied on system fallback. It now selects the bundled Noto Sans Arabic SemiBold face; the face-selection regression and final Arabic captures confirm the correction.
4. [P2, resolved] Previously redacted public status could retain the Arabic marker after switching to English, and overlapping credentials needed longest-first replacement. Shared localization/redaction now translates the stored marker and removes longer secrets first. The stored-error regression verifies two English public markers without secret suffixes.
5. Fixed-state palette refinement: development completion images used disabled EDIT controls, allowing Windows to force its gray text color. Readonly, selectable paths now use the theme's explicit muted foreground and matching border/fill. Final running/completion images confirm readable paths in both themes; installation inputs remain frozen.
6. [P2, resolved] Rewriting identical status text on a theme-only switch reset the reading position. Presentation now leaves unchanged status text intact. The native long-completion regression scrolls down, changes theme and confirms the same first visible line.

**Validation and residual limits**

- Fresh independent installer tests passed on amd64 and 386 during this review, and the full installer package passed after the first source corrections. After the final readonly/scroll changes, a fresh selection covering presentation, theme, status, language, radio and Arabic-brand tests passed. Scoped `git diff --check` passed.
- The root release coordinator reported successful full rc.5 build/tests/vet for amd64 and 386, final setup checks/repack, exact payload/plan verification, and 8/8 Chromium journeys in 32.6 seconds against the final standalone server. These broader checks are coordinator-reported, not repeated by this visual reviewer.
- Reviewed release identity from `bin/installers/installers.json`: x64 setup SHA256 `ACC83483346F0B2AD6D297D8C83392BA5B0A6DD22F2C5161A4AA66803BDC5C33`; x86 setup `49343FBC4090C805060CA72584423AB15585E27EBC60CB7225702064B0F29334`. Embedded server SHA256: amd64 `7FE81CE5DA5DA14373C5CB87432D2B677E1309174367E93F1A7601CAC5AE8369`; 386 `C1C38351100676F61129DBE8CC1BCD5357CD4CC6A63B7ACC54ED804BE3E0A512`.
- Native controls retain their input semantics; tests exercise owned hidden controls rather than global keyboard/mouse/clipboard automation. These checks do not establish complete screen-reader accessibility or a physical keyboard/drag walkthrough.
- Fresh application visual evidence covers desktop setup headers/form portions only. It does not independently demonstrate mobile/sidebar appearance or execution of clinic-logo upload; source review confirms the scoped removals/preservation, and the coordinator owns browser workflow verification.
- No actual clinic installation, UAC approval, Windows service/firewall/hosts/certificate modification, router action or clipboard copy was performed for this review. Physical Windows 10/11 installation, mixed-DPI monitor movement, screen-reader assessment and clinic deployment acceptance remain separate checks. No native web console exists; browser-console inspection was not performed by this reviewer.

**Implementation checklist**

- [x] Review the seven requested changes against final visual and source evidence.
- [x] Open actual application and exact native implementation together, including focused headers.
- [x] Inspect all four initial/completion variants and running comparisons.
- [x] Inspect compact Arabic/English dark and larger-scale representative views.
- [x] Verify x86/x64 equivalent preview bytes and open representative x86 states.
- [x] Recheck radio grouping, Arabic face, stored redaction, readonly palettes and scroll-position corrections.
- [x] Preserve independent masked recovery/setup values and frozen installation settings.
- [ ] Complete physical deployment and accessibility acceptance on clinic hardware.

final result: passed
