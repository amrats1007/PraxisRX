package store

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestPaymentMethodMigrationPreservesLegacyRowsAndSnapshots(t *testing.T) {
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "legacy.db")+"?_pragma=foreign_keys(1)")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	_, err = db.Exec(`CREATE TABLE appointments(id TEXT PRIMARY KEY);
CREATE TABLE appointment_payment_choices(appointment_id TEXT PRIMARY KEY REFERENCES appointments(id) ON DELETE CASCADE,payment_mode TEXT NOT NULL CHECK(payment_mode IN ('later','cash','transfer')),transfer_type TEXT NOT NULL DEFAULT '',CHECK((payment_mode='transfer' AND transfer_type IN ('instapay','wallet')) OR (payment_mode IN ('later','cash') AND transfer_type='')));
CREATE TABLE reception_refunds(id TEXT PRIMARY KEY,payment_mode TEXT NOT NULL,transfer_type TEXT NOT NULL DEFAULT '',amount_minor INTEGER NOT NULL);
INSERT INTO appointments VALUES('cash'),('unpaid'),('instapay'),('wallet'),('custom'),('root-only');
INSERT INTO appointment_payment_choices(appointment_id,payment_mode,transfer_type) VALUES('cash','cash',''),('unpaid','later',''),('instapay','transfer','instapay'),('wallet','transfer','wallet');
INSERT INTO reception_refunds VALUES('refund','transfer','wallet',1234);`)
	if err != nil {
		t.Fatal(err)
	}
	migrate := func() {
		t.Helper()
		tx, err := db.BeginTx(t.Context(), nil)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback()
		if err = applyPaymentMethodChoices(t.Context(), tx); err != nil {
			t.Fatal(err)
		}
		if err = tx.Commit(); err != nil {
			t.Fatal(err)
		}
	}
	migrate()
	for _, expected := range []struct{ id, mode, sub, ar, en string }{
		{"cash", "cash", "", "كاش", "Cash"}, {"unpaid", "later", "", "غير مدفوع", "Unpaid"},
		{"instapay", "transfer", "instapay", "انستاباى", "InstaPay"}, {"wallet", "transfer", "wallet", "محفظة الكترونية", "Electronic wallet"},
	} {
		var mode, sub, ar, en string
		if err = db.QueryRow(`SELECT payment_mode,transfer_type,payment_label_ar,payment_label_en FROM appointment_payment_choices WHERE appointment_id=?`, expected.id).Scan(&mode, &sub, &ar, &en); err != nil {
			t.Fatal(err)
		}
		if mode != expected.mode || sub != expected.sub || ar != expected.ar || en != expected.en {
			t.Fatalf("%s: %q %q %q %q", expected.id, mode, sub, ar, en)
		}
	}
	var amount int
	var ar, en string
	if err = db.QueryRow(`SELECT amount_minor,payment_label_ar,payment_label_en FROM reception_refunds WHERE id='refund'`).Scan(&amount, &ar, &en); err != nil || amount != 1234 || ar != "محفظة الكترونية" || en != "Electronic wallet" {
		t.Fatal(amount, ar, en, err)
	}
	if _, err = db.Exec(`INSERT INTO appointment_payment_choices(appointment_id,payment_mode,transfer_type,payment_label_ar,payment_label_en) VALUES('custom','card','visa','بطاقة — فيزا','Card — Visa');
INSERT INTO appointment_payment_choices(appointment_id,payment_mode,transfer_type) VALUES('root-only','transfer','');
UPDATE appointment_payment_choices SET payment_label_en='Historical cash' WHERE appointment_id='cash';`); err != nil {
		t.Fatal("arbitrary IDs or optional child rejected", err)
	}
	migrate()
	if err = db.QueryRow(`SELECT payment_label_en FROM appointment_payment_choices WHERE appointment_id='cash'`).Scan(&en); err != nil || en != "Historical cash" {
		t.Fatal("snapshot overwritten", en, err)
	}
	if err = db.QueryRow(`SELECT payment_label_en FROM appointment_payment_choices WHERE appointment_id='custom'`).Scan(&en); err != nil || en != "Card — Visa" {
		t.Fatal("custom row lost", en, err)
	}
	if _, err = db.Exec(`DELETE FROM appointments WHERE id='custom'`); err != nil {
		t.Fatal(err)
	}
	var count int
	if err = db.QueryRow(`SELECT COUNT(*) FROM appointment_payment_choices`).Scan(&count); err != nil || count != 5 {
		t.Fatal("foreign key cascade or rows lost", count, err)
	}
}
