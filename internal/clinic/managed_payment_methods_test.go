package clinic

import (
	"archive/zip"
	"bytes"
	"io"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestManagedPaymentRefundAndCollectionsKeepRecordedLabels(t *testing.T) {
	h := receptionRefundFixture(t, "waiting", "cash")
	if _, err := h.db.Exec(`UPDATE appointment_payment_choices SET payment_mode='card',transfer_type='visa',payment_label_ar='بطاقة — فيزا',payment_label_en='Card — Visa' WHERE appointment_id='booking'`); err != nil {
		t.Fatal(err)
	}
	options := refundRead(t, h, "visits", "v")
	if options["refundableMinor"] != float64(10000) || options["paymentLabelEn"] != "Card — Visa" {
		t.Fatal("custom paid method lost its refundable balance or label", options)
	}
	body := core.JSON(map[string]any{"kind": "partial", "amountMinor": 3000, "reason": "Return part", "snapshot": options["snapshot"]})
	if code, out := h.call("staff", "POST", "reception/visits/v/refunds", body, "managed-refund"); code != 200 {
		t.Fatal(code, out)
	}
	// Removing definitions never removes the meaning of an existing visit/refund.
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('paymentMethods','{"methods":[]}',1,'2026-10-06T10:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	got := refundRead(t, h, "appointments", "booking")
	if got["refundableMinor"] != float64(7000) || got["paymentLabelAr"] != "بطاقة — فيزا" {
		t.Fatal(got)
	}
	refund := got["refunds"].([]any)[0].(map[string]any)
	if refund["paymentLabelEn"] != "Card — Visa" || refund["paymentLabelAr"] != "بطاقة — فيزا" {
		t.Fatal("refund snapshot label lost", refund)
	}
	out := collectionData(t, h, "from=2026-10-06&to=2026-10-06&method=visa")
	summary := out["summary"].(map[string]any)
	if summary["paidMinor"] != float64(10000) || summary["unpaidMinor"] != float64(0) || summary["refundedMinor"] != float64(3000) {
		t.Fatal(summary)
	}
	visit := out["visits"].([]any)[0].(map[string]any)
	if visit["paymentMethod"] != "visa" || visit["paymentLabelEn"] != "Card — Visa" {
		t.Fatal(visit)
	}
	for lang, want := range map[string]string{"en": "Card — Visa", "ar": "بطاقة — فيزا"} {
		r := httptest.NewRequest("GET", "/api/v1/staff/reports/collections/export?from=2026-10-06&to=2026-10-06&lang="+lang, nil)
		r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"reports.read"}}))
		w := httptest.NewRecorder()
		h.mux.ServeHTTP(w, r)
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		z, err := zip.NewReader(bytes.NewReader(w.Body.Bytes()), int64(w.Body.Len()))
		if err != nil {
			t.Fatal(err)
		}
		for _, file := range z.File {
			if file.Name != "xl/worksheets/sheet2.xml" {
				continue
			}
			reader, err := file.Open()
			if err != nil {
				t.Fatal(err)
			}
			content, err := io.ReadAll(reader)
			reader.Close()
			if err != nil || !strings.Contains(string(content), want) {
				t.Fatal("export lost recorded method name", lang, err, string(content))
			}
		}
	}
	for _, table := range []string{"payments", "charges", "payment_allocations"} {
		var n int
		if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil || n != 0 {
			t.Fatal("custom registration method fabricated ledger entries", table, n, err)
		}
	}
}

func TestManagedRootOnlyTransferIsPaid(t *testing.T) {
	h := receptionRefundFixture(t, "waiting", "cash")
	if _, err := h.db.Exec(`UPDATE appointment_payment_choices SET payment_mode='transfer',transfer_type='',payment_label_ar='تحويل',payment_label_en='Transfer'`); err != nil {
		t.Fatal(err)
	}
	if got := refundRead(t, h, "visits", "v"); got["refundableMinor"] != float64(10000) {
		t.Fatal(got)
	}
	if got := collectionData(t, h, "from=2026-10-06&to=2026-10-06&method=transfer")["summary"].(map[string]any); got["paidMinor"] != float64(10000) {
		t.Fatal(got)
	}
}
