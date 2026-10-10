package setup

import "strings"

// Existing migration version 1 derived this exact spelling. Retaining it keeps
// authenticated runtime, shortcut and removal receipts bound to their bytes.
const previousAliasHostname = "PraxisR" + "x"
const previousAliasOrigin = "https://" + previousAliasHostname + ":8443"

// DisplayOrigin uses the canonical product spelling for the branded clinic DNS
// origin. It never changes stored configuration, public kits or ownership data.
func DisplayOrigin(origin string) string {
	if isBrandedLocalOrigin(origin) {
		return "https://PraxisRX:8443"
	}
	return origin
}

// Only DNS hostname case may vary. Scheme, port and every other URL component
// stay exact so this cannot broaden local-only installation authority.
func isBrandedLocalOrigin(origin string) bool {
	host, ok := strings.CutPrefix(origin, "https://")
	if !ok {
		return false
	}
	host, ok = strings.CutSuffix(host, ":8443")
	return ok && len(host) == len("PraxisRX") && strings.EqualFold(host, "PraxisRX")
}
