//go:build !windows

package main

import "errors"

func run([]string) error { return errors.New("PraxisRX client setup requires Windows 10 or 11") }
