// Package clientsetup manages only locally receipted clinic-client effects.
package clientsetup

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net"
	"net/netip"
	"net/url"
	"time"

	"github.com/misktech/praxisrx/internal/clientkit"
	"github.com/misktech/praxisrx/internal/platform"
	"github.com/misktech/praxisrx/internal/setup"
)

type Effect struct {
	Name     string `json:"name"`
	Data     []byte `json:"data"`
	Owned    bool   `json:"owned"`
	State    string `json:"state"`
	Identity string `json:"identity,omitempty"`
}
type Receipt struct {
	Retirement   *RetirementPlan        `json:"retirement,omitempty"`
	Cleanup      *StagedCleanup         `json:"staged_cleanup,omitempty"`
	Version      int                    `json:"version"`
	InstallRoot  string                 `json:"install_root,omitempty"`
	Manifest     clientkit.Manifest     `json:"manifest"`
	Root         []byte                 `json:"root"`
	Effects      []Effect               `json:"effects"`
	Network      *setup.NetworkPlan     `json:"network,omitempty"`
	Before       *setup.NetworkSnapshot `json:"before,omitempty"`
	NetworkState string                 `json:"network_state,omitempty"`
	Removing     bool                   `json:"removing"`
}
type Store interface {
	Load(context.Context) (*Receipt, error)
	Save(context.Context, *Receipt) error
}
type Effects interface {
	Host(context.Context) (bool, error)
	Read(context.Context, Effect) ([]byte, error)
	Create(context.Context, Effect) error
	Delete(context.Context, Effect) error
}
type IdentityEffects interface {
	Identity(context.Context, Effect) (string, error)
}
type Controller struct {
	Store   Store
	Effects Effects
	Network setup.NetworkController
	Probe   func(context.Context, clientkit.Manifest, []byte) error
}

