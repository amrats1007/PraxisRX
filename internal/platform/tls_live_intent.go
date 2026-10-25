package platform

import (
	"bytes"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"os"
	"path/filepath"
)

// tlsRenewalIntent is authenticated with the existing vault authority. Its
// recovery material is exclusively public certificate and metadata bytes.
type tlsRenewalIntent struct {
	Version        int    `json:"version"`
	ActorID        string `json:"actorID"`
	CommandKey     string `json:"commandKey"`
	Revision       string `json:"revision"`
	OldCertificate []byte `json:"oldCertificate"`
	NewCertificate []byte `json:"newCertificate"`
	OldMetadata    []byte `json:"oldMetadata"`
	NewMetadata    []byte `json:"newMetadata"`
	KeyHash        string `json:"keyHash"`
	RootHash       string `json:"rootHash"`
	Authentication string `json:"authentication,omitempty"`
}

func tlsPublicHash(raw []byte) string {
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func authenticateTLSIntent(v *Vault, intent tlsRenewalIntent) string {
	intent.Authentication = ""
	raw, _ := json.Marshal(intent)
	mac := hmac.New(sha256.New, v.key)
	mac.Write([]byte("PraxisRX TLS renewal intent v1\x00"))
	mac.Write(raw)
	return hex.EncodeToString(mac.Sum(nil))
}

// RecordIntent must complete before an audited command publishes its leaf.
// The record binds a recoverable old/new public state to its database receipt.
func (r *TLSRenewal) RecordIntent(actorID, commandKey string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if actorID == "" || len(actorID) > 256 || commandKey == "" || len(commandKey) > 256 || r.vault == nil || r.published {
		return ErrTLSRenewalInvalidAuthority
	}
	closePins, err := pinTLSRenewalDirectory(r.dir)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrTLSRenewalChanged, err)
	}
	defer closePins()
	if err = r.checkCurrent(false); err != nil {
		return err
	}
	intent := tlsRenewalIntent{Version: 1, ActorID: actorID, CommandKey: commandKey, Revision: certificateRevision(r.pair.Leaf), OldCertificate: r.before["server.crt"].raw, NewCertificate: r.certificatePEM, OldMetadata: r.before["state.json"].raw, NewMetadata: r.metadata, KeyHash: tlsPublicHash(r.before["server.key"].raw), RootHash: tlsPublicHash(r.before["root-ca.crt"].raw)}
	intent.Authentication = authenticateTLSIntent(r.vault, intent)
	raw, err := json.Marshal(intent)
	if err != nil || len(raw) > 1<<20 {
		return ErrTLSRenewalInvalidAuthority
	}
	path := filepath.Join(r.dir, "renewal.json")
	if previous, _, e := readTLSManagedFile(path); e == nil {
		if len(r.intent) > 0 && bytes.Equal(previous, r.intent) && bytes.Equal(previous, raw) {
			return nil
		}
		return ErrTLSRenewalChanged
	} else if !os.IsNotExist(e) {
		return fmt.Errorf("%w: %v", ErrTLSRenewalChanged, e)
	}
	id := make([]byte, 16)
	if _, err = rand.Read(id); err != nil {
		return err
	}
	stage := filepath.Join(r.dir, ".tls-renew-"+hex.EncodeToString(id)+".state.pending")
	if err = exclusiveFile(stage, raw); err != nil {
		return fmt.Errorf("%w: %v", ErrTLSRenewalPublication, err)
	}
	defer os.Remove(stage)
	check := func() error {
		if err := r.checkCurrent(false); err != nil {
			return err
		}
		if _, err := os.Lstat(path); !os.IsNotExist(err) {
			return ErrTLSRenewalChanged
		}
		staged, _, err := readTLSManagedFile(stage)
		if err != nil || !bytes.Equal(staged, raw) {
			return ErrTLSRenewalChanged
		}
		return nil
	}
	if err = publishTLSFile(stage, path, false, check); err != nil {
		return fmt.Errorf("%w: %v", ErrTLSRenewalPublication, err)
	}
	r.intent = raw
	return nil
}

