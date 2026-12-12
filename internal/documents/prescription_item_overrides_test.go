package documents

import (
	"bytes"
	"fmt"
	"regexp"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

// These use the JSON boundary so a missing presentation field fails on output,
// and cannot accidentally be covered only by an internal grouping helper.
func TestPrescriptionItemOverridesReshapeMedicineRows(t *testing.T) {
	for _, bounded := range []bool{false, true} {
		for _, rtl := range []bool{false, true} {
			for _, tc := range []struct {
				name     string
				columns  int
				modes    []string
				pairs    [][2]int
				separate [][2]int
			}{
				{"one column pair", 1, []string{"", "with_previous", ""}, [][2]int{{0, 1}}, [][2]int{{1, 2}}},
				{"standalone blocks next", 2, []string{"alone", "with_previous", ""}, nil, [][2]int{{0, 1}}},
				{"move previous default", 2, []string{"", "", "with_previous"}, [][2]int{{1, 2}}, [][2]int{{0, 1}}},
				{"later pair wins", 2, []string{"", "with_previous", "with_previous"}, [][2]int{{1, 2}}, [][2]int{{0, 1}}},
			} {
				t.Run(fmt.Sprintf("%s/bounded=%t/rtl=%t", tc.name, bounded, rtl), func(t *testing.T) {
					h := fixture(t)
					l := flowLayout(t, tc.columns, "none")
					l.Fields[1].RTL = rtl
					if bounded {
						l.PrescriptionStyle.Flow = nil
					}
					var items []map[string]any
					for i, mode := range tc.modes {
						items = append(items, map[string]any{"name": fmt.Sprintf("Item%d", i), "rowLayout": mode})
					}
					p := h.call("staff", "POST", "print-templates/preview", map[string]any{"body": l, "medicines": items, "format": "svg"})
					if p.Code != 200 {
						t.Fatalf("preview: %d %s", p.Code, p.Body.String())
					}
					scene := readFlowSVG(t, p.Body.String())
					for _, pair := range tc.pairs {
						a, b := scene.labelled(t, fmt.Sprintf("%d. Item%d", pair[0]+1, pair[0])), scene.labelled(t, fmt.Sprintf("%d. Item%d", pair[1]+1, pair[1]))
						ax, ay, _, _ := a.bounds(t)
						bx, by, _, _ := b.bounds(t)
						if ay != by || (ax > bx) != rtl {
							t.Errorf("explicit pair not in same ordered row: %g,%g / %g,%g", ax, ay, bx, by)
						}
					}
					for _, pair := range tc.separate {
						_, _, _, bottom := scene.labelled(t, fmt.Sprintf("%d. Item%d", pair[0]+1, pair[0])).bounds(t)
						_, top, _, _ := scene.labelled(t, fmt.Sprintf("%d. Item%d", pair[1]+1, pair[1])).bounds(t)
						if top <= bottom {
							t.Errorf("items %v overlap instead of separate rows", pair)
						}
					}
				})
			}
		}
	}
}

func TestPrescriptionItemOverridesStandaloneUsesFullWidth(t *testing.T) {
	h := fixture(t)
	text := "Wide medicine label that fits a full width row"
	for _, kind := range []string{"medicine", "test"} {
		l := testFormattingLayout(t, 2, "en")
		l.PrescriptionStyle.Flow.MedicinesPerRow = 2
		payload := map[string]any{"body": l, "format": "svg"}
		if kind == "medicine" {
			payload["medicines"] = []map[string]any{{"name": text, "rowLayout": "alone"}}
		} else {
			payload["tests"] = []map[string]any{{"name": text, "rowLayout": "alone"}}
		}
		p := h.call("staff", "POST", "print-templates/preview", payload)
		if p.Code != 200 {
			t.Fatalf("%s: %d %s", kind, p.Code, p.Body.String())
		}
		readFlowSVG(t, p.Body.String()).labelled(t, "1. "+text)
	}
}

func TestPrescriptionItemOverridesLaterPairRestoresDefaultWidth(t *testing.T) {
	for _, bounded := range []bool{false, true} {
		t.Run(fmt.Sprintf("bounded=%t", bounded), func(t *testing.T) {
			h := fixture(t)
			l := flowLayout(t, 1, "none")
			if bounded {
				l.PrescriptionStyle.Flow = nil
			}
			label := "Wide medicine label that fits a full width row"
			p := h.call("staff", "POST", "print-templates/preview", map[string]any{
				"body": l,
				"medicines": []map[string]any{
					{"name": label},
					{"name": "Beta", "rowLayout": "with_previous"},
					{"name": "Gamma", "rowLayout": "with_previous"},
				},
				"format": "svg",
			})
			if p.Code != 200 {
				t.Fatalf("preview: %d %s", p.Code, p.Body.String())
			}
			// After Gamma takes Beta into the later pair, the first medicine
			// inherits the full-width, one-column template again. A half-width
			// residual row would wrap this complete label onto multiple lines.
			scene := readFlowSVG(t, p.Body.String())
			scene.labelled(t, "1. "+label)
		})
	}
}

func TestPrescriptionItemOverridesTestNotesAndRows(t *testing.T) {
	h := fixture(t)
	for _, showDefault := range []bool{false, true} {
		l := testFormattingLayout(t, 1, "en")
		l.PrescriptionStyle.Tests.ShowInstructions = showDefault
		p := h.call("staff", "POST", "print-templates/preview", map[string]any{"body": l, "tests": []map[string]any{
			{"name": "Alpha", "instructions": "Inherited note"},
			{"name": "Beta", "rowLayout": "with_previous", "instructions": "Forced visible note", "showInstructions": true},
			{"name": "Gamma", "rowLayout": "alone", "instructions": "Forced hidden note", "showInstructions": false},
		}, "format": "svg"})
		if p.Code != 200 {
			t.Fatalf("preview %d %s", p.Code, p.Body.String())
		}
		svg := p.Body.String()
		if strings.Contains(svg, "Inherited note") != showDefault || !strings.Contains(svg, "Forced visible note") || strings.Contains(svg, "Forced hidden note") {
			t.Errorf("per-test note inheritance failed for default %t", showDefault)
		}
		scene := readFlowSVG(t, svg)
		if scene.labelled(t, "1. Alpha").transform != scene.labelled(t, "2. Beta").transform {
			t.Error("test pair override ignored")
		}
	}
}

func TestPrescriptionItemOverridesSavedPreviewIssueAndReset(t *testing.T) {
	h := fixture(t)
	h.s.v = savedPrescriptionVault{}
	l := testFormattingLayout(t, 1, "en")
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Item overrides", "body": l}))
	dataID(t, h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic fixture"}))
	dataID(t, h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2}))
	if _, err := h.s.e.DB.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('overrides-visit','patient','consult','normal',?,?,1,'[]',?)`, core.Now(), core.Now(), core.Now()); err != nil {
		t.Fatal(err)
	}
	for _, row := range []struct {
		id, name, time, status string
		restricted             int
	}{
		{"z", "Alpha", "2026-10-31T08:00:00Z", "ordered", 0}, {"a", "Beta", "2026-10-31T09:00:00Z", "resulted", 0},
		{"b", "Gamma", "2026-10-31T09:00:00Z", "ordered", 0}, {"bad", "Ineligible", "2026-10-31T09:00:00Z", "cancelled", 0}, {"locked", "Locked", "2026-10-31T09:00:00Z", "ordered", 1},
	} {
		if _, err := h.s.e.DB.Exec(`INSERT INTO test_orders(id,patient_id,visit_id,name,category,instructions,status,restricted,created_at) VALUES(?,'patient','overrides-visit',?,'lab',?,?,?,?)`, row.id, row.name, row.name+" note", row.status, row.restricted, row.time); err != nil {
			t.Fatal(err)
		}
	}
	body := `{"selectedTestOrderIds":["b","a","z","bad","locked"],"testPrintOverrides":{"a":{"rowLayout":"with_previous","showInstructions":false},"bad":{"showInstructions":true},"locked":{"showInstructions":true}}}`
	if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES('rx-item-overrides','patient','overrides-visit','prescription',?,'saved','staff',?)`, body, core.Now()); err != nil {
		t.Fatal(err)
	}
	for _, clear := range []bool{false, true} {
		c := map[string]any{"recordId": "rx-item-overrides"}
		if clear {
			c["testPrintOverrides"] = map[string]any{}
		}
		p := h.call("staff", "POST", "print-templates/"+id+"/preview", map[string]any{"body": l, "testContext": c, "format": "svg"})
		if p.Code != 200 {
			t.Fatalf("preview %d %s", p.Code, p.Body.String())
		}
		if strings.Contains(p.Body.String(), "Beta note") != clear {
			t.Errorf("clear=%t: saved note override ignored", clear)
		}
		if strings.Contains(p.Body.String(), "Ineligible") || strings.Contains(p.Body.String(), "Locked") {
			t.Error("override bypassed eligibility")
		}
		scene := readFlowSVG(t, p.Body.String())
		if (scene.labelled(t, "1. Alpha").transform == scene.labelled(t, "2. Beta").transform) == clear {
			t.Errorf("clear=%t: saved row override ignored", clear)
		}
		scene.labelled(t, "3. Gamma")
	}
	artifact := dataID(t, h.call("staff", "POST", "records/rx-item-overrides/print", map[string]any{"templateId": id, "version": 1}))
	pdf := h.call("staff", "GET", "print-artifacts/"+artifact, nil)
	if pdf.Code != 200 || bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte(utf16hex("Beta note"))) || !bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte(utf16hex("Alpha note"))) {
		t.Fatalf("issued notes differ from saved preview: %d", pdf.Code)
	}
}

