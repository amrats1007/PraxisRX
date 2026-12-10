package clinic

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestGuardianTestResultMessageBody(t *testing.T) {
	t.Run("arabic initial and updated with result and attachments", func(t *testing.T) {
		got := guardianTestResultMessageBody(true, "سى بى سى", "  55555555  ", 2, false)
		want := "نتيجة الفحص المطلوب «سى بى سى»\n\nالنتيجة:\n55555555\n\nالمرفقات: 2"
		if got != want {
			t.Fatalf("got %q, want %q", got, want)
		}

		gotUpdated := guardianTestResultMessageBody(true, "سى بى سى", "55555555", 2, true)
		wantUpdated := "تحديث نتيجة الفحص المطلوب «سى بى سى»\n\nالنتيجة:\n55555555\n\nالمرفقات: 2"
		if gotUpdated != wantUpdated {
			t.Fatalf("got %q, want %q", gotUpdated, wantUpdated)
		}
	})

	t.Run("english initial and updated with result and attachments", func(t *testing.T) {
		got := guardianTestResultMessageBody(false, "CBC", "Hemoglobin 12.1", 2, false)
		want := "Result for the requested test “CBC”\n\nResult:\nHemoglobin 12.1\n\nAttachments: 2"
		if got != want {
			t.Fatalf("got %q, want %q", got, want)
		}

		gotUpdated := guardianTestResultMessageBody(false, "CBC", "Hemoglobin 12.4", 2, true)
		wantUpdated := "Updated result for the requested test “CBC”\n\nResult:\nHemoglobin 12.4\n\nAttachments: 2"
		if gotUpdated != wantUpdated {
			t.Fatalf("got %q, want %q", gotUpdated, wantUpdated)
		}
	})

	t.Run("attachments only omits result heading", func(t *testing.T) {
		arBody := guardianTestResultMessageBody(true, "أشعة", "   ", 1, false)
		if arBody != "نتيجة الفحص المطلوب «أشعة»\n\nالمرفقات: 1" {
			t.Fatalf("unexpected arabic attachments-only body: %q", arBody)
		}
		if strings.Contains(arBody, "النتيجة:") {
			t.Fatalf("attachments-only message should not include result label: %q", arBody)
		}

		enBody := guardianTestResultMessageBody(false, "X-Ray", "", 1, false)
		if enBody != "Result for the requested test “X-Ray”\n\nAttachments: 1" {
			t.Fatalf("unexpected english attachments-only body: %q", enBody)
		}
		if strings.Contains(enBody, "Result:") {
			t.Fatalf("attachments-only message should not include result label: %q", enBody)
		}
	})

	t.Run("result only omits attachments line", func(t *testing.T) {
		arBody := guardianTestResultMessageBody(true, "CBC", "طبيعي", 0, false)
		if arBody != "نتيجة الفحص المطلوب «CBC»\n\nالنتيجة:\nطبيعي" {
			t.Fatalf("unexpected arabic result-only body: %q", arBody)
		}
		if strings.Contains(arBody, "المرفقات:") {
			t.Fatalf("result-only message should not include attachments line: %q", arBody)
		}

		enBody := guardianTestResultMessageBody(false, "CBC", "Normal", 0, false)
		if enBody != "Result for the requested test “CBC”\n\nResult:\nNormal" {
			t.Fatalf("unexpected english result-only body: %q", enBody)
		}
		if strings.Contains(enBody, "Attachments:") {
			t.Fatalf("result-only message should not include attachments line: %q", enBody)
		}
	})

	t.Run("long result with attachments keeps attachments footer inside limit", func(t *testing.T) {
		long := strings.Repeat("5", 4500)
		for _, ar := range []bool{true, false} {
			body := guardianTestResultMessageBody(ar, "CBC", long, 3, false)
			if got := utf8.RuneCountInString(body); got > guardianResultMessageRunes {
				t.Fatalf("ar=%v rune count %d exceeds limit %d", ar, got, guardianResultMessageRunes)
			}
			wantFooter := "المرفقات: 3"
			wantLabel := "النتيجة:\n"
			if !ar {
				wantFooter = "Attachments: 3"
				wantLabel = "Result:\n"
			}
			if !strings.HasSuffix(body, "\n\n"+wantFooter) {
				t.Fatalf("ar=%v lost attachments footer: %q", ar, body[len(body)-40:])
			}
			if !strings.Contains(body, wantLabel) {
				t.Fatalf("ar=%v lost result label", ar)
			}
			if !strings.Contains(body, "…\n\n"+wantFooter) {
				t.Fatalf("ar=%v did not truncate result before attachments footer", ar)
			}
		}
	})
}
