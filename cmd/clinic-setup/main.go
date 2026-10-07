package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"github.com/misktech/praxisrx/internal/setup"
	"io"
	"os"
)

func planCommand(args []string, loc setup.Locations, hostname string, ips []string, out io.Writer) error {
	flags := flag.NewFlagSet("clinic-setup", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	plan := flags.Bool("plan", false, "print a machine-readable installation plan without changing this computer")
	lan := flags.Bool("lan", false, "allow clinic clients on the private LAN")
	data := flags.String("data-dir", "", "clinic data folder")
	backup := flags.String("backup-dir", "", "encrypted backup folder")
	bitlocker := flags.Bool("require-bitlocker", false, "require protected BitLocker storage")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if !*plan || flags.NArg() != 0 {
		return errors.New("use --plan [--lan] [--data-dir PATH] [--backup-dir PATH] [--require-bitlocker]")
	}
	p, err := setup.NewPlan(loc, setup.Options{DataDir: *data, BackupDir: *backup, LAN: *lan, Hostname: hostname, LANIPs: ips, RequireBitLocker: *bitlocker})
	if err != nil {
		return err
	}
	encoder := json.NewEncoder(out)
	encoder.SetIndent("", "  ")
	return encoder.Encode(p)
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
