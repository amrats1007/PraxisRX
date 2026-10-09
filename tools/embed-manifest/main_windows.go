//go:build windows

// embed-manifest adds a UAC/compatibility manifest to an already-built Windows
// executable. It is release tooling, not an installed runtime dependency.
package main

import (
	"debug/pe"
	"encoding/binary"
	"errors"
	"fmt"
	"os"
	"runtime"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	kernel         = windows.NewLazySystemDLL("kernel32.dll")
	beginResources = kernel.NewProc("BeginUpdateResourceW")
	updateResource = kernel.NewProc("UpdateResourceW")
	endResources   = kernel.NewProc("EndUpdateResourceW")
)

func embedManifest(path string, manifest []byte) error {
	info, err := os.Lstat(path)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("manifest target must be a regular executable")
	}
	f, err := pe.Open(path)
	if err != nil {
		return fmt.Errorf("invalid Windows executable: %w", err)
	}
	// Windows relocates Go's .symtab raw section when adding .rsrc but does
	// not update the COFF symbol-table pointer. Retain its section-relative
	// location so the resulting executable remains a valid PE for tooling.
	symbolSection := ""
	var symbolDelta uint32
	if f.PointerToSymbolTable != 0 {
		for _, section := range f.Sections {
			if section.Offset <= f.PointerToSymbolTable && f.PointerToSymbolTable < section.Offset+section.Size {
				symbolSection = section.Name
				symbolDelta = f.PointerToSymbolTable - section.Offset
				break
			}
		}
	}
	f.Close()
	if len(manifest) == 0 {
		return fmt.Errorf("manifest is empty")
	}
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	h, _, callErr := beginResources.Call(uintptr(unsafe.Pointer(name)), 0)
	if h == 0 {
		return fmt.Errorf("begin resource update: %w", callErr)
	}
	completed := false
	defer func() {
		if !completed {
			endResources.Call(h, 1)
		}
	}()
	// RT_MANIFEST=24, CREATEPROCESS_MANIFEST_RESOURCE_ID=1, neutral language.
	ok, _, callErr := updateResource.Call(h, 24, 1, 0, uintptr(unsafe.Pointer(&manifest[0])), uintptr(len(manifest)))
	runtime.KeepAlive(manifest)
	if ok == 0 {
		return fmt.Errorf("publish manifest resource: %w", callErr)
	}
	ok, _, callErr = endResources.Call(h, 0)
	completed = true
	if ok == 0 {
		return fmt.Errorf("commit manifest resource: %w", callErr)
	}
	if symbolSection != "" {
		return repairSymbolLocation(path, symbolSection, symbolDelta)
	}
	return nil
}

func repairSymbolLocation(path, sectionName string, delta uint32) error {
	b, err := os.ReadFile(path)
	if err != nil {
		return fmt.Errorf("read updated PE for symbol repair: %w", err)
	}
	if len(b) < 64 {
		return fmt.Errorf("invalid updated PE header")
	}
	peOffset := int(binary.LittleEndian.Uint32(b[60:64]))
	if peOffset < 0 || peOffset+24 > len(b) {
		return fmt.Errorf("invalid updated PE header")
	}
	sectionCount := int(binary.LittleEndian.Uint16(b[peOffset+6 : peOffset+8]))
	optionalSize := int(binary.LittleEndian.Uint16(b[peOffset+20 : peOffset+22]))
	sectionOffset := peOffset + 24 + optionalSize
	for i := 0; i < sectionCount; i++ {
		offset := sectionOffset + i*40
		if offset+40 > len(b) {
			return fmt.Errorf("invalid updated PE sections")
		}
		if strings.TrimRight(string(b[offset:offset+8]), "\x00") != sectionName {
			continue
		}
		newPointer := binary.LittleEndian.Uint32(b[offset+20:offset+24]) + delta
		if uint64(newPointer)+4 > uint64(len(b)) {
			return fmt.Errorf("invalid updated symbol location")
		}
		pointer := make([]byte, 4)
		binary.LittleEndian.PutUint32(pointer, newPointer)
		// Resource publication can trigger a scanner holding a short-lived
		// Windows writer or byte-range lock. Retry only those two native errors,
		// for at most 1.9 seconds. Each attempt closes its own handle and writes
		// only the same four-byte pointer, without truncating the executable.
		for attempt := 0; ; attempt++ {
			file, writeErr := os.OpenFile(path, os.O_WRONLY, 0)
			if writeErr == nil {
				_, writeErr = file.WriteAt(pointer, int64(peOffset+12))
				closeErr := file.Close()
				if writeErr == nil {
					writeErr = closeErr
				}
			}
			if writeErr == nil {
				return nil
			}
			if attempt == 19 || (!errors.Is(writeErr, windows.ERROR_SHARING_VIOLATION) && !errors.Is(writeErr, windows.ERROR_LOCK_VIOLATION)) {
				return fmt.Errorf("write repaired COFF symbol pointer: %w", writeErr)
			}
			time.Sleep(100 * time.Millisecond)
		}
	}
	return fmt.Errorf("COFF symbol section missing after resource update")
}

func main() {
	if len(os.Args) != 3 {
		fmt.Fprintln(os.Stderr, "usage: embed-manifest <setup.exe> <manifest.xml>")
		os.Exit(2)
	}
	manifest, err := os.ReadFile(os.Args[2])
	if err == nil {
		err = embedManifest(os.Args[1], manifest)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
