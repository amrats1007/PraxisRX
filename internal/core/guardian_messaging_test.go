package core

import (
	"encoding/json"
	"testing"
)

func TestGuardianMessagingParsingAndDefaults(t *testing.T) {
	if got, err := GuardianMessagingFromSecurity(`{"guardianPortalEnabled":true}`); err != nil || got != DefaultGuardianMessaging() {
		t.Fatal("missing value must keep defaults", got, err)
	}
	valid := `{"mode":"readOnly","photos":false,"files":true,"voice":false,"workingHoursOnly":true}`
	got, err := ParseGuardianMessaging(json.RawMessage(valid))
	if err != nil || got != (GuardianMessaging{Mode: GuardianMessagingReadOnly, Files: true, WorkingHoursOnly: true}) {
		t.Fatal(got, err)
	}
	for _, invalid := range []string{
		``, `null`, `{}`, `[]`,
		`{"mode":"paused","photos":true,"files":true,"voice":true,"workingHoursOnly":false}`,
		`{"mode":"enabled","photos":true,"files":true,"voice":true}`,
		`{"mode":"enabled","photos":1,"files":true,"voice":true,"workingHoursOnly":false}`,
		`{"mode":"enabled","photos":true,"files":true,"voice":true,"workingHoursOnly":false,"x":1}`,
	} {
		if _, err := ParseGuardianMessaging(json.RawMessage(invalid)); err == nil {
			t.Errorf("accepted %s", invalid)
		}
	}
}
