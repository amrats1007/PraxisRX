package tunnel

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"sync"
	"time"
)

// ExecStarter runs the verified connector. The token reaches the child only
// through its environment: never the command line, settings, audit or logs.
func ExecStarter(_ context.Context, spec Spec) (Process, error) {
	lock, err := openVerified(spec.Executable, spec.SHA256)
	if err != nil {
		return nil, err
	}
	metrics, err := freeLoopbackAddress()
	if err != nil {
		lock.Close()
		return nil, err
	}
	stderrRead, stderrWrite, err := os.Pipe()
	if err != nil {
		lock.Close()
		return nil, err
	}
	cmd := exec.Command(spec.Executable, "tunnel", "--no-autoupdate", "--metrics", metrics, "--loglevel", "info", "run")
	cmd.Env = connectorEnvironment(spec.Token)
	cmd.Stderr = stderrWrite
	cmd.SysProcAttr = hiddenProcess()
	err = cmd.Start()
	stderrWrite.Close()
	if err != nil {
		stderrRead.Close()
		lock.Close()
		return nil, err
	}
	job, err := attachKillOnClose(cmd.Process.Pid)
	if err != nil {
		cmd.Process.Kill()
		cmd.Wait()
		stderrRead.Close()
		lock.Close()
		return nil, err
	}
	p := &execProcess{cmd: cmd, lock: lock, job: job, metrics: metrics, lines: make(chan string, 64), client: &http.Client{Timeout: 2 * time.Second}}
	go p.scan(stderrRead)
	return p, nil
}

func connectorEnvironment(token string) []string {
	env := []string{"TUNNEL_TOKEN=" + token}
	for _, name := range []string{"SystemRoot", "SystemDrive", "TEMP", "TMP", "ProgramData", "LOCALAPPDATA", "USERPROFILE"} {
		if value, ok := os.LookupEnv(name); ok {
			env = append(env, name+"="+value)
		}
	}
	return env
}

func freeLoopbackAddress() (string, error) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", err
	}
	defer listener.Close()
	return listener.Addr().String(), nil
}

type execProcess struct {
	cmd     *exec.Cmd
	lock    io.Closer
	job     io.Closer
	metrics string
	lines   chan string
	client  *http.Client
	once    sync.Once
}

func (p *execProcess) scan(r io.ReadCloser) {
	defer close(p.lines)
	defer r.Close()
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 4096), 64*1024)
	for scanner.Scan() {
		select {
		case p.lines <- scanner.Text():
		default: // the runner is busy; drop the line rather than block the connector
		}
	}
}

func (p *execProcess) Wait() error {
	err := p.cmd.Wait()
	p.once.Do(func() {
		p.job.Close()
		p.lock.Close()
	})
	return err
}

func (p *execProcess) Stop() error          { return p.cmd.Process.Kill() }
func (p *execProcess) Lines() <-chan string { return p.lines }

func (p *execProcess) Ready(ctx context.Context) (int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://"+p.metrics+"/ready", nil)
	if err != nil {
		return 0, err
	}
	resp, err := p.client.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	var body struct {
		ReadyConnections int `json:"readyConnections"`
	}
	if err = json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&body); err != nil {
		return 0, err
	}
	return body.ReadyConnections, nil
}
