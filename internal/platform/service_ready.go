package platform

import "context"

type serviceReadyKey struct{}

func NotifyServiceReady(ctx context.Context) {
	if ch, ok := ctx.Value(serviceReadyKey{}).(chan struct{}); ok {
		select {
		case <-ch:
		default:
			close(ch)
		}
	}
}
