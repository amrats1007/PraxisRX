package app

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/auth"
	"github.com/misktech/praxisrx/internal/core"
)

type fileClient struct {
	cookie       *http.Cookie
	csrf, portal string
}

func fileJSON(t *testing.T, a *App, c fileClient, method, path, key, body string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Idempotency-Key", key)
	if c.cookie != nil {
		r.AddCookie(c.cookie)
		r.Header.Set("X-CSRF-Token", c.csrf)
	}
	w := httptest.NewRecorder()
	a.Handler("development").ServeHTTP(w, r)
	return w
}
func fileStatus(t *testing.T, w *httptest.ResponseRecorder, status int) {
	t.Helper()
	if w.Code != status {
		t.Fatalf("wanted %d, got%d: %s", status, w.Code, w.Body.String())
	}
}
func fileData(t *testing.T, w *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var v struct{ Data map[string]any }
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatal(err)
	}
	return v.Data
}
func fileActor(t *testing.T, a *App, id, portal string, permissions []string) fileClient {
	t.Helper()
	if portal == "guardian" {
		// Guardian workflow fixtures explicitly opt in to the portal. Tests for
		// disabled access set the flag themselves, so false is never overwritten.
		execFixture(t, a, `INSERT INTO settings(key,value,updated_at) VALUES('security','{"guardianPortalEnabled":true}','now') ON CONFLICT(key) DO UPDATE SET value=json_set(value,'$.guardianPortalEnabled',json('true')) WHERE json_type(value,'$.guardianPortalEnabled') IS NULL`)
	}
	hash, err := auth.HashPassword("FixturePassword123!")
	if err != nil {
		t.Fatal(err)
	}
	execFixture(t, a, "INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES(?,?,?,?,?,?,?)", id, portal, id, id, hash, core.JSON(permissions), core.Now())
	w := fileJSON(t, a, fileClient{}, "POST", "/api/v1/"+portal+"/auth/login", "", core.JSON(map[string]string{"username": id, "password": "FixturePassword123!"}))
	fileStatus(t, w, 200)
	return fileClient{w.Result().Cookies()[0], fileData(t, w)["csrf"].(string), portal}
}
func fileFixture(t *testing.T) (*App, fileClient, fileClient) {
	t.Helper()
	a := testApp(t)
	doctor := fileActor(t, a, "doctor", "staff", []string{"*"})
	guardian := fileActor(t, a, "guardian", "guardian", []string{})
	execFixture(t, a, "INSERT INTO patients(id,name,dob,created_at) VALUES('child','Child','2020-01-01',?)", core.Now())
	execFixture(t, a, "INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('binding','guardian','child','parent','doctor',?,'verified in person')", core.Now())
	for _, kind := range []string{"terms", "privacy", "refund"} {
		execFixture(t, a, "INSERT INTO policies(id,kind,language,title,content,version,published,created_at) VALUES(?,?,'en','Policy','Content',2,1,?)", kind, kind, core.Now())
		execFixture(t, a, "INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) VALUES('guardian',?,?)", kind, core.Now())
	}
	execFixture(t, a, "INSERT INTO test_orders(id,patient_id,name,category,created_at) VALUES('order','child','CBC','lab',?)", core.Now())
	return a, doctor, guardian
}
func filePNG(t *testing.T, a *App, c fileClient, key string, fields map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var content bytes.Buffer
	if err := png.Encode(&content, image.NewNRGBA(image.Rect(0, 0, 4, 4))); err != nil {
		t.Fatal(err)
	}
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	part, err := mw.CreateFormFile("file", "lab.png")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = part.Write(content.Bytes()); err != nil {
		t.Fatal(err)
	}
	if err = mw.WriteField("patientId", "child"); err != nil {
		t.Fatal(err)
	}
	for key, value := range fields {
		if err = mw.WriteField(key, value); err != nil {
			t.Fatal(err)
		}
	}
	if err = mw.Close(); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("POST", "/api/v1/"+c.portal+"/attachments", &body)
	r.Header.Set("Content-Type", mw.FormDataContentType())
	r.Header.Set("Idempotency-Key", key)
	r.Header.Set("X-CSRF-Token", c.csrf)
	r.AddCookie(c.cookie)
	w := httptest.NewRecorder()
	a.Handler("development").ServeHTTP(w, r)
	return w
}

