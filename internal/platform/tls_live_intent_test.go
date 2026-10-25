package platform

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestTLSLiveIntentRecoversCommittedOrUncommittedPublication(t *testing.T) {
	for _, committed := range []bool{false, true} {
		t.Run(map[bool]string{false: "uncommitted", true: "committed"}[committed], func(t *testing.T) {
			v, m, leaf := liveTLSFixture(t)
			before := liveTLSBytes(t, m)
			r, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf))
			if err != nil {
				t.Fatal(err)
			}
			if err = r.RecordIntent("actor-1", "command-1"); err != nil {
				t.Fatal(err)
			}
			raw, err := os.ReadFile(filepath.Join(filepath.Dir(m.CertificateFile), "renewal.json"))
			if err != nil {
				t.Fatal(err)
			}
			if bytes.Contains(raw, before[m.PrivateKeyFile]) || bytes.Contains(raw, []byte("PRIVATE KEY")) {
				t.Fatal("renewal intent exposed private key material")
			}
			if err = r.Publish(); err != nil {
				t.Fatal(err)
			}
			published := liveTLSBytes(t, m)
			recovery, err := ReadTLSRenewalRecovery(v)
			if err != nil || recovery == nil {
				t.Fatalf("missing durable renewal intent: %v", err)
			}
			if recovery.ActorID != "actor-1" || recovery.CommandKey != "command-1" || recovery.Revision != r.Status()["revision"] {
				t.Fatal("recovery lost audited command identity")
			}
			if err = recovery.Reconcile(committed); err != nil {
				t.Fatal(err)
			}
			if committed {
				liveTLSAssertBytes(t, published)
			} else {
				liveTLSAssertBytes(t, before)
			}
			if recovery, err = ReadTLSRenewalRecovery(v); err != nil || recovery != nil {
				t.Fatalf("finished recovery left an intent: %v", err)
			}
		})
	}
}

func TestTLSLiveIntentRecoversEveryPartialPublicState(t *testing.T) {
	for _, committed := range []bool{false, true} {
		for _, partial := range []string{"certificate", "metadata"} {
			t.Run(map[bool]string{false: "rollback", true: "commit"}[committed]+"/"+partial, func(t *testing.T) {
				v, m, leaf := liveTLSFixture(t)
				before := liveTLSBytes(t, m)
				r, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf))
				if err != nil {
					t.Fatal(err)
				}
				if err = r.RecordIntent("actor-1", "command-partial"); err != nil {
					t.Fatal(err)
				}
				path, raw := m.CertificateFile, r.certificatePEM
				if partial == "metadata" {
					path, raw = filepath.Join(filepath.Dir(m.CertificateFile), "state.json"), r.metadata
				}
				if err = os.WriteFile(path, raw, 0600); err != nil {
					t.Fatal(err)
				}
				recovery, err := ReadTLSRenewalRecovery(v)
				if err != nil {
					t.Fatal(err)
				}
				if err = recovery.Reconcile(committed); err != nil {
					t.Fatal(err)
				}
				if !committed {
					liveTLSAssertBytes(t, before)
				} else {
					got, _ := os.ReadFile(m.CertificateFile)
					if !bytes.Equal(got, r.certificatePEM) {
						t.Fatal("committed recovery lost new certificate")
					}
					got, _ = os.ReadFile(filepath.Join(filepath.Dir(m.CertificateFile), "state.json"))
					if !bytes.Equal(got, r.metadata) {
						t.Fatal("committed recovery lost new metadata")
					}
				}
			})
		}
	}
}