// FinishIntent removes only this renewal's authenticated record after an
// exact old (rollback) or new (commit) state has been verified.
func (r *TLSRenewal) FinishIntent() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.intent) == 0 {
		return nil
	}
	closePins, err := pinTLSRenewalDirectory(r.dir)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrTLSRenewalChanged, err)
	}
	defer closePins()
	if err = r.checkCurrent(r.published); err != nil {
		return err
	}
	path := filepath.Join(r.dir, "renewal.json")
	raw, _, err := readTLSManagedFile(path)
	if err != nil || !bytes.Equal(raw, r.intent) {
		return ErrTLSRenewalChanged
	}
	if err = os.Remove(path); err != nil {
		return fmt.Errorf("%w: %v", ErrTLSRenewalPublication, err)
	}
	r.intent = nil
	return nil
}

// TLSRenewalRecovery exposes only the receipt identity needed by the app.
// Reconcile uses fixed paths and refuses any state outside the recorded pair.
type TLSRenewalRecovery struct {
	ActorID    string
	CommandKey string
	Revision   string
	vault      *Vault
	dir        string
	dirInfo    os.FileInfo
	intent     tlsRenewalIntent
	raw        []byte
}

func ReadTLSRenewalRecovery(v *Vault) (*TLSRenewalRecovery, error) {
	if v == nil {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	dir := filepath.Join(v.StateDir(), "tls")
	path := filepath.Join(dir, "renewal.json")
	if _, err := os.Lstat(path); os.IsNotExist(err) {
		return nil, nil
	} else if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrTLSRenewalInvalidAuthority, err)
	}
	closePins, err := pinTLSRenewalDirectory(dir)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrTLSRenewalInvalidAuthority, err)
	}
	defer closePins()
	raw, _, err := readTLSManagedFile(path)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrTLSRenewalInvalidAuthority, err)
	}
	var intent tlsRenewalIntent
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&intent) != nil || intent.Version != 1 || intent.ActorID == "" || len(intent.ActorID) > 256 || intent.CommandKey == "" || len(intent.CommandKey) > 256 || !tlsRenewalRevisionPattern.MatchString(intent.Revision) || !hmac.Equal([]byte(intent.Authentication), []byte(authenticateTLSIntent(v, intent))) {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	canonical, _ := json.Marshal(intent)
	if !bytes.Equal(bytes.TrimSpace(raw), canonical) {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	info, err := os.Stat(dir)
	if err != nil {
		return nil, err
	}
	recovery := &TLSRenewalRecovery{ActorID: intent.ActorID, CommandKey: intent.CommandKey, Revision: intent.Revision, vault: v, dir: dir, dirInfo: info, intent: intent, raw: raw}
	if _, err = recovery.validateCurrent(); err != nil {
		return nil, err
	}
	return recovery, nil
}

func (r *TLSRenewalRecovery) validateCurrent() (map[string]tlsRenewalFile, error) {
	info, err := os.Stat(r.dir)
	if err != nil || !os.SameFile(info, r.dirInfo) {
		return nil, ErrTLSRenewalChanged
	}
	raw, _, err := readTLSManagedFile(filepath.Join(r.dir, "renewal.json"))
	if err != nil || !bytes.Equal(raw, r.raw) {
		return nil, ErrTLSRenewalChanged
	}
	current, err := snapshotTLSManagedFiles(r.dir)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrTLSRenewalChanged, err)
	}
	if tlsPublicHash(current["server.key"].raw) != r.intent.KeyHash || tlsPublicHash(current["root-ca.crt"].raw) != r.intent.RootHash {
		return nil, ErrTLSRenewalChanged
	}
	if !bytes.Equal(current["server.crt"].raw, r.intent.OldCertificate) && !bytes.Equal(current["server.crt"].raw, r.intent.NewCertificate) {
		return nil, ErrTLSRenewalChanged
	}
	if !bytes.Equal(current["state.json"].raw, r.intent.OldMetadata) && !bytes.Equal(current["state.json"].raw, r.intent.NewMetadata) {
		return nil, ErrTLSRenewalChanged
	}
	var oldMaterial, newMaterial TLSMaterial
	if json.Unmarshal(r.intent.OldMetadata, &oldMaterial) != nil || json.Unmarshal(r.intent.NewMetadata, &newMaterial) != nil || oldMaterial.CAPrivateBlobKey != newMaterial.CAPrivateBlobKey || !validBlobKey(oldMaterial.CAPrivateBlobKey) {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	for _, material := range []TLSMaterial{oldMaterial, newMaterial} {
		if material.CertificateFile != filepath.Join(r.dir, "server.crt") || material.PrivateKeyFile != filepath.Join(r.dir, "server.key") || material.RootCertificateFile != filepath.Join(r.dir, "root-ca.crt") {
			return nil, ErrTLSRenewalInvalidAuthority
		}
	}
	bundleRaw, err := r.vault.Get(oldMaterial.CAPrivateBlobKey)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrTLSRenewalInvalidAuthority, err)
	}
	var bundle tlsCABundle
	if json.Unmarshal(bundleRaw, &bundle) != nil || bundle.Version != 1 {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	block, rest := pem.Decode(current["root-ca.crt"].raw)
	if block == nil || block.Type != "CERTIFICATE" || len(bytes.TrimSpace(rest)) != 0 || !bytes.Equal(block.Bytes, bundle.CertificateDER) || oldMaterial.Fingerprint != tlsPublicHash(bundle.CertificateDER) || newMaterial.Fingerprint != oldMaterial.Fingerprint {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	ca, err := x509.ParseCertificate(bundle.CertificateDER)
	if err != nil || !ca.IsCA || ca.CheckSignatureFrom(ca) != nil {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	var leaves []*x509.Certificate
	for _, certPEM := range [][]byte{r.intent.OldCertificate, r.intent.NewCertificate} {
		if !validTLSPublicCertificatePEM(certPEM) {
			return nil, ErrTLSRenewalInvalidAuthority
		}
		pair, e := tls.X509KeyPair(certPEM, current["server.key"].raw)
		if e != nil || len(pair.Certificate) != 2 || !bytes.Equal(pair.Certificate[1], bundle.CertificateDER) {
			return nil, ErrTLSRenewalInvalidAuthority
		}
		leaf, e := x509.ParseCertificate(pair.Certificate[0])
		if e != nil || leaf.IsCA || leaf.CheckSignatureFrom(ca) != nil {
			return nil, ErrTLSRenewalInvalidAuthority
		}
		leaves = append(leaves, leaf)
	}
	if certificateRevision(leaves[1]) != r.intent.Revision || !bytes.Equal(leaves[0].RawSubjectPublicKeyInfo, leaves[1].RawSubjectPublicKeyInfo) || newMaterial.NotAfter != leaves[1].NotAfter.UTC().Format("2006-01-02T15:04:05Z07:00") {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	return current, nil
}

// Reconcile can be repeated after interruption. Every write retains the
// authenticated intent until both fixed public files equal the chosen target.
func (r *TLSRenewalRecovery) Reconcile(committed bool) error {
	closePins, err := pinTLSRenewalDirectory(r.dir)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrTLSRenewalChanged, err)
	}
	defer closePins()
	current, err := r.validateCurrent()
	if err != nil {
		return err
	}
	cert, state := r.intent.OldCertificate, r.intent.OldMetadata
	if committed {
		cert, state = r.intent.NewCertificate, r.intent.NewMetadata
	}
	writer := &TLSRenewal{dir: r.dir}
	check := func() error { _, err := r.validateCurrent(); return err }
	if !bytes.Equal(current["server.crt"].raw, cert) {
		if err = writer.replaceManaged("server.crt", cert, check); err != nil {
			return err
		}
	}
	if !bytes.Equal(current["state.json"].raw, state) {
		if err = writer.replaceManaged("state.json", state, check); err != nil {
			return err
		}
	}
	verified, err := r.validateCurrent()
	if err != nil {
		return err
	}
	if !bytes.Equal(verified["server.crt"].raw, cert) || !bytes.Equal(verified["state.json"].raw, state) {
		return ErrTLSRenewalChanged
	}
	if err = cleanupTLSRenewalPending(r.dir); err != nil {
		return fmt.Errorf("%w: %v", ErrTLSRenewalPublication, err)
	}
	if err = os.Remove(filepath.Join(r.dir, "renewal.json")); err != nil {
		return fmt.Errorf("%w: %v", ErrTLSRenewalPublication, err)
	}
	return nil
}
