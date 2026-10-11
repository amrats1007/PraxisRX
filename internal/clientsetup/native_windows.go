//go:build windows

package clientsetup

import (
	"bytes"
	"context"

	"encoding/pem"
	"errors"
	"fmt"

	"github.com/misktech/praxisrx/internal/platform"
	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
	"io"
	"os"
	"path/filepath"
	"syscall"
	"unsafe"
)

const appKey = `SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\PraxisRXClinicClient`

type Native struct{ Root, App, Desktop, Programs, Hosts string }

func NativeController() (Controller, *Native, error) {
	data, e := windows.KnownFolderPath(windows.FOLDERID_ProgramData, 0)
	if e != nil {
		return Controller{}, nil, e
	}
	program, e := windows.KnownFolderPath(windows.FOLDERID_ProgramFiles, 0)
	if e != nil {
		return Controller{}, nil, e
	}
	desktop, e := windows.KnownFolderPath(windows.FOLDERID_PublicDesktop, 0)
	if e != nil {
		return Controller{}, nil, e
	}
	menu, e := windows.KnownFolderPath(windows.FOLDERID_CommonPrograms, 0)
	if e != nil {
		return Controller{}, nil, e
	}
	system, e := windows.GetSystemDirectory()
	if e != nil {
		return Controller{}, nil, e
	}
	n := &Native{Root: filepath.Join(data, "PraxisRX-Client"), App: filepath.Join(program, "PraxisRX-Client"), Desktop: desktop, Programs: menu, Hosts: filepath.Join(system, "drivers", "etc", "hosts")}
	return Controller{Store: n, Effects: n, Network: setup.NativeNetworkController{}}, n, nil
}
func (n *Native) Host(ctx context.Context) (bool, error) {
	loc, e := setup.NativeLocations()
	if e != nil {
		return false, e
	}
	path := filepath.Join(loc.ProgramData, "PraxisRX", "config", "setup-state.json")
	if _, e = os.Stat(path); os.IsNotExist(e) {
		return false, nil
	}
	if e != nil {
		return false, e
	}
	if e = platform.VerifySetupJournalAuthority(path); e != nil {
		return false, fmt.Errorf("host authority could not be ruled out: %w", e)
	}
	return true, nil
}
func protectedDir(path string, readers bool) error {
	if _, e := os.Lstat(path); e == nil {
		return verifyAuthority(path, readers)
	} else if !os.IsNotExist(e) {
		return e
	}
	sddl := "O:BAG:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)"
	if readers {
		sddl += "(A;OICI;GRGX;;;BU)"
	}
	sd, e := windows.SecurityDescriptorFromString(sddl)
	if e != nil {
		return e
	}
	p, e := windows.UTF16PtrFromString(path)
	if e != nil {
		return e
	}
	sa := windows.SecurityAttributes{Length: uint32(unsafe.Sizeof(windows.SecurityAttributes{})), SecurityDescriptor: sd}
	if e = windows.CreateDirectory(p, &sa); e != nil {
		return e
	}
	return verifyAuthority(path, readers)
}
func verifyAuthority(path string, readers bool) error {
	if e := setup.RejectReparse(path); e != nil {
		return e
	}
	sd, e := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if e != nil {
		return e
	}
	owner, _, e := sd.Owner()
	if e != nil {
		return e
	}
	if owner.String() != "S-1-5-32-544" && owner.String() != "S-1-5-18" {
		return errors.New("client authority owner is not administrator or SYSTEM")
	}
	acl, _, e := sd.DACL()
	if e != nil || acl == nil {
		return errors.New("client authority lacks DACL")
	}
	for i := uint32(0); i < uint32(acl.AceCount); i++ {
		var ace *windows.ACCESS_ALLOWED_ACE
		if e = windows.GetAce(acl, i, &ace); e != nil {
			return e
		}
		if ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE {
			return errors.New("unsupported client authority ACE")
		}
		sid := (*windows.SID)(unsafe.Pointer(&ace.SidStart)).String()
		switch sid {
		case "S-1-5-18", "S-1-5-32-544":
		case "S-1-3-4":
			if ace.Mask != windows.READ_CONTROL {
				return errors.New("invalid owner rights")
			}
		case "S-1-5-32-545":
			if !readers || ace.Mask & ^windows.ACCESS_MASK(windows.FILE_GENERIC_READ|windows.FILE_GENERIC_EXECUTE|windows.GENERIC_READ|windows.GENERIC_EXECUTE) != 0 {
				return errors.New("client authority permits user mutation")
			}
		default:
			return errors.New("client authority contains untrusted principal")
		}
	}
	return nil
}
func (n *Native) Load(ctx context.Context) (*Receipt, error) { return n.loadNativeReceipt(ctx) }
func (n *Native) Save(ctx context.Context, r *Receipt) error { return n.saveNativeReceipt(ctx, r) }
func (n *Native) path(name string) (string, error) {
	switch name {
	case "desktop":
		return filepath.Join(n.Desktop, "PraxisRX Client.url"), nil
	case "start":
		return filepath.Join(n.Programs, "PraxisRX Client.url"), nil
	case "manifest":
		return filepath.Join(n.App, "manifest.json"), nil
	case "public-ca":
		return filepath.Join(n.App, "root-ca.crt"), nil
	case "tool":
		return filepath.Join(n.App, "PraxisRX-Client-Setup.exe"), nil
	}
	return "", errors.New("unsupported client file")
}
func (n *Native) Read(ctx context.Context, e Effect) ([]byte, error) {
	switch e.Name {
	case "root":
		exists, err := certificate(e.Data, 0)
		if exists {
			return e.Data, err
		}
		return nil, err
	case "hosts":
		var result []byte
		err := n.hosts(func(b []byte) ([]byte, error) {
			changed, x := TransformHosts(b, e.Data, true)
			if x != nil {
				return nil, x
			}
			if !bytes.Equal(changed, b) {
				result = e.Data
			}
			if result == nil {
				_, x = TransformHosts(b, e.Data, false)
			}
			return b, x
		}, false)
		return result, err
	case "apps":
		return n.registryRead(e)
	}
	p, err := n.path(e.Name)
	if err != nil {
		return nil, err
	}
	if _, err = os.Lstat(p); os.IsNotExist(err) {
		return nil, nil
	}
	pins, err := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: p}})
	if err != nil {
		return nil, err
	}
	defer pins.Close()
	if e.Identity != "" {
		v := pins.Entries()[0]
		actual := fmt.Sprintf("%d:%d:%d:%d:%d", v.VolumeSerialNumber, v.FileIndexHigh, v.FileIndexLow, v.CreationTimeHigh, v.CreationTimeLow)
		if actual != e.Identity {
			return nil, errors.New("client artifact identity changed; retained")
		}
	}
	return pins.ReadFile(ctx, p, 64<<20)
}
func (n *Native) Create(ctx context.Context, e Effect) error {
	switch e.Name {
	case "root":
		_, err := certificate(e.Data, 1)
		return err
	case "hosts":
		return n.hosts(func(b []byte) ([]byte, error) { return TransformHosts(b, e.Data, false) }, true)
	case "apps":
		return n.registryCreate(e)
	}
	p, err := n.path(e.Name)
	if err != nil {
		return err
	}
	if filepath.Dir(p) == n.App {
		if err = protectedDir(n.App, true); err != nil {
			return err
		}
	}
	if err = setup.RejectReparse(p); err != nil {
		return err
	}
	file, err := createOwnedFile(p, true)
	if err != nil {
		return err
	}
	_, err = file.Write(e.Data)
	if err == nil {
		err = file.Sync()
	}
	return errors.Join(err, file.Close())
}
func (n *Native) Delete(ctx context.Context, e Effect) error {
	switch e.Name {
	case "root":
		_, err := certificate(e.Data, -1)
		return err
	case "hosts":
		return n.hosts(func(b []byte) ([]byte, error) { return TransformHosts(b, e.Data, true) }, true)
	case "apps":
		b, err := n.registryRead(e)
		if err != nil {
			return err
		}
		if !bytes.Equal(b, e.Data) {
			return errors.New("Apps entry changed")
		}
		return registry.DeleteKey(registry.LOCAL_MACHINE, appKey)
	}
	p, err := n.path(e.Name)
	if err != nil {
		return err
	}
	pins, err := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: p}})
	if err != nil {
		return err
	}
	defer pins.Close()
	if e.Identity != "" {
		v := pins.Entries()[0]
		actual := fmt.Sprintf("%d:%d:%d:%d:%d", v.VolumeSerialNumber, v.FileIndexHigh, v.FileIndexLow, v.CreationTimeHigh, v.CreationTimeLow)
		if actual != e.Identity {
			return errors.New("client artifact identity changed; retained")
		}
	}
	b, err := pins.ReadFile(ctx, p, 64<<20)
	if err != nil {
		return err
	}
	if !bytes.Equal(b, e.Data) {
		return errors.New("client file changed")
	}
	if err = pins.Delete(ctx, p); err != nil {
		return fmt.Errorf("client cleanup retained retry authority; close running installed tool and retry removal from extracted kit: %w", err)
	}
	return nil
}
func certificate(raw []byte, operation int) (bool, error) {
	b, _ := pem.Decode(raw)
	if b == nil {
		return false, errors.New("invalid public certificate")
	}
	cert, e := windows.CertCreateCertificateContext(windows.X509_ASN_ENCODING|windows.PKCS_7_ASN_ENCODING, &b.Bytes[0], uint32(len(b.Bytes)))
	if e != nil {
		return false, e
	}
	defer windows.CertFreeCertificateContext(cert)
	name, _ := windows.UTF16PtrFromString("ROOT")
	store, e := windows.CertOpenStore(windows.CERT_STORE_PROV_SYSTEM, 0, 0, windows.CERT_SYSTEM_STORE_LOCAL_MACHINE|windows.CERT_STORE_OPEN_EXISTING_FLAG, uintptr(unsafe.Pointer(name)))
	if e != nil {
		return false, e
	}
	defer windows.CertCloseStore(store, 0)
	var previous *windows.CertContext
	for {
		next, err := windows.CertEnumCertificatesInStore(store, previous)
		if err != nil {
			if !errors.Is(err, syscall.Errno(windows.CRYPT_E_NOT_FOUND)) {
				return false, err
			}
			break
		}
		previous = next
		if bytes.Equal(unsafe.Slice(next.EncodedCert, next.Length), b.Bytes) {
			if operation < 0 {
				return true, windows.CertDeleteCertificateFromStore(next)
			}
			windows.CertFreeCertificateContext(next)
			return true, nil
		}
	}
	if operation > 0 {
		return false, windows.CertAddCertificateContextToStore(store, cert, windows.CERT_STORE_ADD_NEW, nil)
	}
	return false, nil
}
func (n *Native) hosts(transform func([]byte) ([]byte, error), write bool) error {
	pins, err := platform.PinUninstallFiles(context.Background(), []platform.UninstallRoot{{Path: n.Hosts}})
	if err != nil {
		return err
	}
	defer pins.Close()
	p, _ := windows.UTF16PtrFromString(n.Hosts)
	access := uint32(windows.GENERIC_READ)
	if write {
		access |= windows.GENERIC_WRITE
	}
	h, err := windows.CreateFile(p, access, windows.FILE_SHARE_READ, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return err
	}
	f := os.NewFile(uintptr(h), n.Hosts)
	defer f.Close()
	if err = pins.Verify(context.Background()); err != nil {
		return err
	}
	raw, err := io.ReadAll(io.LimitReader(f, (1<<20)+1))
	if err != nil {
		return err
	}
	out, err := transform(raw)
	if err != nil || !write || bytes.Equal(raw, out) {
		return err
	}
	publish := func(b []byte) error {
		if _, x := f.Seek(0, 0); x != nil {
			return x
		}
		if _, x := f.Write(b); x != nil {
			return x
		}
		if x := f.Truncate(int64(len(b))); x != nil {
			return x
		}
		return f.Sync()
	}
	if err = publish(out); err != nil {
		return errors.Join(err, publish(raw))
	}
	return nil
}
func (n *Native) appValues() map[string]string {
	return map[string]string{"DisplayName": "PraxisRX Clinic Client", "DisplayVersion": platform.ProductVersion, "Publisher": "MiskTech", "InstallLocation": n.App, "UninstallString": `"` + filepath.Join(n.App, "PraxisRX-Client-Setup.exe") + `" --uninstall`}
}
func (n *Native) registryRead(e Effect) ([]byte, error) {
	k, err := registry.OpenKey(registry.LOCAL_MACHINE, appKey, registry.READ)
	if errors.Is(err, registry.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer k.Close()
	names, err := k.ReadValueNames(0)
	if err != nil {
		return nil, err
	}
	want := n.appValues()
	for _, name := range names {
		val, known := want[name]
		actual, _, err := k.GetStringValue(name)
		if !known || err != nil || actual != val {
			return nil, errors.New("client Apps entry changed")
		}
	}
	if len(names) != len(want) {
		if !e.Owned {
			return nil, errors.New("conflicting incomplete client Apps entry")
		}
		switch e.State {
		case "intent":
			return nil, nil
		case "remove-intent":
			return e.Data, nil
		default:
			return nil, errors.New("client Apps entry became incomplete")
		}
	}
	return e.Data, nil
}
func (n *Native) registryCreate(e Effect) error {
	k, exists, err := registry.CreateKey(registry.LOCAL_MACHINE, appKey, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	if exists {
		if !e.Owned || e.State != "intent" {
			return errors.New("client Apps entry appeared during installation")
		}
		if _, err = n.registryRead(e); err != nil {
			return err
		}
	}
	for name, val := range n.appValues() {
		if err = k.SetStringValue(name, val); err != nil {
			return err
		}
	}
	return nil
}

// FinishRemoval removes only the empty application directory and authenticated
// receipt after all effects are gone. It never recursively deletes a directory.
func (n *Native) FinishRemoval(ctx context.Context) error {
	r, e := n.Load(ctx)
	if e != nil || r == nil {
		return e
	}
	return finishRemovalWithCleanup(ctx, n, r, n, func() error { return n.retireReceiptFiles(ctx, r) })
}
func (n *Native) retireReceiptFiles(ctx context.Context, r *Receipt) error {
	if e := os.Remove(n.App); e != nil && !os.IsNotExist(e) && !errors.Is(e, windows.ERROR_DIR_NOT_EMPTY) {
		return e
	}
	return n.beginRetirement(ctx, r)
}
func (n *Native) Identity(ctx context.Context, e Effect) (string, error) {
	p, err := n.path(e.Name)
	if err != nil {
		return "", nil
	}
	pins, err := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: p}})
	if err != nil {
		return "", err
	}
	defer pins.Close()
	entries := pins.Entries()
	if len(entries) != 1 {
		return "", errors.New("unexpected client file inventory")
	}
	v := entries[0]
	return fmt.Sprintf("%d:%d:%d:%d:%d", v.VolumeSerialNumber, v.FileIndexHigh, v.FileIndexLow, v.CreationTimeHigh, v.CreationTimeLow), nil
}

// createOwnedFile uses a descriptor at creation, so an inherited or caller
// default owner never establishes ownership authority accidentally.
func createOwnedFile(path string, readers bool) (*os.File, error) {
	sddl := "O:BAG:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;RC;;;OW)"
	if readers {
		sddl += "(A;;GRGX;;;BU)"
	}
	sd, e := windows.SecurityDescriptorFromString(sddl)
	if e != nil {
		return nil, e
	}
	sa := windows.SecurityAttributes{Length: uint32(unsafe.Sizeof(windows.SecurityAttributes{})), SecurityDescriptor: sd}
	p, e := windows.UTF16PtrFromString(path)
	if e != nil {
		return nil, e
	}
	h, e := windows.CreateFile(p, windows.GENERIC_READ|windows.GENERIC_WRITE, windows.FILE_SHARE_READ, &sa, windows.CREATE_NEW, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if e != nil {
		return nil, e
	}
	return os.NewFile(uintptr(h), path), nil
}
