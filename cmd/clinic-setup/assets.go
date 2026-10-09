//go:build windows

package main

import "embed"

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

// The installer reuses Lucide action icons from the application's pinned
// package. PNGs contain transparent masks; runtime tint follows the theme.
//
//go:embed assets/icons/*.png assets/icons/LICENSE.txt
var setupIconAssets embed.FS

//go:embed assets/brand/*.png
var setupBrandAssets embed.FS
