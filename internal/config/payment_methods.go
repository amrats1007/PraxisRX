package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

type PaymentSubmethod struct {
	ID      string `json:"id"`
	NameAr  string `json:"nameAr"`
	NameEn  string `json:"nameEn"`
	Enabled bool   `json:"enabled"`
}

type PaymentMethod struct {
	ID       string             `json:"id"`
	NameAr   string             `json:"nameAr"`
	NameEn   string             `json:"nameEn"`
	Enabled  bool               `json:"enabled"`
	Children []PaymentSubmethod `json:"children"`
}

type PaymentMethods struct {
	Methods []PaymentMethod `json:"methods"`
}

func DefaultPaymentMethods() PaymentMethods {
	return PaymentMethods{Methods: []PaymentMethod{
		{ID: "cash", NameAr: "كاش", NameEn: "Cash", Enabled: true, Children: []PaymentSubmethod{}},
		{ID: "transfer", NameAr: "تحويل", NameEn: "Transfer", Enabled: true, Children: []PaymentSubmethod{
			{ID: "instapay", NameAr: "انستاباى", NameEn: "InstaPay", Enabled: true},
			{ID: "wallet", NameAr: "محفظة الكترونية", NameEn: "Electronic wallet", Enabled: true},
		}},
	}}
}

var paymentMethodID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$`)

func ParsePaymentMethods(raw json.RawMessage) (PaymentMethods, error) {
	var value PaymentMethods
	invalid := errors.New("invalid payment methods")
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if d.Decode(&value) != nil || d.Decode(new(any)) != io.EOF || value.Methods == nil || len(value.Methods) > 100 {
		return value, invalid
	}
	seen := map[string]bool{}
	count := 0
	validName := func(name string) bool {
		return name != "" && name == strings.TrimSpace(name) && utf8.RuneCountInString(name) <= 100 && strings.IndexFunc(name, unicode.IsControl) < 0
	}
	validEntry := func(id, ar, en string) bool {
		count++
		if count > 500 || id == "later" || !paymentMethodID.MatchString(id) || seen[id] || !validName(ar) || !validName(en) {
			return false
		}
		seen[id] = true
		return true
	}
	for i := range value.Methods {
		method := &value.Methods[i]
		if !validEntry(method.ID, method.NameAr, method.NameEn) {
			return value, invalid
		}
		if method.Children == nil {
			method.Children = []PaymentSubmethod{}
		}
		for _, child := range method.Children {
			if !validEntry(child.ID, child.NameAr, child.NameEn) {
				return value, invalid
			}
		}
	}
	return value, nil
}

// Resolve checks the complete root/optional-child choice. Historical readers can
// include disabled entries; new selections must use activeOnly.
func (value PaymentMethods) Resolve(mode, sub string, activeOnly bool) (ar, en string, ok bool) {
	if mode == "later" && sub == "" {
		return "غير مدفوع", "Unpaid", true
	}
	for _, method := range value.Methods {
		if method.ID != mode || activeOnly && !method.Enabled {
			continue
		}
		if sub == "" {
			return method.NameAr, method.NameEn, true
		}
		for _, child := range method.Children {
			if child.ID == sub && (!activeOnly || child.Enabled) {
				return method.NameAr + " — " + child.NameAr, method.NameEn + " — " + child.NameEn, true
			}
		}
		return "", "", false
	}
	return "", "", false
}

func IsPaidRegistrationChoice(mode string) bool { return mode != "" && mode != "later" }
