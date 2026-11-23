package tunnel

import (
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const fakeConnectorToken = "fake-connector-token"

// The test binary doubles as a fake cloudflared when started as "tunnel ... run".
func TestMain(m *testing.M) {
	if len(os.Args) > 1 && os.Args[1] == "tunnel" {
		os.Exit(runFakeConnector(os.Args[2:]))
	}
	os.Exit(m.Run())
}

func runFakeConnector(args []string) int {
	metrics := ""
	for i := 0; i+1 < len(args); i++ {
		if args[i] == "--metrics" {
			metrics = args[i+1]
		}
	}
	if metrics == "" || len(args) == 0 || args[len(args)-1] != "run" || os.Getenv("TUNNEL_TOKEN") != fakeConnectorToken {
		fmt.Fprintln(os.Stderr, "2026-11-23T00:00:00Z ERR bad invocation")
		return 2
	}
	listener, err := net.Listen("tcp", metrics)
	if err != nil {
		return 3
	}
	fmt.Fprintln(os.Stderr, "2026-11-23T00:00:00Z INF Registered tunnel connection")
	http.Serve(listener, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/ready" {
			io.WriteString(w, `{"status":200,"readyConnections":2}`)
			return
		}
		http.NotFound(w, r)
	}))
	return 0
}

func copiedTestBinary(t *testing.T) (string, string) {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(self)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "fake-cloudflared.exe")
	if err = os.WriteFile(path, raw, 0o700); err != nil {
		t.Fatal(err)
	}
	return path, newBundled(raw, "test").SHA256
}

func TestExecStarterRunsVerifiedConnectorWithTokenInEnvironment(t *testing.T) {
	path, digest := copiedTestBinary(t)
	r := NewRunner(ExecStarter)
	r.poll = 20 * time.Millisecond
	r.Apply(&Spec{Executable: path, SHA256: digest, Token: fakeConnectorToken})
	defer r.Apply(nil)
	eventually(t, func() bool { s := r.Status(); return s.State == StateConnected && s.Connections == 2 })
}

func TestExecStarterRefusesModifiedExecutable(t *testing.T) {
	path, _ := copiedTestBinary(t)
	if _, err := ExecStarter(context.Background(), Spec{Executable: path, SHA256: strings.Repeat("0", 64), Token: fakeConnectorToken}); err == nil {
		t.Fatal("started an executable whose digest differs")
	}
}

func TestClosingTheJobStopsTheConnector(t *testing.T) {
	path, digest := copiedTestBinary(t)
	p, err := ExecStarter(context.Background(), Spec{Executable: path, SHA256: digest, Token: fakeConnectorToken})
	if err != nil {
		t.Fatal(err)
	}
	exited := make(chan error, 1)
	go func() { exited <- p.Wait() }()
	p.(*execProcess).job.Close()
	select {
	case <-exited:
	case <-time.After(5 * time.Second):
		p.Stop()
		t.Fatal("closing the job left the connector running")
	}
}