func TestOrderAttachmentCaptureSavesAndReleasesAllowedResultImmediately(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	out := filePNG(t, a, guardian, "upload", map[string]string{"testOrderId": "order"})
	fileStatus(t, out, 200)
	attachment := fileData(t, out)["id"].(string)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+attachment, "", ""), 200)
	var status string
	var version int
	a.Engine.DB.QueryRow("SELECT status,version FROM test_orders WHERE id='order'").Scan(&status, &version)
	if status != "resulted" {
		t.Fatalf("uploaded order stranded in %s", status)
	}
	capture := fileJSON(t, a, doctor, "POST", "/api/v1/staff/test-orders/order/result", "capture", core.JSON(map[string]any{"version": version, "result": map[string]any{"hemoglobin": 12.5}, "reason": "Transcribed the uploaded laboratory report"}))
	fileStatus(t, capture, 200)
	version = int(fileData(t, capture)["version"].(float64))
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/test-orders/order/review", "review", core.JSON(map[string]any{"version": version, "restricted": false})), 404)
	downloaded := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+attachment, "", "")
	fileStatus(t, downloaded, 200)
	if downloaded.Header().Get("Content-Type") != "image/png" {
		t.Fatal("reviewed PNG not returned")
	}
	records := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/records?patientId=child", "", "")
	fileStatus(t, records, 200)
	if !strings.Contains(records.Body.String(), "hemoglobin") {
		t.Fatal("reviewed signed result not visible")
	}
}

func TestDocumentOnlyOrderSaveAndReasonedAdditionalUpload(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	out := filePNG(t, a, guardian, "document", map[string]string{"testOrderId": "order"})
	fileStatus(t, out, 200)
	id := fileData(t, out)["id"].(string)
	var version int
	a.Engine.DB.QueryRow("SELECT version FROM test_orders WHERE id='order'").Scan(&version)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/test-orders/order/review", "review-document", core.JSON(map[string]any{"version": version, "restricted": false})), 404)
	var signed int
	a.Engine.DB.QueryRow("SELECT COUNT(*) FROM records WHERE kind='test_result' AND status='saved' AND json_extract(body,'$.testOrderId')='order'").Scan(&signed)
	if signed != 1 {
		t.Fatal("document review has no signed metadata record")
	}
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 200)
	fileStatus(t, filePNG(t, a, guardian, "no-reason", map[string]string{"testOrderId": "order"}), 200)
	fileStatus(t, filePNG(t, a, guardian, "revision", map[string]string{"testOrderId": "order", "reason": "Laboratory issued an additional page"}), 200)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 200)
	a.Engine.DB.QueryRow("SELECT version FROM test_orders WHERE id='order'").Scan(&version)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/test-orders/order/review", "review-revision", core.JSON(map[string]any{"version": version, "restricted": false})), 404)
	var drafts int
	a.Engine.DB.QueryRow("SELECT COUNT(*) FROM records WHERE kind='test_result' AND status='draft'").Scan(&drafts)
	if drafts != 0 {
		t.Fatal("review left a pending result draft")
	}
}

func TestCancelledOrderRejectsAttachmentWithoutChangingState(t *testing.T) {
	a, _, guardian := fileFixture(t)
	execFixture(t, a, "UPDATE test_orders SET status='cancelled' WHERE id='order'")
	fileStatus(t, filePNG(t, a, guardian, "cancelled", map[string]string{"testOrderId": "order"}), 409)
	var status string
	var count int
	a.Engine.DB.QueryRow("SELECT status FROM test_orders WHERE id='order'").Scan(&status)
	a.Engine.DB.QueryRow("SELECT COUNT(*) FROM attachments").Scan(&count)
	if status != "cancelled" || count != 0 {
		t.Fatal("cancelled order was resurrected or attachment persisted")
	}
}

func TestTransferVerifierCanReadOnlyExplicitUnlinkedPaymentProof(t *testing.T) {
	a, _, guardian := fileFixture(t)
	verifier := fileActor(t, a, "verifier", "staff", []string{"payments.verify"})
	proof := filePNG(t, a, guardian, "proof", nil)
	fileStatus(t, proof, 200)
	id := fileData(t, proof)["id"].(string)
	other := filePNG(t, a, guardian, "other", nil)
	fileStatus(t, other, 200)
	otherID := fileData(t, other)["id"].(string)
	execFixture(t, a, "INSERT INTO settings(key,value,updated_at) VALUES('paymentChannels',?,?)", `[{"id":"bank","label":"Bank","account":"123","beneficiary":"Clinic","enabled":true}]`, core.Now())
	report := fileJSON(t, a, guardian, "POST", "/api/v1/guardian/transfer-reports", "report", core.JSON(map[string]any{"patientId": "child", "amountMinor": 1000, "channelId": "bank", "reference": "ref", "transferredAt": core.Now(), "proofId": id}))
	fileStatus(t, report, 200)
	fileStatus(t, fileJSON(t, a, verifier, "GET", "/api/v1/staff/attachments/"+id, "", ""), 200)
	denied := fileJSON(t, a, verifier, "GET", "/api/v1/staff/attachments/"+otherID, "", "")
	if denied.Code != 403 && denied.Code != 404 {
		t.Fatalf("unrelated file exposed: %d", denied.Code)
	}
	listed := fileJSON(t, a, verifier, "GET", "/api/v1/staff/attachments?patientId=child", "", "")
	fileStatus(t, listed, 200)
	if !strings.Contains(listed.Body.String(), id) || strings.Contains(listed.Body.String(), otherID) {
		t.Fatal("proof listing exposed unrelated attachments")
	}
	execFixture(t, a, "UPDATE attachments SET test_order_id='order' WHERE id=?", id)
	denied = fileJSON(t, a, verifier, "GET", "/api/v1/staff/attachments/"+id, "", "")
	if denied.Code != 403 && denied.Code != 404 {
		t.Fatal("clinical attachment exposed through reused proof link")
	}
}

