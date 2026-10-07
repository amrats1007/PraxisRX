package setup

import (
	"context"
	"errors"
	"testing"
)

type cancelledInstallEffects struct{ *testEffects }

func (f *cancelledInstallEffects) RunServer(ctx context.Context, p Plan, args []string, secret string) error {
	if args[0] == "tls" {
		return context.Canceled
	}
	return f.testEffects.RunServer(ctx, p, args, secret)
}

func TestPrivateErrorRedactionRetainsSafeCancellationIdentity(t *testing.T) {
	_, err := Install(context.Background(), testPlan(t), testPayload(t), "synthetic recovery phrase", &cancelledInstallEffects{&testEffects{}}, nil)
	if !errors.Is(err, context.Canceled) {
		t.Fatal("safe cancellation identity was discarded by secret redaction")
	}
}