func (c Controller) Inspect(ctx context.Context) (*Receipt, error) { return c.Store.Load(ctx) }
func (c Controller) Install(ctx context.Context, m clientkit.Manifest, root, exe []byte, network *setup.NetworkPlan) (result error) {
	if err := m.Validate(root); err != nil {
		return err
	}
	block, _ := pem.Decode(root)
	cert, parseErr := x509.ParseCertificate(block.Bytes)
	if parseErr != nil {
		return parseErr
	}
	now := time.Now()
	if now.Before(cert.NotBefore) || now.After(cert.NotAfter) {
		return errors.New("public CA is expired or not yet valid")
	}
	host, err := c.Effects.Host(ctx)
	if err != nil {
		return err
	}
	if host {
		return errors.New("this computer is a clinic host; client setup refused")
	}
	r, err := c.Store.Load(ctx)
	if err != nil {
		return err
	}
	if r == nil {
		r = &Receipt{Version: 1, Manifest: m, Root: root, Network: network}
		r.Effects = BuildEffects(m, root, exe)
	} else {
		if r.Removing {
			return errors.New("finish pending removal before installation")
		}
		if r.Manifest != m || !bytes.Equal(r.Root, root) {
			return errors.New("installed client belongs to another public kit; remove it first")
		}
		if network != nil {
			a, _ := json.Marshal(network)
			b, _ := json.Marshal(r.Network)
			if !bytes.Equal(a, b) {
				return errors.New("network change requires removal and a new reviewed installation")
			}
		}
	}
	networkTouched := false
	defer func() {
		if result == nil || !networkTouched || r.Before == nil {
			return
		}
		cleanup := context.WithoutCancel(ctx)
		if restoreErr := c.Network.Restore(cleanup, *r.Network, *r.Before); restoreErr != nil {
			result = errors.Join(result, restoreErr)
			return
		}
		r.NetworkState = "restored"
		result = errors.Join(result, c.Store.Save(cleanup, r))
	}()
	if r.Network != nil && r.NetworkState != "done" {
		if c.Network == nil {
			return errors.New("network controller unavailable")
		}
		if err = ValidateClientAddress(m, *r.Network); err != nil {
			return err
		}
		if r.Before == nil {
			v, e := c.Network.Capture(ctx, r.Network.AdapterGUID)
			if e != nil {
				return e
			}
			if e = setup.ValidateNetworkSnapshot(*r.Network, v); e != nil {
				return e
			}
			r.Before = &v
			r.NetworkState = "intent"
			if e = c.Store.Save(ctx, r); e != nil {
				return e
			}
		}
		networkTouched = true
		if err = c.Network.Apply(ctx, *r.Network, *r.Before); err != nil {
			return err
		}
		if err = c.Network.Verify(ctx, *r.Network, *r.Before); err != nil {
			return err
		}
		r.NetworkState = "done"
		if err = c.Store.Save(ctx, r); err != nil {
			return err
		}
	}
	probe := c.Probe
	if probe == nil {
		probe = ProbeTLS
	}
	if err = probe(ctx, m, root); err != nil {
		return err
	}
	return c.apply(ctx, r)
}
func BuildEffects(m clientkit.Manifest, root, exe []byte) []Effect {
	u, _ := url.Parse(m.Origin)
	manifest, _ := json.MarshalIndent(m, "", "  ")
	return []Effect{{Name: "root", Data: root}, {Name: "hosts", Data: []byte(m.HostIPv4 + "\t" + u.Hostname() + "\t# PraxisRX client v1 " + m.RootSHA256)}, {Name: "desktop", Data: []byte("[InternetShortcut]\r\nURL=" + m.Origin + "/\r\n")}, {Name: "start", Data: []byte("[InternetShortcut]\r\nURL=" + m.Origin + "/\r\n")}, {Name: "manifest", Data: manifest}, {Name: "public-ca", Data: root}, {Name: "tool", Data: exe}, {Name: "apps", Data: []byte("PraxisRX Clinic Client " + platform.ProductVersion)}}
}
func (c Controller) apply(ctx context.Context, r *Receipt) (result error) {
	created := []int{}
	defer func() {
		if result == nil {
			return
		}
		cleanup := context.WithoutCancel(ctx)
		for j := len(created) - 1; j >= 0; j-- {
			e := &r.Effects[created[j]]
			e.State = "remove-intent"
			if err := c.Store.Save(cleanup, r); err != nil {
				result = errors.Join(result, err)
				continue
			}
			actual, err := c.Effects.Read(cleanup, *e)
			if err != nil {
				result = errors.Join(result, err)
				continue
			}
			if actual != nil {
				if !bytes.Equal(actual, e.Data) {
					result = errors.Join(result, fmt.Errorf("rollback retained changed %s", e.Name))
					continue
				}
				e.State = "remove-intent"
				if err = c.Store.Save(cleanup, r); err != nil {
					result = errors.Join(result, err)
					continue
				}
				if err = c.Effects.Delete(cleanup, *e); err != nil {
					result = errors.Join(result, err)
					continue
				}
			}
			e.State = "removed"
			result = errors.Join(result, c.Store.Save(cleanup, r))
		}
	}()
	for i := range r.Effects {
		e := &r.Effects[i]
		actual, err := c.Effects.Read(ctx, *e)
		if err != nil {
			return err
		}
		if actual != nil {
			if !bytes.Equal(actual, e.Data) {
				return fmt.Errorf("%s conflicts with existing content; retained", e.Name)
			}
			e.State = "done"
			if identity, ok := c.Effects.(IdentityEffects); ok && e.Owned {
				e.Identity, err = identity.Identity(ctx, *e)
				if err != nil {
					return err
				}
			}
			if err = c.Store.Save(ctx, r); err != nil {
				return err
			}
			continue
		}
		if !e.Owned && e.State != "" {
			return fmt.Errorf("%s was preexisting and is now missing; restore it or review a new installation before repair", e.Name)
		}
		e.Owned = true
		e.State = "intent"
		if err = c.Store.Save(ctx, r); err != nil {
			return err
		}
		created = append(created, i)
		if err = c.Effects.Create(ctx, *e); err != nil {
			return err
		}
		e.State = "done"
		if identity, ok := c.Effects.(IdentityEffects); ok && e.Owned {
			e.Identity, err = identity.Identity(ctx, *e)
			if err != nil {
				return err
			}
		}
		if err = c.Store.Save(ctx, r); err != nil {
			return err
		}
	}
	return nil
}
func (c Controller) Remove(ctx context.Context) error {
	host, err := c.Effects.Host(ctx)
	if err != nil {
		return err
	}
	r, err := c.Store.Load(ctx)
	if err != nil {
		return err
	}
	if host {
		guard, ok := c.Effects.(interface {
			BeginHostClientRemoval(context.Context, *Receipt) (func(), error)
		})
		if !ok || r == nil {
			return errors.New("clinic host role detected; client removal refused")
		}
		release, err := guard.BeginHostClientRemoval(ctx, r)
		if err != nil {
			return err
		}
		if release == nil {
			return errors.New("clinic host role detected; client removal refused")
		}
		defer release()
	}
	if r == nil {
		return nil
	}
	r.Removing = true
	if err = c.Store.Save(ctx, r); err != nil {
		return err
	}
	if err = c.removeEffects(ctx, r); err != nil {
		return err
	}
	if r.Network != nil && r.Before != nil && r.NetworkState != "removed" {
		if c.Network == nil {
			return errors.New("network controller unavailable")
		}
		if err = c.Network.Restore(ctx, *r.Network, *r.Before); err != nil {
			return err
		}
		r.NetworkState = "removed"
		return c.Store.Save(ctx, r)
	}
	return nil
}
func (c Controller) removeEffects(ctx context.Context, r *Receipt) error {
	for i := len(r.Effects) - 1; i >= 0; i-- {
		e := &r.Effects[i]
		if !e.Owned || e.State == "removed" {
			continue
		}
		e.State = "remove-intent"
		if err := c.Store.Save(ctx, r); err != nil {
			return err
		}
		actual, err := c.Effects.Read(ctx, *e)
		if err != nil {
			return err
		}
		if actual != nil {
			if !bytes.Equal(actual, e.Data) {
				return fmt.Errorf("%s changed after installation; retained", e.Name)
			}
			e.State = "remove-intent"
			if err = c.Store.Save(ctx, r); err != nil {
				return err
			}
			if err = c.Effects.Delete(ctx, *e); err != nil {
				return err
			}
		}
		e.State = "removed"
		if err = c.Store.Save(ctx, r); err != nil {
			return err
		}
	}
	return nil
}
func ValidateClientAddress(m clientkit.Manifest, p setup.NetworkPlan) error {
	if err := p.Validate(); err != nil {
		return err
	}
	ip, e := netip.ParseAddr(p.IPv4)
	host, h := netip.ParseAddr(m.HostIPv4)
	if e != nil || h != nil || !ip.Is4() || p.PrefixLength != m.PrefixLength || !netip.PrefixFrom(host, m.PrefixLength).Contains(ip) || ip == host {
		return errors.New("client IPv4 must be a unique different address in the kit subnet with the same prefix")
	}
	return nil
}
func ProbeTLS(ctx context.Context, m clientkit.Manifest, root []byte) error {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	d := &net.Dialer{Timeout: 10 * time.Second}
	return probeTLS(ctx, m, root, d.DialContext)
}
func probeTLS(ctx context.Context, m clientkit.Manifest, root []byte, dial func(context.Context, string, string) (net.Conn, error)) error {
	if err := m.Validate(root); err != nil {
		return err
	}
	u, _ := url.Parse(m.Origin)
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(root) {
		return errors.New("invalid public CA")
	}
	port := u.Port()
	if port == "" {
		port = "443"
	}
	conn, err := dial(ctx, "tcp", net.JoinHostPort(m.HostIPv4, port))
	if err != nil {
		return fmt.Errorf("clinic TLS connection failed: %w", err)
	}
	defer conn.Close()
	secured := tls.Client(conn, &tls.Config{RootCAs: pool, ServerName: u.Hostname(), MinVersion: tls.VersionTLS12})
	if err = secured.HandshakeContext(ctx); err != nil {
		return fmt.Errorf("clinic TLS verification failed: %w", err)
	}
	return nil
}