func TestGranularFinanceRolesCanReadTheirWorkQueues(t *testing.T) {
	a, _, _ := fileFixture(t)
	for _, permission := range []string{"payments.verify", "refunds.approve", "refunds.execute"} {
		t.Run(permission, func(t *testing.T) {
			c := fileActor(t, a, strings.ReplaceAll(permission, ".", "_"), "staff", []string{permission})
			fileStatus(t, fileJSON(t, a, c, "GET", "/api/v1/staff/payments?patientId=child", "", ""), 200)
			if permission == "payments.verify" {
				fileStatus(t, fileJSON(t, a, c, "GET", "/api/v1/staff/transfer-reports?patientId=child", "", ""), 200)
				fileStatus(t, fileJSON(t, a, c, "POST", "/api/v1/staff/payments/cash", "unauthorized-cash", `{"patientId":"child","amountMinor":1000}`), 403)
			} else {
				fileStatus(t, fileJSON(t, a, c, "GET", "/api/v1/staff/refunds?patientId=child", "", ""), 200)
			}
		})
	}
}

func TestLabRevisionRetainsRestrictedAncestryAcrossDownloadAndAPI(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	uploaded := filePNG(t, a, guardian, "first", map[string]string{"testOrderId": "order"})
	fileStatus(t, uploaded, 200)
	id := fileData(t, uploaded)["id"].(string)
	var version int
	a.Engine.DB.QueryRow("SELECT version FROM test_orders WHERE id='order'").Scan(&version)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/test-orders/order/review", "first-review", core.JSON(map[string]any{"version": version})), 404)
	var record string
	a.Engine.DB.QueryRow("SELECT id,version FROM records WHERE kind='test_result' AND status='saved'").Scan(&record, &version)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/records/"+record+"/restrict", "restrict", core.JSON(map[string]any{"version": version, "restricted": true, "reason": "Doctor confidentiality decision"})), 200)
	fileStatus(t, filePNG(t, a, guardian, "second", map[string]string{"testOrderId": "order", "reason": "Corrected laboratory page"}), 200)
	a.Engine.DB.QueryRow("SELECT version FROM test_orders WHERE id='order'").Scan(&version)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/test-orders/order/review", "second-review", core.JSON(map[string]any{"version": version, "restricted": false})), 404)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 404)
	visible := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/records?patientId=child", "", "")
	fileStatus(t, visible, 200)
	if !strings.Contains(visible.Body.String(), `"data":[]`) {
		t.Fatalf("restricted result ancestry leaked: %s", visible.Body.String())
	}
}

func TestLabAttachmentNotifiesResultCaptureStaffAndBoundGuardian(t *testing.T) {
	a, _, guardian := fileFixture(t)
	capture := fileActor(t, a, "capture", "staff", []string{"results.capture"})
	fileStatus(t, filePNG(t, a, guardian, "notify-lab", map[string]string{"testOrderId": "order"}), 200)
	notified := fileJSON(t, a, capture, "GET", "/api/v1/staff/notifications", "", "")
	fileStatus(t, notified, 200)
	if !strings.Contains(notified.Body.String(), `"action":"test.attachment"`) || !strings.Contains(notified.Body.String(), `"resource":"order"`) {
		t.Fatalf("result capture staff missed lab notification: %s", notified.Body.String())
	}
	hidden := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/notifications", "", "")
	fileStatus(t, hidden, 200)
	if !strings.Contains(hidden.Body.String(), "test.visibility.changed") {
		t.Fatal("saved result attachment did not refresh bound guardian")
	}
}
