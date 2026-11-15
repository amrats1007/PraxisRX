package core

import "testing"

func TestResultHasContent(t *testing.T) {
	for _, raw := range []string{`{}`, `{"text":"  \n "}`, `{"items":[null,{}," "]}`, `null`} {
		if ResultHasContent([]byte(raw)) {
			t.Fatal("empty", raw)
		}
	}
	for _, raw := range []string{`{"text":"normal"}`, `{"value":0}`, `{"detected":false}`, `{"values":[{"number":7}]}`} {
		if !ResultHasContent([]byte(raw)) {
			t.Fatal("nonempty", raw)
		}
	}
}
