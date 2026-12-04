package identity

import (
	"context"
	"strings"
)

// GuardianMatch is an existing guardian portal account that shares an
// identity document number or a phone number with a proposed account.
type GuardianMatch struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Username string `json:"username"`
	Phone    string `json:"phone"`
	Identity string `json:"identity"`
	Address  string `json:"address"`
	Active   bool   `json:"active"`
	// Field names what matched: "identity" or "phone".
	Field string `json:"field"`
}

// ASCIIDigits replaces Arabic-Indic and Persian digits with ASCII ones and
// trims surrounding space, so "٢٩٠٠١" and "29001" are stored alike.
func ASCIIDigits(value string) string {
	return strings.Map(func(r rune) rune {
		switch {
		case r >= '٠' && r <= '٩':
			return '0' + r - '٠'
		case r >= '۰' && r <= '۹':
			return '0' + r - '۰'
		}
		return r
	}, strings.TrimSpace(value))
}

// GuardianIdentityKey is the comparison form of an identity document number:
// ASCII digits, lower case, without spaces or dashes.
func GuardianIdentityKey(value string) string {
	return strings.NewReplacer(" ", "", "-", "").Replace(strings.ToLower(ASCIIDigits(value)))
}

// GuardianPhoneUsername is the sign-in name suggested for a guardian whose
// username is left empty: the phone number as the guardian dials it locally
// ("01012345678"), or its international digits for other countries. It is
// "" when the phone is not a number.
func GuardianPhoneUsername(phone string) string {
	digits := PhoneDigits(phone)
	if digits == "" {
		return ""
	}
	if national, ok := strings.CutPrefix(digits, DefaultDialCode); ok && national != "" {
		return "0" + national
	}
	return digits
}

// GuardianMatches checks established accounts for staff duplicate detection.
// A pending self-registration doesn't reserve its claimed identity or phone.
func GuardianMatches(ctx context.Context, q Queryer, phone, identity string) ([]GuardianMatch, error) {
	out := []GuardianMatch{}
	seen := map[string]bool{}
	collect := func(field, query string, match func(GuardianMatch) bool, args ...any) error {
		rows, err := q.QueryContext(ctx, query, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for count := 0; count < 5 && rows.Next(); {
			var m GuardianMatch
			var active int
			if err := rows.Scan(&m.ID, &m.Name, &m.Username, &m.Phone, &m.Identity, &m.Address, &active); err != nil {
				return err
			}
			if seen[m.ID] || match != nil && !match(m) {
				continue
			}
			seen[m.ID] = true
			m.Active, m.Field = active == 1, field
			out = append(out, m)
			count++
		}
		return rows.Err()
	}
	const columns = `SELECT id,name,username,phone,identity,address,active FROM users
		WHERE portal='guardian' AND NOT EXISTS (SELECT 1 FROM guardian_pending_registrations p WHERE p.guardian_id=users.id) AND `
	if key := GuardianIdentityKey(identity); key != "" {
		if err := collect("identity", columns+"identity<>'' ORDER BY created_at,id", func(m GuardianMatch) bool {
			return GuardianIdentityKey(m.Identity) == key
		}); err != nil {
			return nil, err
		}
	}
	if forms := PhoneForms(phone); forms != nil {
		args := make([]any, len(forms))
		marks := make([]string, len(forms))
		for i, form := range forms {
			args[i], marks[i] = form, "?"
		}
		if err := collect("phone", columns+"REPLACE(REPLACE(phone,' ',''),'-','') IN ("+strings.Join(marks, ",")+") ORDER BY created_at,id LIMIT 5", nil, args...); err != nil {
			return nil, err
		}
	}
	return out, nil
}
