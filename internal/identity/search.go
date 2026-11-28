package identity

import (
	"context"
	"database/sql"
	"encoding/json"
	"golang.org/x/text/unicode/norm"
	"strings"
	"unicode"
)

// NormalizeSearch folds display text for comparison while preserving stored identity.
func NormalizeSearch(value string) string {
	var out strings.Builder
	for _, r := range norm.NFKC.String(strings.ToLower(value)) {
		if unicode.Is(unicode.Mn, r) || r == 'ـ' {
			continue
		}
		switch r {
		case 'أ', 'إ', 'آ', 'ٱ':
			r = 'ا'
		}
		if r >= '٠' && r <= '٩' {
			r = '0' + r - '٠'
		}
		if r >= '۰' && r <= '۹' {
			r = '0' + r - '۰'
		}
		out.WriteRune(r)
	}
	return strings.Join(strings.Fields(out.String()), " ")
}

// RefreshPatientSearch updates this identity and every canonical ancestor using
// the caller's transaction. Source aliases never change clinical ownership.
func RefreshPatientSearch(ctx context.Context, tx *sql.Tx, id string) error {
	chain, err := tx.QueryContext(ctx, `WITH RECURSIVE ancestors(id,canonical_id) AS (
 SELECT id,canonical_id FROM patients WHERE id=? UNION SELECT p.id,p.canonical_id FROM patients p JOIN ancestors a ON p.id=a.canonical_id
 ) SELECT id FROM ancestors`, id)
	if err != nil {
		return err
	}
	ids := []string{}
	for chain.Next() {
		var value string
		if err = chain.Scan(&value); err != nil {
			chain.Close()
			return err
		}
		ids = append(ids, value)
	}
	err = chain.Err()
	chain.Close()
	if err != nil {
		return err
	}
	for _, ancestor := range ids {
		if err = refreshSearchTerms(ctx, tx, ancestor); err != nil {
			return err
		}
	}
	return nil
}
func refreshSearchTerms(ctx context.Context, tx *sql.Tx, id string) error {
	rows, err := tx.QueryContext(ctx, `WITH RECURSIVE family(id) AS (SELECT id FROM patients WHERE id=? UNION SELECT p.id FROM patients p JOIN family f ON p.canonical_id=f.id)
	 SELECT p.id,p.name,p.phone,p.address,p.guardians,p.contacts,CAST(n.number AS TEXT) FROM patients p JOIN family f ON p.id=f.id JOIN patient_numbers n ON n.patient_id=p.id ORDER BY p.id`, id)
	if err != nil {
		return err
	}
	text := []string{}
	for rows.Next() {
		var values [7]string
		if err = rows.Scan(&values[0], &values[1], &values[2], &values[3], &values[4], &values[5], &values[6]); err != nil {
			rows.Close()
			return err
		}
		text = append(text, values[:4]...)
		text = append(text, PhoneForms(values[2])...)
		text = append(text, values[6])
		for _, raw := range values[4:6] {
			var contacts []map[string]any
			if json.Unmarshal([]byte(raw), &contacts) != nil {
				continue
			}
			for _, contact := range contacts {
				for _, key := range []string{"name", "phone", "address", "identity"} {
					if value, ok := contact[key].(string); ok {
						text = append(text, value)
						if key == "phone" {
							text = append(text, PhoneForms(value)...)
						}
					}
				}
			}
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO patient_search_terms(patient_id,normalized_text) VALUES(?,?) ON CONFLICT(patient_id) DO UPDATE SET normalized_text=excluded.normalized_text`, id, NormalizeSearch(strings.Join(text, " ")))
	return err
}
