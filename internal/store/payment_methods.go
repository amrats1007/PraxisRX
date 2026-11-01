package store

import (
	"context"
	"database/sql"
	"strings"
)

// Catalog IDs and historical labels belong to registration metadata. Rebuild the
// old constrained table without changing any recorded appointment choice.
func applyPaymentMethodChoices(ctx context.Context, tx *sql.Tx) error {
	columns := func(table string) (map[string]bool, error) {
		rows, err := tx.QueryContext(ctx, "PRAGMA table_info("+table+")")
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		out := map[string]bool{}
		for rows.Next() {
			var cid, notnull, pk int
			var name, kind string
			var defaultValue any
			if err = rows.Scan(&cid, &name, &kind, &notnull, &defaultValue, &pk); err != nil {
				return nil, err
			}
			out[name] = true
		}
		return out, rows.Err()
	}
	choiceColumns, err := columns("appointment_payment_choices")
	if err != nil {
		return err
	}
	var definition string
	if err = tx.QueryRowContext(ctx, `SELECT sql FROM sqlite_master WHERE type='table' AND name='appointment_payment_choices'`).Scan(&definition); err != nil {
		return err
	}
	if !choiceColumns["payment_label_ar"] || !choiceColumns["payment_label_en"] || strings.Contains(strings.ToUpper(definition), "CHECK") {
		ar, en := "''", "''"
		if choiceColumns["payment_label_ar"] {
			ar = "payment_label_ar"
		}
		if choiceColumns["payment_label_en"] {
			en = "payment_label_en"
		}
		if _, err = tx.ExecContext(ctx, `CREATE TABLE appointment_payment_choices_catalog(appointment_id TEXT PRIMARY KEY REFERENCES appointments(id) ON DELETE CASCADE,payment_mode TEXT NOT NULL,transfer_type TEXT NOT NULL DEFAULT '',payment_label_ar TEXT NOT NULL DEFAULT '',payment_label_en TEXT NOT NULL DEFAULT '');
INSERT INTO appointment_payment_choices_catalog(appointment_id,payment_mode,transfer_type,payment_label_ar,payment_label_en) SELECT appointment_id,payment_mode,transfer_type,`+ar+`,`+en+` FROM appointment_payment_choices;
DROP TABLE appointment_payment_choices;
ALTER TABLE appointment_payment_choices_catalog RENAME TO appointment_payment_choices;`); err != nil {
			return err
		}
	}
	refundColumns, err := columns("reception_refunds")
	if err != nil {
		return err
	}
	for _, column := range []string{"payment_label_ar", "payment_label_en"} {
		if !refundColumns[column] {
			if _, err = tx.ExecContext(ctx, "ALTER TABLE reception_refunds ADD COLUMN "+column+" TEXT NOT NULL DEFAULT ''"); err != nil {
				return err
			}
		}
	}
	for _, table := range []struct {
		name     string
		backfill bool
	}{
		{"appointment_payment_choices", !choiceColumns["payment_label_ar"] || !choiceColumns["payment_label_en"]},
		{"reception_refunds", !refundColumns["payment_label_ar"] || !refundColumns["payment_label_en"]},
	} {
		if !table.backfill {
			continue
		}
		// Backfill known legacy names only. Future catalog changes never rewrite
		// these snapshots, and custom IDs retain their original blank snapshots.
		for _, label := range []struct{ mode, sub, ar, en string }{
			{"later", "", "غير مدفوع", "Unpaid"}, {"cash", "", "كاش", "Cash"}, {"transfer", "", "تحويل", "Transfer"},
			{"transfer", "instapay", "انستاباى", "InstaPay"}, {"transfer", "wallet", "محفظة الكترونية", "Electronic wallet"},
		} {
			if _, err = tx.ExecContext(ctx, "UPDATE "+table.name+" SET payment_label_ar=CASE WHEN payment_label_ar='' THEN ? ELSE payment_label_ar END,payment_label_en=CASE WHEN payment_label_en='' THEN ? ELSE payment_label_en END WHERE payment_mode=? AND transfer_type=?", label.ar, label.en, label.mode, label.sub); err != nil {
				return err
			}
		}
	}
	return nil
}
