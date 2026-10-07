"""Verify private native font selection and Arabic shaping on Windows.

Uses Python's standard library only. Registrations live in this process and are
removed in finally blocks; this never installs fonts or changes the registry.
"""

import ctypes
import struct
from ctypes import wintypes
from pathlib import Path


class LOGFONTW(ctypes.Structure):
    _fields_ = [(name, wintypes.LONG) for name in (
        "lfHeight", "lfWidth", "lfEscapement", "lfOrientation", "lfWeight"
    )] + [(name, wintypes.BYTE) for name in (
        "lfItalic", "lfUnderline", "lfStrikeOut", "lfCharSet", "lfOutPrecision",
        "lfClipPrecision", "lfQuality", "lfPitchAndFamily"
    )] + [("lfFaceName", wintypes.WCHAR * 32)]


class TEXTMETRICW(ctypes.Structure):
    _fields_ = [(name, wintypes.LONG) for name in (
        "tmHeight", "tmAscent", "tmDescent", "tmInternalLeading", "tmExternalLeading",
        "tmAveCharWidth", "tmMaxCharWidth", "tmWeight", "tmOverhang",
        "tmDigitizedAspectX", "tmDigitizedAspectY"
    )] + [(name, wintypes.WCHAR) for name in (
        "tmFirstChar", "tmLastChar", "tmDefaultChar", "tmBreakChar"
    )] + [(name, wintypes.BYTE) for name in (
        "tmItalic", "tmUnderlined", "tmStruckOut", "tmPitchAndFamily", "tmCharSet"
    )]


class SCRIPT_ANALYSIS(ctypes.Structure):
    _fields_ = [("flags", wintypes.WORD), ("state", wintypes.WORD)]


class SCRIPT_ITEM(ctypes.Structure):
    _fields_ = [("position", ctypes.c_int), ("analysis", SCRIPT_ANALYSIS)]


