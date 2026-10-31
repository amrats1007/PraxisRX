package app

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

// Reconstruct an archived confirmed receipt without invoking the retired report
// workflow. These rows belong only to the test's temporary database.
func seedHistoricalTransferProof(t *testing.T, a *App, attachment string) (string, string) {
	t.Helper()
	report, payment, stamp := core.ID(), core.ID(), core.Now()
	execFixture(t, a, `INSERT INTO payment_reports(id,patient_id,amount_minor,channel_id,channel_snapshot,reference,transferred_at,proof_id,status,verified_by,verified_at,created_by,created_at) VALUES(?,'child',1000,'retired-bank','{}',?,?,?,'verified','doctor',?,'guardian',?)`, report, "historical-"+report, stamp, attachment, stamp, stamp)
	execFixture(t, a, `INSERT INTO payments(id,patient_id,report_id,method,amount_minor,reference,actor_id,created_at) VALUES(?,'child',?,'transfer',1000,?,'doctor',?)`, payment, report, "historical-"+report, stamp)
	return report, payment
}

func TestRetiredTransferRoutesCannotMutateArchivedReceipts(t *testing.T) {
	a, worker, guardian := fileFixture(t)
	fileStatus(t, filePNG(t, a, guardian, "new-standalone-proof", nil), 403)
	upload := filePNG(t, a, worker, "archived-proof", nil)
	fileStatus(t, upload, 200)
	attachment := fileData(t, upload)["id"].(string)
	execFixture(t, a, "UPDATE attachments SET uploaded_by='guardian' WHERE id=?", attachment)
	report, _ := seedHistoricalTransferProof(t, a, attachment)
	var commandsBefore, commandsAfter int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM commands`).Scan(&commandsBefore); err != nil {
		t.Fatal(err)
	}
	for _, client := range []fileClient{worker, guardian} {
		path := "/api/v1/" + client.portal + "/transfer-reports"
		fileStatus(t, fileJSON(t, a, client, "GET", path+"?patientId=child", "", ""), 404)
		fileStatus(t, fileJSON(t, a, client, "POST", path, "retired-report", `{"patientId":"child","amountMinor":1000,"channelId":"retired-bank","reference":"new-ref","transferredAt":"2026-10-06T08:00:00Z"}`), 404)
	}
	for _, action := range []string{"verify", "reject"} {
		fileStatus(t, fileJSON(t, a, worker, "POST", "/api/v1/staff/transfer-reports/"+report+"/"+action, "retired-"+action, `{"reason":"retired"}`), 404)
	}
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/payment-channels", "", ""), 404)
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM commands`).Scan(&commandsAfter); err != nil || commandsAfter != commandsBefore {
		t.Fatal("retired routes wrote commands", commandsBefore, commandsAfter, err)
	}
	var status string
	var payments int
	if err := a.Engine.DB.QueryRow(`SELECT status FROM payment_reports WHERE id=?`, report).Scan(&status); err != nil || status != "verified" {
		t.Fatal(status, err)
	}
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM payments WHERE report_id=?`, report).Scan(&payments); err != nil || payments != 1 {
		t.Fatal(payments, err)
	}
}
