//go:build windows

package setup

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"encoding/pem"
	"golang.org/x/sys/windows"
	"math/big"
	"strings"
	"testing"
	"time"
)

func TestNativeCommandSuppliesArabicPassphraseOnlyThroughStdin(t *testing.T) {
	p := testPlan(t)
	secret := "كلمةسريةطويلةللعيادة"
	cmd := serverCommand(context.Background(), p, []string{"init", "--config", p.ConfigFile, "--out", p.RecoveryFile}, secret)
	if strings.Contains(windows.ComposeCommandLine(cmd.Args), secret) {
		t.Fatal("secret leaked into process command line")
	}
	if cmd.Stdin == nil || !cmd.SysProcAttr.HideWindow {
		t.Fatal("private hidden child process is not configured")
	}
	buf := make([]byte, 512)
	n, err := cmd.Stdin.Read(buf)
	if err != nil || string(buf[:n]) != secret {
		t.Fatal("UTF-8 secret was changed")
	}
}

func TestServiceOwnershipParsesQuotedWindowsPaths(t *testing.T) {
	p := testPlan(t)
	info, err := serviceInfo(windows.ComposeCommandLine([]string{p.Executable, "--config", p.ConfigFile}), true)
	if err != nil || info.Executable != p.Executable || info.Config != p.ConfigFile || !info.Running {
		t.Fatalf("ownership: %+v %v", info, err)
	}
	if _, err = serviceInfo(windows.ComposeCommandLine([]string{p.Executable, "--dev"}), false); err == nil {
		t.Fatal("unrelated service arguments accepted")
	}
}

func TestHealthTLSRequiresClinicRootAndHostname(t *testing.T) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	root := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "Synthetic clinic root"}, NotBefore: now.Add(-time.Hour), NotAfter: now.Add(time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign}
	rootDER, err := x509.CreateCertificate(rand.Reader, root, root, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	parsedRoot, _ := x509.ParseCertificate(rootDER)
	leaf := &x509.Certificate{SerialNumber: big.NewInt(2), DNSNames: []string{"CLINIC-PC"}, NotBefore: now.Add(-time.Hour), NotAfter: now.Add(time.Hour), ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}, KeyUsage: x509.KeyUsageDigitalSignature}
	leafDER, err := x509.CreateCertificate(rand.Reader, leaf, parsedRoot, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	parsedLeaf, _ := x509.ParseCertificate(leafDER)
	config, err := healthTLS(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: rootDER}), "CLINIC-PC")
	if err != nil || config.InsecureSkipVerify {
		t.Fatal("clinic TLS verification disabled")
	}
	if _, err = parsedLeaf.Verify(x509.VerifyOptions{Roots: config.RootCAs, DNSName: config.ServerName}); err != nil {
		t.Fatal(err)
	}
	if _, err = parsedLeaf.Verify(x509.VerifyOptions{Roots: config.RootCAs, DNSName: "other-clinic"}); err == nil {
		t.Fatal("incorrect hostname accepted")
	}
	if _, err = healthTLS([]byte("invalid root"), "CLINIC-PC"); err == nil {
		t.Fatal("invalid root accepted")
	}
}

func TestFirewallScopeIsRestrictedToPrivateLANAndServer(t *testing.T) {
	p := testPlan(t)
	args := firewallAddArgs(p)
	got := strings.Join(args, " ")
	for _, want := range []string{"dir=in", "action=allow", "protocol=TCP", "localport=8443", "remoteip=LocalSubnet", "profile=private,domain", "program=" + p.Executable} {
		if !strings.Contains(got, want) {
			t.Fatalf("scope missing %s: %s", want, got)
		}
	}
	if strings.Contains(got, "profile=any") || strings.Contains(got, "remoteip=any") {
		t.Fatal("firewall widened to public networks")
	}
}

func TestExistingFirewallRuleMustMatchEveryInstalledScopeProperty(t *testing.T) {
	p := testPlan(t)
	valid := firewallDescriptor{Name: "PraxisRX Clinic LAN", Enabled: "True", Action: "Allow", Direction: "Inbound", Profile: "Domain, Private", Program: p.Executable, Protocol: "TCP", LocalPort: []string{"8443"}, RemoteAddress: []string{"LocalSubnet"}}
	if err := validateFirewallRules([]firewallDescriptor{valid}, p); err != nil {
		t.Fatal(err)
	}
	for _, kind := range []string{"disabled", "wrong-program", "public", "all-ports", "all-addresses", "outbound", "block", "duplicate"} {
		t.Run(kind, func(t *testing.T) {
			rule := valid
			rules := []firewallDescriptor{rule}
			switch kind {
			case "disabled":
				rule.Enabled = "False"
			case "wrong-program":
				rule.Program = "unrelated.exe"
			case "public":
				rule.Profile = "Any"
			case "all-ports":
				rule.LocalPort = []string{"Any"}
			case "all-addresses":
				rule.RemoteAddress = []string{"Any"}
			case "outbound":
				rule.Direction = "Outbound"
			case "block":
				rule.Action = "Block"
			case "duplicate":
				rules = append(rules, rule)
			}
			rules[0] = rule
			if validateFirewallRules(rules, p) == nil {
				t.Fatal("unrelated or broad existing firewall rule was accepted")
			}
		})
	}
	encoded, _ := json.Marshal([]firewallDescriptor{valid})
	rules, err := parseFirewallRules(encoded)
	if err != nil || len(rules) != 1 || rules[0].Program != p.Executable {
		t.Fatal("native firewall JSON descriptor changed")
	}
	if _, err = parseFirewallRules([]byte("broken provider output")); err == nil {
		t.Fatal("invalid provider output accepted")
	}
}
