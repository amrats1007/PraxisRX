package identity

import (
	"strings"
	"unicode/utf8"
)

// FTS5 detail=none accepts trigram tokens, not long phrase tokens. Intersect the
// literal trigrams, then retain instr() as the exact substring verification.
// Short terms keep their existing scan semantics; no match is guessed or lost.
func SearchTrigramQuery(normalized string) (string, bool) {
	if !utf8.ValidString(normalized) || strings.ContainsRune(normalized, 0) {
		return "", false
	}
	runes := []rune(normalized)
	if len(runes) < 3 || len(runes) > 256 {
		return "", false
	}
	seen := map[string]bool{}
	terms := []string{}
	for i := 0; i+3 <= len(runes); i++ {
		term := string(runes[i : i+3])
		if !seen[term] {
			seen[term] = true
			terms = append(terms, `"`+strings.ReplaceAll(term, `"`, `""`)+`"`)
		}
	}
	return strings.Join(terms, " AND "), true
}
