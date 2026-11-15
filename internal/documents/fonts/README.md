Embedded font assets are unmodified upstream font files licensed under SIL OFL 1.1.

- Amiri-Regular.ttf: https://github.com/google/fonts/blob/main/ofl/amiri/Amiri-Regular.ttf
- Amiri-OFL.txt: https://github.com/google/fonts/blob/main/ofl/amiri/OFL.txt
- NotoSans.ttf: https://github.com/google/fonts/blob/main/ofl/notosans/NotoSans%5Bwdth,wght%5D.ttf
- NotoSans-OFL.txt: https://github.com/google/fonts/blob/main/ofl/notosans/OFL.txt
- NotoSansArabic.ttf: https://github.com/google/fonts/blob/main/ofl/notosansarabic/NotoSansArabic%5Bwdth,wght%5D.ttf
- NotoSansArabic-OFL.txt: https://github.com/google/fonts/blob/main/ofl/notosansarabic/OFL.txt
- Cairo.ttf: https://github.com/google/fonts/blob/main/ofl/cairo/Cairo%5Bslnt,wght%5D.ttf
- Cairo-OFL.txt: https://github.com/google/fonts/blob/main/ofl/cairo/OFL.txt
- Almarai-Regular.ttf: https://github.com/google/fonts/blob/main/ofl/almarai/Almarai-Regular.ttf
- Almarai-OFL.txt: https://github.com/google/fonts/blob/main/ofl/almarai/OFL.txt
- Tajawal-Regular.ttf: https://github.com/google/fonts/blob/main/ofl/tajawal/Tajawal-Regular.ttf
- Tajawal-OFL.txt: https://github.com/google/fonts/blob/main/ofl/tajawal/OFL.txt
- NotoNaskhArabic.ttf: https://github.com/google/fonts/blob/main/ofl/notonaskharabic/NotoNaskhArabic%5Bwght%5D.ttf
- NotoNaskhArabic-OFL.txt: https://github.com/google/fonts/blob/main/ofl/notonaskharabic/OFL.txt

Retrieved 2026-11-12. Fonts are bundled for the standalone executable; runtime does not read system fonts or call a browser or Office. Every family either covers Arabic and Latin itself or falls back to Amiri and Noto Sans for glyphs it lacks.

Browser preview copies are losslessly packaged as WOFF2 under
`web/src/assets/document-fonts/`. `scripts/build-document-webfonts.py` compares
the decoded OpenType tables to these original TTF files and writes source/output
hashes. No subsetting or family renaming is used. See `docs/performance.md` for
the narrow container-only differences and regeneration instructions. The
original TTF files above remain the server's document-rendering inputs.
