package clientsetup

import (
	"bytes"
	"errors"
	"strings"
)

// TransformHosts changes one exact, receipted line and preserves all other bytes.
func TransformHosts(raw, entry []byte, remove bool) ([]byte, error) {
	if len(raw) > 1<<20 || bytes.IndexByte(raw, 0) >= 0 {
		return nil, errors.New("unsupported hosts file")
	}
	line := string(entry)
	parts := strings.Fields(strings.SplitN(line, "#", 2)[0])
	if len(parts) != 2 {
		return nil, errors.New("invalid hosts entry")
	}
	var out []byte
	found := false
	for start := 0; start < len(raw); {
		end := start
		for end < len(raw) && raw[end] != '\r' && raw[end] != '\n' {
			end++
		}
		next := end
		if next < len(raw) {
			next++
			if raw[end] == '\r' && next < len(raw) && raw[next] == '\n' {
				next++
			}
		}
		text := string(raw[start:end])
		if text == line {
			if found {
				return nil, errors.New("duplicate client mapping")
			}
			found = true
			if !remove {
				out = append(out, raw[start:next]...)
			}
		} else {
			for _, name := range strings.Fields(strings.SplitN(text, "#", 2)[0])[min(1, len(strings.Fields(strings.SplitN(text, "#", 2)[0]))):] {
				if strings.EqualFold(name, parts[1]) && !remove {
					return nil, errors.New("preexisting hostname mapping requires review")
				}
			}
			out = append(out, raw[start:next]...)
		}
		start = next
	}
	if remove || found {
		return out, nil
	}
	if len(out) > 0 && out[len(out)-1] != '\n' && out[len(out)-1] != '\r' {
		return nil, errors.New("hosts file lacks final newline; normalize it before installation")
	}
	out = append(out, entry...)
	out = append(out, '\r', '\n')
	return out, nil
}
