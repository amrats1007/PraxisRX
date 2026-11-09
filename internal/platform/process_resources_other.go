//go:build !windows

package platform

// Go heap and database counters remain available on other operating systems.
// Omitted native process fields must be displayed as unknown, not zero.
func ProcessResources() map[string]any { return map[string]any{} }
