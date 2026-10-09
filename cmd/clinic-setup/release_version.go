package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"strings"
)

// Display metadata comes from the same embedded release as the server. It
// grants no installation authority; setup retains its full payload validation.
func payloadDisplayVersion(payload []byte) string {
	archive, err := zip.NewReader(bytes.NewReader(payload), int64(len(payload)))
	if err != nil {
		return ""
	}
	var metadata *zip.File
	for _, entry := range archive.File {
		if entry.Name == "release.json" {
			if metadata != nil || entry.UncompressedSize64 > 4096 {
				return ""
			}
			metadata = entry
		}
	}
	if metadata == nil {
		return ""
	}
	reader, err := metadata.Open()
	if err != nil {
		return ""
	}
	data, err := io.ReadAll(io.LimitReader(reader, 4097))
	closeErr := reader.Close()
	if err != nil || closeErr != nil || len(data) > 4096 {
		return ""
	}
	var release struct {
		Version string `json:"version"`
	}
	if json.Unmarshal(bytes.TrimPrefix(data, []byte{0xef, 0xbb, 0xbf}), &release) != nil || !strings.HasPrefix(release.Version, "PraxisRX ") {
		return ""
	}
	version := strings.TrimPrefix(release.Version, "PraxisRX ")
	if len(version) == 0 || len(version) > 32 || version[0] < '0' || version[0] > '9' {
		return ""
	}
	for _, ch := range version {
		if !(ch >= '0' && ch <= '9') && !(ch >= 'a' && ch <= 'z') && !(ch >= 'A' && ch <= 'Z') && ch != '.' && ch != '-' && ch != '+' {
			return ""
		}
	}
	return version
}