func TestTLSLiveIntentUnexpectedMutationRetainsAllEvidence(t *testing.T) {
	for _, mutation := range []string{"key", "root", "certificate", "metadata", "intent"} {
		t.Run(mutation, func(t *testing.T) {
			v, m, leaf := liveTLSFixture(t)
			r, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf))
			if err != nil {
				t.Fatal(err)
			}
			if err = r.RecordIntent("actor-1", "command-tamper"); err != nil {
				t.Fatal(err)
			}
			paths := map[string]string{"key": m.PrivateKeyFile, "root": m.RootCertificateFile, "certificate": m.CertificateFile, "metadata": filepath.Join(filepath.Dir(m.CertificateFile), "state.json"), "intent": filepath.Join(filepath.Dir(m.CertificateFile), "renewal.json")}
			if mutation == "intent" {
				raw, _ := os.ReadFile(paths[mutation])
				var intent map[string]any
				if err = json.Unmarshal(raw, &intent); err != nil {
					t.Fatal(err)
				}
				intent["commandKey"] = "different-command"
				raw, _ = json.Marshal(intent)
				if err = os.WriteFile(paths[mutation], raw, 0600); err != nil {
					t.Fatal(err)
				}
			} else if err = os.WriteFile(paths[mutation], []byte("unexpected external bytes"), 0600); err != nil {
				t.Fatal(err)
			}
			before := liveTLSBytes(t, m)
			intentBefore, _ := os.ReadFile(paths["intent"])
			if recovery, e := ReadTLSRenewalRecovery(v); e == nil {
				if recovery == nil {
					t.Fatal("mutation discarded intent")
				}
				if e = recovery.Reconcile(false); e == nil {
					t.Fatal("recovery accepted unexpected bytes")
				}
			}
			liveTLSAssertBytes(t, before)
			intentAfter, _ := os.ReadFile(paths["intent"])
			if !bytes.Equal(intentBefore, intentAfter) {
				t.Fatal("failed recovery destroyed intent evidence")
			}
		})
	}
}

func TestTLSLiveIntentFinishRequiresMatchingKnownState(t *testing.T) {
	v, m, leaf := liveTLSFixture(t)
	r, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf))
	if err != nil {
		t.Fatal(err)
	}
	if err = r.RecordIntent("actor-1", "command-finish"); err != nil {
		t.Fatal(err)
	}
	if _, err = PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf)); err == nil {
		t.Fatal("unresolved intent allowed a second renewal")
	}
	if _, err = RenewTLS(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", nil); err == nil {
		t.Fatal("offline renewal overwrote unresolved intent")
	}
	if err = os.WriteFile(m.CertificateFile, []byte("external certificate"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = r.FinishIntent(); !errors.Is(err, ErrTLSRenewalChanged) {
		t.Fatalf("finish removed evidence for unexpected state: %v", err)
	}
	if _, err = os.Stat(filepath.Join(filepath.Dir(m.CertificateFile), "renewal.json")); err != nil {
		t.Fatal("finish removed unresolved intent")
	}
}

func TestTLSLiveIntentFinishAfterCommitOrRollback(t *testing.T) {
	for _, rollback := range []bool{false, true} {
		v, m, leaf := liveTLSFixture(t)
		r, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf))
		if err != nil {
			t.Fatal(err)
		}
		if err = r.RecordIntent("actor-1", "command-finish"); err != nil {
			t.Fatal(err)
		}
		if err = r.Publish(); err != nil {
			t.Fatal(err)
		}
		if rollback {
			if err = r.Rollback(); err != nil {
				t.Fatal(err)
			}
		}
		if err = r.FinishIntent(); err != nil {
			t.Fatal(err)
		}
		if recovery, err := ReadTLSRenewalRecovery(v); err != nil || recovery != nil {
			t.Fatalf("intent cleanup incomplete: %v", err)
		}
	}
}

func TestTLSLiveIntentRefusesCertificateFileContainingPrivatePEM(t *testing.T) {
	v, m, leaf := liveTLSFixture(t)
	cert, _ := os.ReadFile(m.CertificateFile)
	key, _ := os.ReadFile(m.PrivateKeyFile)
	if err := os.WriteFile(m.CertificateFile, append(cert, key...), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf)); err == nil {
		t.Fatal("private PEM in public certificate file could be persisted into intent")
	}
}

func TestTLSLiveIntentPublicationRequiresRetainedMatchingRecord(t *testing.T) {
	v, m, leaf := liveTLSFixture(t)
	before := liveTLSBytes(t, m)
	r, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf))
	if err != nil {
		t.Fatal(err)
	}
	if err = r.RecordIntent("actor-1", "command-retained"); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(filepath.Dir(m.CertificateFile), "renewal.json"), []byte("unexpected intent"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = r.Publish(); !errors.Is(err, ErrTLSRenewalChanged) {
		t.Fatalf("publication ignored changed durable intent: %v", err)
	}
	liveTLSAssertBytes(t, before)
}
