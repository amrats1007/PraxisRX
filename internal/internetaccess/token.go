package internetaccess

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"regexp"
	"strings"

	"github.com/google/uuid"
)

var (
	ErrInvalidToken   = errors.New("invalid tunnel token")
	accountTagPattern = regexp.MustCompile(`^[0-9a-f]{32}$`)
)

// TunnelToken is the non-secret identity inside a Cloudflare tunnel token.
type TunnelToken struct {
	AccountTag string
	TunnelID   string
}

// ParseToken checks the shape of a remotely managed tunnel token (base64 JSON
// with account tag "a", tunnel ID "t" and secret "s") without keeping the secret.
func ParseToken(raw string) (TunnelToken, error) {
	if raw != strings.TrimSpace(raw) || len(raw) < 40 || len(raw) > 4096 {
		return TunnelToken{}, ErrInvalidToken
	}
	decoded, err := base64.StdEncoding.DecodeString(raw)
	if err != nil {
		decoded, err = base64.RawStdEncoding.DecodeString(raw)
	}
	if err != nil {
		return TunnelToken{}, ErrInvalidToken
	}
	var body struct {
		AccountTag string `json:"a"`
		TunnelID   string `json:"t"`
		Secret     string `json:"s"`
	}
	if json.Unmarshal(decoded, &body) != nil || !accountTagPattern.MatchString(body.AccountTag) {
		return TunnelToken{}, ErrInvalidToken
	}
	id, err := uuid.Parse(body.TunnelID)
	if err != nil || id.String() != body.TunnelID {
		return TunnelToken{}, ErrInvalidToken
	}
	if secret, err := base64.StdEncoding.DecodeString(body.Secret); err != nil || len(secret) < 32 {
		return TunnelToken{}, ErrInvalidToken
	}
	return TunnelToken{AccountTag: body.AccountTag, TunnelID: body.TunnelID}, nil
}
