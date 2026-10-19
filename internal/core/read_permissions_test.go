package core

import (
	"reflect"
	"strings"
	"testing"
)

func TestReadPermissionEntryNeverExpandsMutationEntry(t *testing.T) {
	for _, read := range ReadPermissions {
		a := Actor{Portal: "staff", Permissions: []string{read}}
		if CanAny(a, PermissionEntry("settings.manage|users.manage|guardians.manage|appointments.manage|visits.manage|visits.intake|results.capture|tasks.manage|stock.manage|payments.record|refunds.request|printing.manage|growth.manage|backup.manage")) {
			t.Fatalf("read grant admitted mutation: %s", read)
		}
	}
	for original, read := range resourceReadPermission {
		if !CanAny(Actor{Permissions: []string{read}}, ReadPermissionEntry(original)) {
			t.Fatalf("missing read entry %s for %s", read, original)
		}
	}
	if strings.Contains(ReadPermissionEntry("clinical.write"), "clinical.read") {
		t.Fatal("clinical privacy broadened")
	}
	if ReadPermissionEntry("") != "" {
		t.Fatal("empty entry broadened")
	}
}

func TestUpgradeReadPermissionsIsExplicitFiniteAndIdempotent(t *testing.T) {
	input := []string{"patients.read", "settings.manage", "users.create", "visits.intake.delete", "clinical.write", "queue.read"}
	out := UpgradeReadPermissions(input)
	for _, p := range []string{"settings.read", "users.read", "visits.intake.read"} {
		if !CanAny(Actor{Permissions: out}, p) {
			t.Fatal("missing " + p)
		}
	}
	for _, p := range []string{"clinical.read", "visits.read", "payments.read", "settings.create"} {
		if CanAny(Actor{Permissions: out}, p) {
			t.Fatal("unrelated grant " + p)
		}
	}
	if !reflect.DeepEqual(out, UpgradeReadPermissions(out)) {
		t.Fatal("upgrade not idempotent")
	}
	if !reflect.DeepEqual(input, []string{"patients.read", "settings.manage", "users.create", "visits.intake.delete", "clinical.write", "queue.read"}) {
		t.Fatal("mutated source grants")
	}
	if !reflect.DeepEqual(UpgradeReadPermissions([]string{"*"}), []string{"*"}) {
		t.Fatal("wildcard rewritten")
	}
}
