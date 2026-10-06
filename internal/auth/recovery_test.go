package auth

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func recoveryRequest() OfflineRecoveryRequest {
	return OfflineRecoveryRequest{CommandKey: "recover-1", Username: "admin", OperatorID: "CLINIC\\operator", Reason: "Sole administrator forgot password"}
}
func approvedRecovery(context.Context) error { return nil }
func wantAuthError(t *testing.T, err error, code string) {
	t.Helper()
	var typed *core.Error
	if !errors.As(err, &typed) || typed.Code != code {
		t.Fatalf("want error %s, got %v", code, err)
	}
}

func TestOfflineAdministratorRecoveryPreservesAccountAndDeliversOnce(t *testing.T) {
	f := fixture(t)
	perms := []string{"users.manage", "settings.manage", "clinical.sign"}
	oldSession := f.actor("admin", "staff", perms)
	now := time.Now().UTC()
	f.svc.e.Now = func() time.Time { return now }
	called := 0
	proof := func(context.Context) error { called++; return nil }
	in := recoveryRequest()
	credentials, err := RecoverAdministrator(context.Background(), f.svc.e, in, proof)
	if err != nil {
		t.Fatal(err)
	}
	if called != 1 || credentials.UserID != "admin" || credentials.Username != "admin" || credentials.TemporaryPassword == "" || credentials.Activated {
		t.Fatalf("invalid recovery metadata or proof count: called=%d user=%s", called, credentials.UserID)
	}
	expires, err := time.Parse(time.RFC3339Nano, credentials.ExpiresAt)
	if err != nil || !expires.Equal(now.Add(24*time.Hour)) {
		t.Fatalf("invalid temporary expiry %s %v", credentials.ExpiresAt, err)
	}
	var hash, storedPerms, name, reason, response string
	var must, active int
	if err = f.db.QueryRow("SELECT password_hash,permissions,name,must_change,active FROM users WHERE id='admin'").Scan(&hash, &storedPerms, &name, &must, &active); err != nil {
		t.Fatal(err)
	}
	if !VerifyPassword(hash, credentials.TemporaryPassword) || storedPerms != core.JSON(perms) || name != "admin" || must != 1 || active != 1 {
		t.Fatal("recovery altered identity/access or failed to install restricted credential")
	}
	f.db.QueryRow("SELECT reason FROM credential_deliveries WHERE user_id='admin'").Scan(&reason)
	if reason != in.Reason {
		t.Fatalf("missing recovery reason: %s", reason)
	}
	f.db.QueryRow("SELECT response FROM commands WHERE command_key=?", in.CommandKey).Scan(&response)
	if strings.Contains(response, credentials.TemporaryPassword) {
		t.Fatal("plaintext credential persisted")
	}
	var audits, outbox int
	f.db.QueryRow("SELECT COUNT(*) FROM audit WHERE action='administrator.recover'").Scan(&audits)
	f.db.QueryRow("SELECT COUNT(*) FROM outbox WHERE action='administrator.recover'").Scan(&outbox)
	if audits != 1 || outbox != 1 {
		t.Fatalf("recovery missing atomic audit/outbox: %d/%d", audits, outbox)
	}
	replay, err := RecoverAdministrator(context.Background(), f.svc.e, in, proof)
	wantAuthError(t, err, "temporary_credential_reissue_required")
	if replay.TemporaryPassword != "" || called != 2 {
		t.Fatal("replay skipped proof or exposed a credential")
	}
	in.Reason = "Changed reason"
	_, err = RecoverAdministrator(context.Background(), f.svc.e, in, proof)
	wantAuthError(t, err, "idempotency_conflict")
	wantStatus(t, f.request(oldSession, "GET", "/api/v1/staff/auth/me", "", ""), 401)
	loginBody := core.JSON(map[string]string{"username": "admin", "password": credentials.TemporaryPassword})
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", loginBody)
	wantStatus(t, login, 200)
	client := responseClient(t, login)
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", loginBody), 401)
	wantStatus(t, f.request(client, "GET", "/api/v1/staff/settings", "", ""), 403)
	changed := f.request(client, "POST", "/api/v1/staff/auth/change-password", "replacement", `{"password":"RecoveredPermanent123!"}`)
	wantStatus(t, changed, 200)
	client = responseClient(t, changed)
	wantStatus(t, f.request(client, "GET", "/api/v1/staff/settings", "", ""), 200)
}

