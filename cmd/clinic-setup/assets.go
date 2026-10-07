//go:build windows

package main

import _ "embed"

// These static fonts are loaded privately for this installer process. Their
// Open Font Licenses are included in the font name table and assets/fonts/.

//go:embed assets/fonts/NotoSansArabic-Regular.ttf
var setupArabicRegularTTF []byte

//go:embed assets/fonts/NotoSansArabic-SemiBold.ttf
var setupArabicSemiboldTTF []byte

//go:embed assets/fonts/Inter-Regular.ttf
var setupLatinRegularTTF []byte

//go:embed assets/fonts/Inter-SemiBold.ttf
var setupLatinSemiboldTTF []byte