func TestPrescriptionItemOverridesRejectMalformedPreview(t *testing.T) {
	h := fixture(t)
	l := requestedTestsLayout(t)
	for _, part := range []map[string]any{
		{"medicines": []map[string]any{{"name": "A", "rowLayout": "sideways"}}},
		{"medicines": []map[string]any{{"name": "A", "rowLayout": nil}}},
		{"tests": []map[string]any{{"name": "A", "rowLayout": "sideways"}}},
		{"tests": []map[string]any{{"name": "A", "rowLayout": nil}}},
		{"tests": []map[string]any{{"name": "A", "showInstructions": nil}}},
		{"testContext": map[string]any{"testPrintOverrides": map[string]any{"id": map[string]any{"rowLayout": "sideways"}}}},
		{"testContext": map[string]any{"testPrintOverrides": map[string]any{"id": map[string]any{"showInstructions": "yes"}}}},
		{"testContext": map[string]any{"testPrintOverrides": map[string]any{"id": nil}}},
		{"testContext": map[string]any{"testPrintOverrides": nil}},
	} {
		part["body"] = l
		p := h.call("staff", "POST", "print-templates/preview", part)
		if p.Code < 400 || p.Code >= 500 {
			t.Errorf("malformed override accepted: %d", p.Code)
		}
	}
}

