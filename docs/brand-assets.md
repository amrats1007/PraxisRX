# PraxisRX system symbol

The system name is always **PraxisRX**, with both R and X uppercase, in both Arabic and English interfaces. Use this spelling in visible names, installer text, exported filenames, documentation and the `PraxisRX-Pediatrics` repository/project folder. Keep the wordmark left-to-right, with adjacent `Praxis` and `RX` spans, even inside Arabic layouts. Existing lowercase package names, asset URLs and browser storage identifiers keep their stable technical identities.

The user selected proposal 1 on 2026-10-09: the navy P/R monogram with a teal diagonal. It represents the PraxisRX system across medical specialties and appears beside the English PraxisRX name in every display language. Clinic-uploaded identity images remain separate.

Clinic-uploaded images fill their rounded frames in the shared workspace header, public homepage, staff and guardian portal entry pages, and setup/settings previews, without internal padding. `object-fit: cover` preserves the image proportions and crops excess edges for non-square images, centered in the frame. This presentation applies on desktop and mobile; it does not modify the uploaded file. Missing or broken images retain each surface's existing clinic fallback.

The light and dark symbols are transparent 1254 × 1254 RGBA PNGs. The light asset is the selected Image Gen output, copied without alteration. The dark asset is an Image Gen edit of that same selected image: its geometry and transparency are preserved, with pale lettering and a mint diagonal for contrast on the dark surface. Neither source artwork uses a custom SVG approximation or a programmatic artwork edit.

| Variant | Image Gen output | SHA256 |
| --- | --- | --- |
| Light | `exec-c6e43691-870c-4e47-9218-eed36af358e8.png` | `9956572D82454EBD64CBE4F8166BC65AD3C6330B2E21198A5D9E97F86108D206` |
| Dark | `exec-8ea66a61-f305-473c-b425-780179c25bc2.png` | `972B1AC4AE49BBB15A34DAC3789EDC3A2439E034E084882C4A9EA0D0862FDFC5` |

Identical asset copies live under `web/public/brand/` and `cmd/clinic-setup/assets/brand/`. The web uses the current theme preference to choose the file. The native installer embeds the files and downsamples premultiplied colors and alpha to the actual DPI before compositing them. The mark is never mirrored for Arabic.

The web presents the symbol on a rounded raised tile with a soft background, border, inner bevel and outer shadow. Light and dark themes have matching palettes, and the compact mobile tile retains the same treatment.

The native installer presents the unchanged symbol on a rounded, softly tinted background with a border, an inner highlight and a lower shadow. These theme-aware layers are drawn by Windows around the PNG's transparent padding; they are not baked into the asset. The existing 44-pixel layout box scales with DPI and keeps the name, version and Arabic reading order aligned.

The PWA install manifest names the product **PraxisRX** and uses 192 × 192 and 512 × 512 PNG installation icons exported from the web's light symbol tile, including the same rounded background, border, bevel and shadow. Run `npm run build:app-icons` in `web/` with the existing Playwright Chromium installed to regenerate `praxisrx-app-icon-192.png` and `praxisrx-app-icon-512.png` from the canonical frame styles and unchanged light artwork. Transparent padding surrounds the tile; the original 1254px light/dark files remain unchanged for web and native rendering. Chromium rejects the original 1254px image as a desktop installation icon because it exceeds its 1024px limit. Browser tabs use the original symbol, with the dark variant selected when the browser reports a dark color scheme. The service worker caches the manifest, installation icons and both original symbols with the app shell and advances the shell cache when browser or installation branding changes. The native window-titlebar icon policy remains in place.

Language and appearance controls use the same pinned Lucide paths in the web app and native installer: Globe at 18 logical pixels for language, Moon/Sun at 19 for switching to dark/light appearance. All use a stroke width of 2. The installer scales these sizes with Windows DPI and retains its native button targets, localized accessible names and tooltips. Its shared dialogs use the same Globe mask. `cmd/clinic-setup/assets/build_icons.cjs` regenerates the native masks from the web application's library and records their source and image hashes in `icon-provenance.json`.
