package identity

import "strings"

// DefaultDialCode is the country calling code assumed for numbers typed without
// one. The clinic serves Egypt, so a local "01012345678" means "+20 1012345678".
const DefaultDialCode = "20"

// PhoneDigits returns the international digits of a phone number without the
// leading "+" ("201012345678"), or "" when the text is not a phone number.
// The UI stores "+20 1012345678"; older records hold the local "01012345678".
// Both, and the "0020" spelling, give the same digits so lookups can match.
func PhoneDigits(value string) string {
	var digits strings.Builder
	plus := false
	for i, r := range strings.TrimSpace(value) {
		switch {
		case r >= '0' && r <= '9':
			digits.WriteRune(r)
		case r >= '٠' && r <= '٩':
			digits.WriteRune('0' + r - '٠')
		case r >= '۰' && r <= '۹':
			digits.WriteRune('0' + r - '۰')
		case r == '+' && i == 0:
			plus = true
		case r == ' ' || r == '-' || r == '(' || r == ')' || r == '.' || r == ' ':
		default:
			return ""
		}
	}
	text := digits.String()
	switch {
	case text == "":
		return ""
	case plus:
		return text
	case strings.HasPrefix(text, "00"):
		return text[2:]
	case strings.HasPrefix(text, "0"):
		return DefaultDialCode + text[1:]
	}
	return text
}

// PhoneForms lists the compact spellings (no spaces) of one number: the
// international "+201012345678" and "00201012345678", plus the local
// "01012345678" for numbers in the default country.
func PhoneForms(value string) []string {
	digits := PhoneDigits(value)
	if digits == "" {
		return nil
	}
	forms := []string{"+" + digits, "00" + digits}
	if national, ok := strings.CutPrefix(digits, DefaultDialCode); ok && national != "" {
		forms = append(forms, "0"+national)
	}
	return forms
}
