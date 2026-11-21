package setup

import (
	"context"
	"testing"
	"time"
)

func TestNetworkRequestGivesRestoreTimeForDHCPAndProfileConvergence(t *testing.T) {
	for _, action := range []string{"restore", "apply", "capture", "verify"} {
		t.Run(action, func(t *testing.T) {
			controller := networkScriptController{run: func(ctx context.Context, _ string, _ []byte) ([]byte, error) {
				deadline, ok := ctx.Deadline()
				if !ok {
					t.Fatal("network request has no bounded deadline")
				}
				remaining := time.Until(deadline)
				want := 45 * time.Second
				if action == "restore" {
					want = 4 * time.Minute
				}
				if remaining > want || remaining < want-time.Second {
					t.Errorf("%s request deadline leaves %s, want approximately %s", action, remaining, want)
				}
				return []byte(`{}`), nil
			}}
			if _, err := controller.request(context.Background(), networkScriptRequest{Action: action}); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestNetworkRestoreRequestKeepsEarlierCallerDeadline(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	callerDeadline, _ := ctx.Deadline()
	controller := networkScriptController{run: func(ctx context.Context, _ string, _ []byte) ([]byte, error) {
		deadline, ok := ctx.Deadline()
		if !ok || deadline.After(callerDeadline) {
			t.Fatal("restore extended the caller's deadline")
		}
		return []byte(`{}`), nil
	}}
	if _, err := controller.request(ctx, networkScriptRequest{Action: "restore"}); err != nil {
		t.Fatal(err)
	}
}
