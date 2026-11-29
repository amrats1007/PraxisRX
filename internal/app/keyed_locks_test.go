package app

import (
	"testing"
	"time"
)

func TestKeyedLocksSerializeOneKeyOnly(t *testing.T) {
	var locks keyedLocks
	unlockA := locks.lock("a")
	other := make(chan struct{})
	go func() { locks.lock("b")(); close(other) }()
	select {
	case <-other:
	case <-time.After(time.Second):
		t.Fatal("a different key waited on a held key")
	}
	same := make(chan struct{})
	go func() { locks.lock("a")(); close(same) }()
	select {
	case <-same:
		t.Fatal("the same key ran while held")
	case <-time.After(50 * time.Millisecond):
	}
	unlockA()
	select {
	case <-same:
	case <-time.After(time.Second):
		t.Fatal("waiter did not run after unlock")
	}
	locks.mu.Lock()
	defer locks.mu.Unlock()
	if len(locks.locks) != 0 {
		t.Fatalf("released keys were retained: %d", len(locks.locks))
	}
}
