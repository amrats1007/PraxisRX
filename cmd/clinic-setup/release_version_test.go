package main

import (
	"archive/zip"
	"bytes"
	"strings"
	"testing"
)

func TestHeaderVersionComesFromReleaseMetadataWithoutInventedFallback(t *testing.T) {
	makePayload := func(metadata ...string) []byte {
		var buffer bytes.Buffer
		writer := zip.NewWriter(&buffer)
		for _, text := range metadata {
			file, _ := writer.Create("release.json")
			file.Write([]byte(text))
		}
		writer.Close()
		return buffer.Bytes()
	}
	for _, tc := range []struct {
		payload []byte
		want    string
	}{
		{makePayload(`{"version":"PraxisRX 1.0.0"}`), "1.0.0"},
		{makePayload("\ufeff" + `{"version":"PraxisRX 2.3.4+build.9"}`), "2.3.4+build.9"},
		{nil, ""}, {[]byte("invalid archive"), ""}, {makePayload(), ""},
		{makePayload(`{"version":"PraxisRX 1.0.0"}`, `{"version":"PraxisRX 2.0.0"}`), ""},
		{makePayload(`{"version":"Another app 1.0.0"}`), ""},
		{makePayload(`{"version":"PraxisRX 1.0.0\u202e"}`), ""},
		{makePayload(`{"version":"PraxisRX 1.0.0"}` + strings.Repeat(" ", 4096)), ""},
	} {
		if got := payloadDisplayVersion(tc.payload); got != tc.want {
			t.Fatalf("display version %q, want %q", got, tc.want)
		}
	}
}
