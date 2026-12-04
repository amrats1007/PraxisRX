package identity

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base32"
	"encoding/hex"
	"strings"
)

func NewGuardianLinkCode() string {
	var entropy [8]byte
	rand.Read(entropy[:])
	code := base32.StdEncoding.EncodeToString(entropy[:])[:12]
	return code[:4] + "-" + code[4:8] + "-" + code[8:]
}

func GuardianLinkCodeDigest(code string) string {
	code = strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(code), "-", ""))
	if len(code) != 12 {
		return ""
	}
	for _, ch := range code {
		if (ch < 'A' || ch > 'Z') && (ch < '2' || ch > '7') {
			return ""
		}
	}
	hash := sha256.Sum256([]byte(code))
	return hex.EncodeToString(hash[:])
}
