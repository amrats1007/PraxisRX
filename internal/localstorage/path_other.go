//go:build !windows

package localstorage

// The supported clinic host is Windows. URI/UNC guards apply on all platforms;
// non-Windows mount locality remains a deployment responsibility.
func validateVolume(path string) error { return nil }