def main():
    gdi = ctypes.WinDLL("gdi32", use_last_error=True)
    usp = ctypes.WinDLL("usp10")
    pointer = ctypes.c_void_p
    word_pointer = ctypes.POINTER(wintypes.WORD)
    signatures = {
        "AddFontMemResourceEx": ([pointer, wintypes.DWORD, pointer, ctypes.POINTER(wintypes.DWORD)], pointer),
        "RemoveFontMemResourceEx": ([pointer], wintypes.BOOL),
        "CreateCompatibleDC": ([pointer], pointer),
        "CreateFontIndirectW": ([ctypes.POINTER(LOGFONTW)], pointer),
        "SelectObject": ([pointer, pointer], pointer),
        "GetTextFaceW": ([pointer, ctypes.c_int, wintypes.LPWSTR], ctypes.c_int),
        "GetTextMetricsW": ([pointer, ctypes.POINTER(TEXTMETRICW)], wintypes.BOOL),
        "GetFontData": ([pointer, wintypes.DWORD, wintypes.DWORD, pointer, wintypes.DWORD], wintypes.DWORD),
        "GetGlyphIndicesW": ([pointer, wintypes.LPCWSTR, ctypes.c_int, word_pointer, wintypes.DWORD], wintypes.DWORD),
        "DeleteObject": ([pointer], wintypes.BOOL),
        "DeleteDC": ([pointer], wintypes.BOOL),
    }
    for name, (args, result) in signatures.items():
        getattr(gdi, name).argtypes = args
        getattr(gdi, name).restype = result
    usp.ScriptItemize.argtypes = [wintypes.LPCWSTR, ctypes.c_int, ctypes.c_int, pointer, pointer, ctypes.POINTER(SCRIPT_ITEM), ctypes.POINTER(ctypes.c_int)]
    usp.ScriptItemize.restype = wintypes.LONG
    usp.ScriptShape.argtypes = [pointer, ctypes.POINTER(pointer), wintypes.LPCWSTR, ctypes.c_int, ctypes.c_int, ctypes.POINTER(SCRIPT_ANALYSIS), word_pointer, word_pointer, word_pointer, ctypes.POINTER(ctypes.c_int)]
    usp.ScriptShape.restype = wintypes.LONG
    usp.ScriptFreeCache.argtypes = [ctypes.POINTER(pointer)]
    usp.ScriptFreeCache.restype = wintypes.LONG

    font_dir = Path(__file__).resolve().parent / "fonts"
    faces = [
        ("NotoSansArabic-Regular.ttf", "Noto Sans Arabic", 400),
        ("NotoSansArabic-SemiBold.ttf", "Noto Sans Arabic SemiBold", 600),
        ("Inter-Regular.ttf", "Inter", 400),
        ("Inter-SemiBold.ttf", "Inter SemiBold", 600),
    ]
    buffers, handles = [], []
    dc = gdi.CreateCompatibleDC(None)
    assert dc
    try:
        for filename, family, weight in faces:
            data = (font_dir / filename).read_bytes()
            buffer = ctypes.create_string_buffer(data)
            buffers.append(buffer)
            count = wintypes.DWORD()
            handle = gdi.AddFontMemResourceEx(buffer, len(data), None, ctypes.byref(count))
            assert handle and count.value == 1, (filename, count.value, ctypes.get_last_error())
            handles.append(handle)

        for filename, family, weight in faces:
            for pixel_size in (14, 16):
                lf = LOGFONTW()
                lf.lfHeight, lf.lfWeight, lf.lfCharSet, lf.lfQuality = -pixel_size, weight, 1, 5
                lf.lfFaceName = family
                font = gdi.CreateFontIndirectW(ctypes.byref(lf))
                assert font
                old = gdi.SelectObject(dc, font)
                try:
                    selected = ctypes.create_unicode_buffer(128)
                    assert gdi.GetTextFaceW(dc, 128, selected)
                    assert selected.value == family, (filename, selected.value)
                    table = int.from_bytes(b"OS/2", "little")
                    size = gdi.GetFontData(dc, table, 0, None, 0)
                    assert size != 0xffffffff
                    data = ctypes.create_string_buffer(size)
                    assert gdi.GetFontData(dc, table, 0, data, size) == size
                    assert struct.unpack(">H", data.raw[4:6])[0] == weight
                    metrics = TEXTMETRICW()
                    assert gdi.GetTextMetricsW(dc, ctypes.byref(metrics))
                    print(f"{family} weight={weight} em={pixel_size}px height={metrics.tmHeight} ascent={metrics.tmAscent} descent={metrics.tmDescent} internalLeading={metrics.tmInternalLeading} externalLeading={metrics.tmExternalLeading}")

                    if filename.startswith("NotoSansArabic"):
                        text = "تثبيت عيادة الأطفال"
                        items = (SCRIPT_ITEM * (len(text) + 2))()
                        count = ctypes.c_int()
                        assert usp.ScriptItemize(text, len(text), len(text) + 1, None, None, items, ctypes.byref(count)) == 0
                        cache = pointer()
                        try:
                            for item_index in range(count.value):
                                item = items[item_index]
                                run = text[item.position:items[item_index + 1].position]
                                maximum = len(run) * 3 + 16
                                glyphs = (wintypes.WORD * maximum)()
                                clusters = (wintypes.WORD * len(run))()
                                attributes = (wintypes.WORD * maximum)()
                                glyph_count = ctypes.c_int()
                                result = usp.ScriptShape(dc, ctypes.byref(cache), run, len(run), maximum, ctypes.byref(item.analysis), glyphs, clusters, attributes, ctypes.byref(glyph_count))
                                assert result == 0, (filename, hex(result & 0xffffffff))
                                shaped = list(glyphs[:glyph_count.value])
                                assert shaped and 0 not in shaped and 0xffff not in shaped
                                nominal = (wintypes.WORD * len(run))()
                                assert gdi.GetGlyphIndicesW(dc, run, len(run), nominal, 1) != 0xffffffff
                                assert shaped != list(nominal) and shaped != list(nominal)[::-1]
                                print(f"  Uniscribe Arabic shaping: {len(run)} characters -> {glyph_count.value} contextual glyphs; no missing glyphs")
                        finally:
                            assert usp.ScriptFreeCache(ctypes.byref(cache)) == 0
                finally:
                    gdi.SelectObject(dc, old)
                    assert gdi.DeleteObject(font)
    finally:
        assert gdi.DeleteDC(dc)
        for handle in handles:
            assert gdi.RemoveFontMemResourceEx(handle)
    print("All private font registrations removed; no persistent fonts changed.")


if __name__ == "__main__":
    main()
