//go:build windows

package setup

import (
	"context"
	"errors"
)

// ConvertToLANNative switches the installed clinic to clinic network mode
// under the same setup mutex and pending-update guard as installation.
func ConvertToLANNative(ctx context.Context, current Plan, request LANConversionRequest, payload []byte, progress func(string), build func(context.Context, Plan, []byte) ([]byte, error)) (Result, error) {
	return withSetupMutex(ctx, current, func() (Result, error) {
		return ConvertToLAN(ctx, current, request, payload, NativeEffects{ClientPackageBuilder: build}, progress)
	})
}

func (fx NativeEffects) VerifyLANConversionTLS(ctx context.Context, base, target Plan) (bool, error) {
	if !isLANConversionOf(base, target) {
		return false, errors.New("clinic network HTTPS conversion authority is unrelated")
	}
	return checkedServerCertificateCovers(ctx, fx, base, target.SANs)
}

// InspectClinicFirewall reports whether the named clinic rule exists and
// whether it has exactly the converted plan's program, port and address scope.
func (NativeEffects) InspectClinicFirewall(ctx context.Context, p Plan) (exists, matches bool, err error) {
	rules, err := queryFirewallRules(ctx)
	if err != nil {
		return false, false, err
	}
	if len(rules) == 0 {
		return false, false, nil
	}
	return true, validateFirewallRules(rules, p) == nil, nil
}
