package setup

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"io"
	"strconv"
	"strings"
	"time"
)

type updateVersion struct {
	numbers [3]uint64
	pre     []string
}

func parseUpdateVersion(text string) (updateVersion, error) {
	var v updateVersion
	text = strings.TrimPrefix(text, "PraxisRX ")
	if len(text) == 0 || len(text) > 128 {
		return v, errors.New("invalid clinic release version")
	}
	validateLabels := func(s string, numericLeadingZero bool) bool {
		for _, label := range strings.Split(s, ".") {
			if label == "" {
				return false
			}
			numeric := true
			for _, ch := range label {
				if !(ch >= '0' && ch <= '9') {
					numeric = false
				}
				if !((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch == '-') {
					return false
				}
			}
			if numericLeadingZero && numeric && len(label) > 1 && label[0] == '0' {
				return false
			}
		}
		return true
	}
	if base, build, found := strings.Cut(text, "+"); found {
		if !validateLabels(build, false) {
			return v, errors.New("invalid clinic release build metadata")
		}
		text = base
	}
	if base, pre, found := strings.Cut(text, "-"); found {
		if !validateLabels(pre, true) {
			return v, errors.New("invalid clinic prerelease version")
		}
		v.pre = strings.Split(pre, ".")
		text = base
	}
	parts := strings.Split(text, ".")
	if len(parts) != 3 {
		return v, errors.New("clinic release requires major.minor.patch")
	}
	for i, part := range parts {
		if part == "" || (len(part) > 1 && part[0] == '0') {
			return v, errors.New("invalid clinic release number")
		}
		for _, ch := range part {
			if ch < '0' || ch > '9' {
				return v, errors.New("invalid clinic release number")
			}
		}
		n, err := strconv.ParseUint(part, 10, 64)
		if err != nil {
			return v, errors.New("invalid clinic release number")
		}
		v.numbers[i] = n
	}
	return v, nil
}

func CompareUpdateVersions(a, b string) (int, error) {
	x, err := parseUpdateVersion(a)
	if err != nil {
		return 0, err
	}
	y, err := parseUpdateVersion(b)
	if err != nil {
		return 0, err
	}
	for i := range x.numbers {
		if x.numbers[i] < y.numbers[i] {
			return -1, nil
		}
		if x.numbers[i] > y.numbers[i] {
			return 1, nil
		}
	}
	if len(x.pre) == 0 && len(y.pre) == 0 {
		return 0, nil
	}
	if len(x.pre) == 0 {
		return 1, nil
	}
	if len(y.pre) == 0 {
		return -1, nil
	}
	numeric := func(s string) bool {
		for _, ch := range s {
			if ch < '0' || ch > '9' {
				return false
			}
		}
		return true
	}
	for i := 0; i < len(x.pre) && i < len(y.pre); i++ {
		xp, yp := x.pre[i], y.pre[i]
		xn, yn := numeric(xp), numeric(yp)
		if xn && !yn {
			return -1, nil
		}
		if !xn && yn {
			return 1, nil
		}
		if xn && yn && len(xp) != len(yp) {
			if len(xp) < len(yp) {
				return -1, nil
			}
			return 1, nil
		}
		if cmp := strings.Compare(xp, yp); cmp != 0 {
			return cmp, nil
		}
	}
	if len(x.pre) < len(y.pre) {
		return -1, nil
	}
	if len(x.pre) > len(y.pre) {
		return 1, nil
	}
	return 0, nil
}

func validUpdateHash(s string) bool { b, err := hex.DecodeString(s); return err == nil && len(b) == 32 }

// UpdateBuildTime parses the release.json build timestamp (UTC, RFC 3339).
func UpdateBuildTime(value string) (time.Time, bool) {
	if value == "" || len(value) > 64 {
		return time.Time{}, false
	}
	built, err := time.Parse(time.RFC3339Nano, value)
	return built, err == nil
}

// UpdateTargetIsNewer reports whether target may replace installed: a higher
// product version, or a strictly newer build of the same version.
func UpdateTargetIsNewer(installed, target UpdateRelease) bool {
	compared, err := CompareUpdateVersions(target.Version, installed.Version)
	if err != nil {
		return false
	}
	if compared != 0 {
		return compared > 0
	}
	return !strings.EqualFold(installed.SHA256, target.SHA256) && newerUpdateBuild(installed.BuiltAt, target.BuiltAt)
}

func newerUpdateBuild(installed, candidate string) bool {
	source, ok := UpdateBuildTime(installed)
	if !ok {
		return false
	}
	target, ok := UpdateBuildTime(candidate)
	return ok && target.After(source)
}

func validUpdateJournalID(s string) bool {
	id, err := uuid.Parse(s)
	return err == nil && id.String() == s && id != uuid.Nil
}

func decodeUpdateJSON(raw []byte, dst any, strict bool) error {
	raw = bytes.TrimPrefix(raw, []byte{0xef, 0xbb, 0xbf})
	names := json.NewDecoder(bytes.NewReader(raw))
	var value func(int) error
	value = func(depth int) error {
		if depth > 64 {
			return errors.New("update JSON nesting is too deep")
		}
		token, err := names.Token()
		if err != nil {
			return err
		}
		container, ok := token.(json.Delim)
		if !ok {
			return nil
		}
		switch container {
		case '{':
			seen := map[string]bool{}
			for names.More() {
				key, err := names.Token()
				if err != nil {
					return err
				}
				name, ok := key.(string)
				name = strings.ToLower(name)
				if !ok || seen[name] {
					return errors.New("duplicate update JSON field")
				}
				seen[name] = true
				if err = value(depth + 1); err != nil {
					return err
				}
			}
		case '[':
			for names.More() {
				if err = value(depth + 1); err != nil {
					return err
				}
			}
		default:
			return errors.New("invalid update JSON boundary")
		}
		_, err = names.Token()
		return err
	}
	if err := value(0); err != nil {
		return err
	}
	if _, err := names.Token(); err != io.EOF {
		return errors.New("invalid update JSON boundary")
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	if strict {
		d.DisallowUnknownFields()
	}
	if err := d.Decode(dst); err != nil {
		return err
	}
	if err := d.Decode(new(any)); err != io.EOF {
		return errors.New("invalid update JSON boundary")
	}
	return nil
}

func updateEligibility(source, target UpdateRelease, complete bool) (UpdateAction, error) {
	if !complete {
		return UpdateBlocked, errors.New("complete the original installer setup before updating")
	}
	if !validUpdateHash(source.SHA256) || !validUpdateHash(target.SHA256) {
		return UpdateBlocked, errors.New("clinic update release digest is invalid")
	}
	if (source.Architecture != "amd64" && source.Architecture != "386") || target.Architecture != source.Architecture {
		return UpdateBlocked, errors.New("clinic update architecture differs from the installed release")
	}
	comparison, err := CompareUpdateVersions(target.Version, source.Version)
	if err != nil {
		return UpdateBlocked, err
	}
	if comparison < 0 {
		return UpdateBlocked, errors.New("clinic update refuses an older release")
	}
	if comparison == 0 {
		if strings.EqualFold(source.SHA256, target.SHA256) {
			return UpdateOpen, nil
		}
		// Ordinary rebuilds keep the product version. A strictly newer build of
		// the same version updates through the same checkpointed transaction;
		// an older or undated build never replaces the installed one.
		if !newerUpdateBuild(source.BuiltAt, target.BuiltAt) {
			return UpdateBlocked, errors.New("same clinic release version is not a newer build than the installed release")
		}
	}
	if target.UpdateProtocol != 1 {
		return UpdateBlocked, errors.New("clinic update protocol is unsupported")
	}
	// The target migrates the installed database forward on its first start;
	// the checkpoint restores the source schema if the update rolls back.
	if target.MinSchemaVersion < 1 || target.MinSchemaVersion > target.SchemaVersion || target.MaxSchemaVersion != target.SchemaVersion ||
		source.SchemaVersion < target.MinSchemaVersion || source.SchemaVersion > target.MaxSchemaVersion {
		return UpdateBlocked, errors.New("clinic update requires an unsupported database schema migration")
	}
	return UpdateAvailable, nil
}

func updatePayload(payload []byte) (map[string][]byte, UpdateRelease, error) {
	files, hash, err := unpack(payload)
	if err != nil {
		return nil, UpdateRelease{}, err
	}
	var release UpdateRelease
	raw := bytes.TrimPrefix(files["release.json"], []byte{0xef, 0xbb, 0xbf})
	if err = decodeUpdateJSON(raw, &release, false); err != nil {
		return nil, release, errors.New("clinic update release metadata is invalid")
	}
	if !strings.HasPrefix(release.Version, "PraxisRX ") || !strings.EqualFold(hash, release.SHA256) {
		return nil, release, errors.New("clinic update release metadata differs from payload")
	}
	if _, err = parseUpdateVersion(release.Version); err != nil {
		return nil, release, err
	}
	release.SHA256 = strings.ToLower(hash)
	return files, release, nil
}