func TestPrescriptionItemOverridesMixedWidthPaginationMatchesPDF(t *testing.T) {
	h := fixture(t)
	for _, kind := range []string{"medicine", "test"} {
		l := testFormattingLayout(t, 1, "en")
		l.PrescriptionStyle.Flow.MedicinesPerRow = 2
		l.Fields[1].RTL = true
		l.Fields[len(l.Fields)-1].RTL = true
		items := []map[string]any{
			{"name": "Alpha", "rowLayout": "alone", "instructions": strings.Repeat("Wide standalone instruction line\n", 32)},
			{"name": "Beta", "instructions": strings.Repeat("Long paired instruction line\n", 70) + "Last paired instruction"},
			{"name": "Gamma", "rowLayout": "with_previous"},
			{"name": "Delta", "rowLayout": "alone"},
		}
		p := map[string]any{"body": l, "format": "svg"}
		if kind == "medicine" {
			p["medicines"] = items
		} else {
			p["tests"] = items
		}
		svg := h.call("staff", "POST", "print-templates/preview", p)
		if svg.Code != 200 {
			t.Fatalf("%s SVG: %d %s", kind, svg.Code, svg.Body.String())
		}
		scene := readFlowSVG(t, svg.Body.String())
		// Gamma must start with Beta, even after the earlier standalone consumed
		// most of the first sheet. Delta must wait for the entire long pair.
		a, b := scene.labelled(t, "2. Beta"), scene.labelled(t, "3. Gamma")
		ax, ay, _, _ := a.bounds(t)
		bx, by, _, _ := b.bounds(t)
		if a.page != b.page || ay != by || ax <= bx {
			t.Errorf("%s: mixed-width RTL pair not preserved", kind)
		}
		last, next := scene.labelled(t, "Last paired instruction"), scene.labelled(t, "4. Delta")
		_, _, _, bottom := last.bounds(t)
		_, top, _, _ := next.bounds(t)
		if next.page < last.page || next.page == last.page && top <= bottom {
			t.Errorf("%s: next row overlaps long pair", kind)
		}
		if scene.count < 3 {
			t.Errorf("%s: long rows did not paginate", kind)
		}
		for _, line := range scene.lines {
			if !line.stroke {
				_, top, _, bottom := line.bounds(t)
				if top < 49.99 || bottom > 202.01 {
					t.Errorf("%s: line outside flow %g..%g", kind, top, bottom)
				}
			}
		}
		p["format"] = "pdf"
		pdf := h.call("staff", "POST", "print-templates/preview", p)
		if pdf.Code != 200 || len(regexp.MustCompile(`/Type /Page\b`).FindAll(pdfContent(pdf.Body.Bytes()), -1)) != scene.count {
			t.Errorf("%s: PDF page allocation differs from SVG", kind)
		}
	}
}
