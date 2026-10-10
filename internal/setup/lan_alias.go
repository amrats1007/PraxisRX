package setup

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"strings"
)

const maxHostsBytes = 1 << 20
const ownedLANAlias = "127.0.0.1\tPraxisRX\t# PraxisRX managed LAN alias v1"
const ownedLANAliasAddedSeparator = ownedLANAlias + " (preceding newline added)"

func ownedLANAliasLine(text string) (owned, addedSeparator bool) {
	if host, ok := strings.CutPrefix(text, "127.0.0.1\t"); ok {
		if host, ok = strings.CutSuffix(host, "\t# PraxisRX managed LAN alias v1"); ok {
			return len(host) == len("PraxisRX") && strings.EqualFold(host, "PraxisRX"), false
		}
		host, _ = strings.CutPrefix(text, "127.0.0.1\t")
		if host, ok = strings.CutSuffix(host, "\t# PraxisRX managed LAN alias v1 (preceding newline added)"); ok {
			return len(host) == len("PraxisRX") && strings.EqualFold(host, "PraxisRX"), true
		}
	}
	return false, false
}

func lanAliasApplies(p Plan) bool {
	u, err := url.Parse(p.Runtime.LANOrigin)
	// The managed entry points this computer to loopback in either mode.
	// Keep its original ownership marker so existing entries remain idempotent
	// and legacy localhost or other hostnames retain their current resolution.
	return err == nil && u.Scheme == "https" && strings.EqualFold(u.Hostname(), "PraxisRX")
}

type hostsLine struct {
	start, end int
	text       string
	delimiter  string
}

func hostsLines(raw []byte) []hostsLine {
	lines := []hostsLine{}
	for start := 0; start < len(raw); {
		contentEnd := start
		for contentEnd < len(raw) && raw[contentEnd] != '\r' && raw[contentEnd] != '\n' {
			contentEnd++
		}
		end := contentEnd
		if end < len(raw) {
			end++
			if raw[contentEnd] == '\r' && end < len(raw) && raw[end] == '\n' {
				end++
			}
		}
		text := string(raw[start:contentEnd])
		if start == 0 {
			text = strings.TrimPrefix(text, "\xef\xbb\xbf")
		}
		lines = append(lines, hostsLine{start, end, text, string(raw[contentEnd:end])})
		start = end
	}
	return lines
}

func ownedAliasLines(raw []byte) ([]hostsLine, bool, error) {
	if len(raw) > maxHostsBytes || bytes.IndexByte(raw, 0) >= 0 || bytes.HasPrefix(raw, []byte{0xff, 0xfe}) || bytes.HasPrefix(raw, []byte{0xfe, 0xff}) {
		return nil, false, errors.New("Windows hosts file is oversized or has an unsupported encoding; retained unchanged")
	}
	owned := []hostsLine{}
	conflict := false
	for _, line := range hostsLines(raw) {
		mapping := line.text
		if comment := strings.IndexByte(mapping, '#'); comment >= 0 {
			mapping = mapping[:comment]
		}
		fields := strings.Fields(mapping)
		if len(fields) < 2 {
			continue
		}
		for _, name := range fields[1:] {
			if !strings.EqualFold(name, "PraxisRX") {
				continue
			}
			if ownedLine, _ := ownedLANAliasLine(line.text); ownedLine {
				owned = append(owned, line)
			} else {
				conflict = true
			}
			break
		}
	}
	return owned, conflict, nil
}

func addLANAlias(raw []byte) ([]byte, bool, error) {
	owned, conflict, err := ownedAliasLines(raw)
	if err != nil {
		return raw, false, err
	}
	if conflict || len(owned) > 1 {
		return raw, false, errors.New("PraxisRX already has an unrelated or conflicting hosts entry; retained unchanged")
	}
	if len(owned) == 1 {
		return raw, false, nil
	}
	newline := "\r\n"
	for _, line := range hostsLines(raw) {
		if line.delimiter != "" {
			newline = line.delimiter
			break
		}
	}
	addedSeparator := len(bytes.TrimPrefix(raw, []byte{0xef, 0xbb, 0xbf})) > 0 && raw[len(raw)-1] != '\r' && raw[len(raw)-1] != '\n'
	out := append([]byte(nil), raw...)
	line := ownedLANAlias
	if addedSeparator {
		out = append(out, newline...)
		line = ownedLANAliasAddedSeparator
	}
	out = append(out, line...)
	out = append(out, newline...)
	if len(out) > maxHostsBytes {
		return raw, false, errors.New("Windows hosts file cannot accept a bounded managed alias entry")
	}
	return out, true, nil
}

func removeLANAlias(raw []byte) ([]byte, bool, error) {
	owned, _, err := ownedAliasLines(raw)
	if err != nil {
		return raw, false, err
	}
	if len(owned) == 0 {
		return raw, false, nil
	}
	if len(owned) > 1 {
		return raw, false, errors.New("duplicate managed PraxisRX entries require administrator review; retained unchanged")
	}
	line := owned[0]
	start := line.start
	if start == 0 && bytes.HasPrefix(raw, []byte{0xef, 0xbb, 0xbf}) {
		start = 3
	}
	_, addedSeparator := ownedLANAliasLine(line.text)
	if addedSeparator && line.end == len(raw) {
		if start >= 2 && bytes.Equal(raw[start-2:start], []byte("\r\n")) {
			start -= 2
		} else if start >= 1 && (raw[start-1] == '\r' || raw[start-1] == '\n') {
			start--
		}
	}
	out := append([]byte(nil), raw[:start]...)
	out = append(out, raw[line.end:]...)
	return out, true, nil
}

type pinnedHostsFile interface {
	io.Reader
	io.Writer
	io.Seeker
	Truncate(int64) error
	Sync() error
}

// Rewrite the bytes held by an exclusive, pinned Windows handle. Pathname
// replacement would lose concurrent updates between validation and rename.
func rewritePinnedHosts(ctx context.Context, file pinnedHostsFile, transform func([]byte) ([]byte, bool, error)) (bool, error) {
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return false, err
	}
	original, err := io.ReadAll(io.LimitReader(file, maxHostsBytes+1))
	if err != nil {
		return false, err
	}
	replacement, changed, err := transform(original)
	if err != nil || !changed {
		return false, err
	}
	if err = ctx.Err(); err != nil {
		return false, err
	}
	if err = publishPinnedHosts(file, replacement); err != nil {
		if restoreErr := publishPinnedHosts(file, original); restoreErr != nil {
			return false, errors.Join(err, fmt.Errorf("hosts write failed and original bytes could not be restored: %w", restoreErr))
		}
		return false, err
	}
	return true, nil
}

func publishPinnedHosts(file pinnedHostsFile, raw []byte) error {
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return err
	}
	for written := 0; written < len(raw); {
		n, err := file.Write(raw[written:])
		written += n
		if err != nil {
			return err
		}
		if n == 0 {
			return io.ErrShortWrite
		}
	}
	if err := file.Truncate(int64(len(raw))); err != nil {
		return err
	}
	return file.Sync()
}
