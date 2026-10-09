# Native installer assets

`../assets.go` embeds the web product's existing typefaces for private
use by the Windows installer process. The generated font files are ordinary
static TrueType sfnt fonts, with no variable-font tables or webfont wrappers.
They require no installed fonts or additional product runtime.

| Embedded variable | File | GDI face name | Weight |
| --- | --- | --- | --- |
| `setupArabicRegularTTF` | `fonts/NotoSansArabic-Regular.ttf` | Noto Sans Arabic | 400 |
| `setupArabicSemiboldTTF` | `fonts/NotoSansArabic-SemiBold.ttf` | Noto Sans Arabic SemiBold | 600 |
| `setupLatinRegularTTF` | `fonts/Inter-Regular.ttf` | Inter | 400 |
| `setupLatinSemiboldTTF` | `fonts/Inter-SemiBold.ttf` | Inter SemiBold | 600 |

Use the explicit GDI face names above, including `SemiBold`, when selecting the
fonts. The typographic family remains Noto Sans Arabic or Inter; Windows' legacy
family naming separates the 600 faces. This selects the actual semibold outlines.

## Sources and licensing

The installed `web/node_modules/@fontsource/noto-sans-arabic` and
`@fontsource/inter` packages were inspected first. Both are version 5.3.0 and
provide split WOFF/WOFF2 files. To avoid splitting the native text coverage, these
assets use full official Google Fonts source files instead. Their font versions
match the installed webfont versions: Noto Sans Arabic 2.012 and Inter
4.001 (`git-66647c0bb`).

All downloads are pinned to Google Fonts commit
[`2c605eeda2de57af2b34822b79986f5140299862`](https://github.com/google/fonts/tree/2c605eeda2de57af2b34822b79986f5140299862):

- [Noto Sans Arabic source and OFL](https://github.com/google/fonts/tree/2c605eeda2de57af2b34822b79986f5140299862/ofl/notosansarabic)
- [Inter source and OFL](https://github.com/google/fonts/tree/2c605eeda2de57af2b34822b79986f5140299862/ofl/inter)

`font-provenance.json` records the exact source URLs, source and output SHA-256
hashes, build-tool version, byte sizes, font names, weight, glyph counts, and axis
settings. Source checksums are also enforced by `build_fonts.py`.

Noto Sans Arabic is instantiated at width 100 and weight 400 or 600. Inter is
instantiated at optical size 14 and weight 400 or 600. Every variation axis is
fixed, and no glyphs are subsetted. Both Arabic faces preserve the source GSUB,
GPOS, and GDEF tables, including initial, medial, final, required ligature, mark,
and mark-to-mark positioning features.

The fonts are licensed under the SIL Open Font License 1.1. Unmodified source
license texts are included as `fonts/NotoSansArabic-OFL.txt` and
`fonts/Inter-OFL.txt`. Each generated font also includes its complete OFL text in
the readable OpenType name-table license field (name ID 13), so the font bytes
embedded in the installer carry the license and copyright notice with them.

The installer header embeds the user-selected standalone P/R symbol from
`brand/praxisrx-symbol-light.png` and `brand/praxisrx-symbol-dark.png`. These are
the same 1254px transparent RGBA PNGs shipped in `web/public/brand/`. The light
image is the original selected mark; the dark image is its matching recolor.
The symbol keeps its original orientation in both languages and uses a 44
logical pixel image box, including the supplied transparent padding. The name
and slogan share the same inset, and the release version retains its own gap.
Clinic-selected logos remain separate. Window and browser icons are unchanged.
Source identifiers and file hashes are recorded in [symbol provenance](../../../docs/brand-assets.md).

The native renderer decodes each theme image once, applies an area filter to its
full premultiplied color channels at the current DPI, and caches those immutable
pixels. It uses the same temporary BGRA bitmap and Win32 `AlphaBlend` path as the
action icons; it retains no native bitmap or drawing-context handles. The PNGs
are used directly, without tracing, tinting, mirroring or shape replacement.

Action buttons reuse the application's existing `lucide-react` 0.468.0 library:
`Languages`, `Moon`, `Sun`, `Copy`, `Check`, `Eye`, and `EyeOff`. These are action icons,
not a product logo. `icons/*.svg` preserve the library's actual paths at its 24px
viewBox and 2px stroke. `icons/*.png` are transparent 128px masks rendered from
those SVGs. `icon-provenance.json` records the source module, SVG, and PNG hashes.
The unmodified ISC license is retained in `icons/LICENSE.txt`, embedded in the
installer, and included in the generated third-party notices.

The native renderer applies an area filter to the mask at the current DPI,
tints it with the theme's enabled or disabled text color, and composites a
premultiplied BGRA bitmap with Win32 `AlphaBlend`. Each bitmap and drawing
context is released after painting. No icon font, browser, Node.js, or additional
runtime is needed on the clinic computer. Native button labels remain available
to Windows accessibility even though the pixels display only the icons.

## Rebuild

The build-only tool is Python with `fontTools==4.66.1`. Dependencies can be isolated under the ignored `.local/`
directory. From the repository root, run:

```powershell
$env:PYTHONPATH = "$PWD/.local/installer-assets-deps"
python cmd/clinic-setup/assets/build_fonts.py
```

The font script downloads missing sources to `.local/installer-assets-sources/`
and verifies their checksums before creating the static files. Use `--source-dir`
to supply a cache for an offline rebuild.

The generated fonts were validated through Windows GDI private in-memory font
registration and selection from both native 32-bit and 64-bit processes. All four
faces selected their expected face name and actual OS/2 weight. Windows Uniscribe
also successfully shaped the Arabic installer phrase in both Arabic faces, with
no missing glyphs. Each temporary registration was removed after verification.
Run `python cmd/clinic-setup/assets/verify_gdi.py` on Windows to repeat the font
selection and shaping checks using the Python standard library.

To regenerate action icons offline from the already installed web dependencies
and Playwright Chromium, run:

```powershell
node cmd/clinic-setup/assets/build_icons.cjs
```

If Playwright's existing browsers are in a different location, set
`PLAYWRIGHT_BROWSERS_PATH` to that directory before running the script. The script
checks the pinned library version and does not download dependencies or images.

Native GDI line metrics at 96 DPI need to be included in layout calculations:
Noto Sans Arabic at 14 px has a 30 px text height (ascent 20, descent 10), while
16 px has a 35 px text height (ascent 23, descent 12). Both weights share those
metrics. Inter's corresponding text heights are 21 px and 23 px.
