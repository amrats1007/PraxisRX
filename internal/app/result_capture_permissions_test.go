package app

import "testing"

func TestCreateOnlyResultReportRetainsItsOriginalCapturePermissionOnReplay(t *testing.T) {
	a, _, _ := fileFixture(t)
	capture := fileActor(t, a, "capture-only-operator", "staff", []string{"results.create", "attachments.upload"})
	first := filePNG(t, a, capture, "first-report", map[string]string{"testOrderId": "order"})
	fileStatus(t, first, 200)
	id := fileData(t, first)["id"]
	replay := filePNG(t, a, capture, "first-report", map[string]string{"testOrderId": "order"})
	fileStatus(t, replay, 200)
	if fileData(t, replay)["id"] != id {
		t.Fatal("report replay changed the attachment")
	}
	fileStatus(t, filePNG(t, a, capture, "new-correction", map[string]string{"testOrderId": "order"}), 403)
	var count int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM attachments WHERE test_order_id='order'`).Scan(&count); err != nil || count != 1 {
		t.Fatalf("capture replay duplicated the report: count=%d err=%v", count, err)
	}
}