// ParseReceipt validates saved public material structurally but deliberately does
// not require an unexpired CA or a reachable clinic during offline removal.
func ParseReceipt(raw []byte) (*Receipt, error) {
	if len(raw) > 64<<20 {
		return nil, errors.New("oversized client receipt")
	}
	if err := rejectDuplicateKeys(raw); err != nil {
		return nil, err
	}
	var r Receipt
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if err := d.Decode(&r); err != nil {
		return nil, err
	}
	if d.Decode(new(any)) != io.EOF {
		return nil, errors.New("trailing receipt data")
	}
	manifestJSON, marshalErr := json.Marshal(r.Manifest)
	if marshalErr != nil {
		return nil, marshalErr
	}
	if _, parseErr := clientkit.Parse(manifestJSON); parseErr != nil {
		return nil, parseErr
	}
	if r.Version != 1 || len(r.Effects) != 8 {
		return nil, errors.New("unsupported client receipt")
	}
	block, rest := pem.Decode(r.Root)
	if block == nil || block.Type != "CERTIFICATE" || len(bytes.TrimSpace(rest)) != 0 {
		return nil, errors.New("invalid saved CA")
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil || !cert.IsCA {
		return nil, errors.New("invalid saved CA")
	}
	hash := sha256.Sum256(block.Bytes)
	if hex.EncodeToString(hash[:]) != r.Manifest.RootSHA256 {
		return nil, errors.New("saved CA fingerprint mismatch")
	}
	if err := r.Manifest.Validate(r.Root); err != nil {
		return nil, err
	}
	if cert.CheckSignatureFrom(cert) != nil {
		return nil, errors.New("saved CA is not self signed")
	}
	if (r.Network == nil) != (r.Before == nil) && r.Before != nil {
		return nil, errors.New("orphan network snapshot")
	}
	if r.Before != nil {
		if err := setup.ValidateNetworkSnapshot(*r.Network, *r.Before); err != nil {
			return nil, err
		}
	}
	var exe []byte
	for _, e := range r.Effects {
		if e.Name == "tool" {
			exe = e.Data
		}
	}
	want := BuildEffects(r.Manifest, r.Root, exe)
	for i, e := range r.Effects {
		if e.Name != want[i].Name || !bytes.Equal(e.Data, want[i].Data) {
			return nil, errors.New("receipt effect mismatch")
		}
		switch e.State {
		case "", "intent", "done", "remove-intent", "removed":
		default:
			return nil, errors.New("unknown effect state")
		}
	}
	return &r, nil
}

// Adopt explicitly transfers only reviewed, exact existing components into the
// local protected receipt. It never resolves conflicts or changes bytes.
func (c Controller) Adopt(ctx context.Context, names []string) error {
	host, err := c.Effects.Host(ctx)
	if err != nil {
		return err
	}
	if host {
		return errors.New("client adoption refused on clinic host")
	}
	r, err := c.Store.Load(ctx)
	if err != nil {
		return err
	}
	if r == nil || r.Removing {
		return errors.New("install and inspect the client before adoption")
	}
	selected := map[string]bool{}
	for _, name := range names {
		if selected[name] {
			return errors.New("duplicate adoption selection")
		}
		selected[name] = true
	}
	next := *r
	next.Effects = append([]Effect(nil), r.Effects...)
	for i, e := range next.Effects {
		if !selected[e.Name] {
			continue
		}
		if identities, ok := c.Effects.(IdentityEffects); ok {
			identity, err := identities.Identity(ctx, e)
			if err != nil {
				return err
			}
			e.Identity = identity
		}
		actual, err := c.Effects.Read(ctx, e)
		if err != nil {
			return err
		}
		if actual == nil || !bytes.Equal(actual, e.Data) {
			return fmt.Errorf("%s changed during adoption review", e.Name)
		}
		if identities, ok := c.Effects.(IdentityEffects); ok {
			after, err := identities.Identity(ctx, e)
			if err != nil {
				return err
			}
			if after != e.Identity {
				return fmt.Errorf("%s identity changed during adoption review", e.Name)
			}
		}
		e.Owned = true
		e.State = "done"
		next.Effects[i] = e
		delete(selected, e.Name)
	}
	if len(selected) != 0 {
		return errors.New("unknown adoption effect")
	}
	r = &next
	return c.Store.Save(ctx, r)
}
