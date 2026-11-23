//go:build !windows

package tunnel

import (
	"io"
	"os"
)

func openVerified(path, digest string) (io.Closer, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	got, err := readerDigest(file)
	if err != nil || got != digest {
		file.Close()
		if err == nil {
			err = errDigestMismatch
		}
		return nil, err
	}
	return file, nil
}
