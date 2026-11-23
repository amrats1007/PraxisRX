//go:build !bundled || !(amd64 || 386)

package tunnel

func bundledBytes() ([]byte, string) { return nil, "" }
