package core

import (
	"context"
	"testing"
)

func TestRetiredBusinessCommandsCannotBeAuthorized(t *testing.T) {
	for _, action := range []string{"stock.product.create", "stock.receive", "vaccine.administer", "transfer.report", "transfer.verify", "transfer.reject", "chat.create", "chat.message", "chat.save_clinical", "record.vaccination_recommendation"} {
		if _, err := commandPermissions(context.Background(), nil, Actor{ID: "admin", Portal: "staff", Permissions: []string{"*"}}, action, "old", nil, false); err == nil {
			t.Errorf("retired command %s still authorizes a write", action)
		}
	}
}

func TestRetiredBusinessPermissionsCannotBeRevivedByLegacyGrants(t *testing.T) {
	for _, grant := range []string{"stock.read", "stock.create", "stock.manage", "stock.delete", "payments.verify", "vaccinations.administer", "chat.use", "chat.create", "chat.delete", "applications.chat.open"} {
		for _, permissions := range [][]string{{grant}, {"*"}} {
			if (Actor{ID: "admin", Portal: "staff", Permissions: permissions}).Can(grant) {
				t.Errorf("retired grant %s still confers authority", grant)
			}
		}
	}
}