func TestOfflineRecoveryRequiresProofAndExplicitDisabledAccountActivation(t *testing.T) {
	f := fixture(t)
	f.actor("admin", "staff", []string{"users.manage", "settings.manage"})
	if _, err := f.db.Exec("UPDATE users SET active=0 WHERE id='admin'"); err != nil {
		t.Fatal(err)
	}
	in := recoveryRequest()
	_, err := RecoverAdministrator(context.Background(), f.svc.e, in, nil)
	wantAuthError(t, err, "offline_recovery_unauthorized")
	sentinel := errors.New("elevation or clinic recovery proof failed")
	_, err = RecoverAdministrator(context.Background(), f.svc.e, in, func(context.Context) error { return sentinel })
	if !errors.Is(err, sentinel) {
		t.Fatalf("proof denial lost: %v", err)
	}
	_, err = RecoverAdministrator(context.Background(), f.svc.e, in, approvedRecovery)
	wantAuthError(t, err, "account_disabled")
	in.Activate = true
	_, err = RecoverAdministrator(context.Background(), f.svc.e, in, approvedRecovery)
	wantAuthError(t, err, "activation_reason_required")
	var count int
	f.db.QueryRow("SELECT COUNT(*) FROM credential_deliveries").Scan(&count)
	if count != 0 {
		t.Fatal("rejected recovery mutated credential state")
	}
	in.ActivationReason = "Confirm clinic owner authorized reactivation"
	out, err := RecoverAdministrator(context.Background(), f.svc.e, in, approvedRecovery)
	if err != nil {
		t.Fatal(err)
	}
	if !out.Activated {
		t.Fatal("explicit activation not reported")
	}
	var active int
	var reason string
	f.db.QueryRow("SELECT active FROM users WHERE id='admin'").Scan(&active)
	f.db.QueryRow("SELECT reason FROM credential_deliveries").Scan(&reason)
	if active != 1 || !strings.Contains(reason, in.ActivationReason) {
		t.Fatal("activation or its evidence was not persisted")
	}
}

func TestOfflineRecoveryRejectsMissingAndNonAdministratorAccounts(t *testing.T) {
	for _, tc := range []struct {
		portal string
		perms  []string
		code   string
	}{{"", nil, "not_found"}, {"guardian", []string{}, "not_found"}, {"staff", []string{"users.manage"}, "administrator_required"}} {
		t.Run(tc.portal+tc.code, func(t *testing.T) {
			f := fixture(t)
			if tc.portal != "" {
				f.actor("admin", tc.portal, tc.perms)
			}
			_, err := RecoverAdministrator(context.Background(), f.svc.e, recoveryRequest(), approvedRecovery)
			wantAuthError(t, err, tc.code)
		})
	}
}

func TestOfflineRecoveryRollsBackWhenOutboxCannotBeWritten(t *testing.T) {
	f := fixture(t)
	f.actor("admin", "staff", []string{"*"})
	if _, err := f.db.Exec("CREATE TRIGGER reject_recovery_outbox BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT,'injected outbox failure'); END"); err != nil {
		t.Fatal(err)
	}
	out, err := RecoverAdministrator(context.Background(), f.svc.e, recoveryRequest(), approvedRecovery)
	if err == nil || out.TemporaryPassword != "" {
		t.Fatal("failed transaction delivered a secret")
	}
	var hash string
	f.db.QueryRow("SELECT password_hash FROM users WHERE id='admin'").Scan(&hash)
	if !VerifyPassword(hash, "OriginalPassword123!") {
		t.Fatal("failed recovery changed password")
	}
	for _, table := range []string{"commands", "audit", "outbox", "credential_deliveries"} {
		var count int
		f.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count)
		if count != 0 {
			t.Fatalf("failed recovery persisted %s", table)
		}
	}
	var sessions int
	f.db.QueryRow("SELECT COUNT(*) FROM sessions").Scan(&sessions)
	if sessions != 1 {
		t.Fatal("failed recovery revoked sessions")
	}
}

func TestOfflineRecoveryCredentialExpiresAfter24Hours(t *testing.T) {
	f := fixture(t)
	f.actor("admin", "staff", []string{"*"})
	out, err := RecoverAdministrator(context.Background(), f.svc.e, recoveryRequest(), approvedRecovery)
	if err != nil {
		t.Fatal(err)
	}
	expiry, _ := time.Parse(time.RFC3339Nano, out.ExpiresAt)
	f.svc.e.Now = func() time.Time { return expiry }
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", core.JSON(map[string]string{"username": out.Username, "password": out.TemporaryPassword})), 401)
}
