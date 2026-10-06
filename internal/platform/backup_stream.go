package platform

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/binary"
	"fmt"
	"io"
)

const streamChunk = 64 << 10

func streamNonce(base []byte, n uint32) []byte {
	out := append([]byte{}, base...)
	binary.BigEndian.PutUint32(out[8:], binary.BigEndian.Uint32(out[8:])^n)
	return out
}
func streamGCM(key []byte) (cipher.AEAD, error) {
	b, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(b)
}
func encryptStream(w io.Writer, r io.Reader, key []byte, aad string) error {
	g, err := streamGCM(key)
	if err != nil {
		return err
	}
	base := make([]byte, 12)
	if _, err = rand.Read(base); err != nil {
		return err
	}
	if _, err = w.Write(append([]byte("PRXSTR1"), base...)); err != nil {
		return err
	}
	buf := make([]byte, streamChunk)
	for n := uint32(0); ; n++ {
		if n == ^uint32(0) {
			return fmt.Errorf("archive too large")
		}
		size, e := io.ReadFull(r, buf)
		if e != nil && e != io.EOF && e != io.ErrUnexpectedEOF {
			return e
		}
		plain := buf[:size]
		ciphertext := g.Seal(nil, streamNonce(base, n), plain, []byte(fmt.Sprintf("%s/%d", aad, n)))
		if err = binary.Write(w, binary.BigEndian, uint32(len(ciphertext))); err != nil {
			return err
		}
		if _, err = w.Write(ciphertext); err != nil {
			return err
		}
		if size == 0 {
			return nil
		}
		if e == io.ErrUnexpectedEOF || e == io.EOF {
			n++
			ciphertext = g.Seal(nil, streamNonce(base, n), nil, []byte(fmt.Sprintf("%s/%d", aad, n)))
			if err = binary.Write(w, binary.BigEndian, uint32(len(ciphertext))); err != nil {
				return err
			}
			_, err = w.Write(ciphertext)
			return err
		}
	}
}
func decryptStream(w io.Writer, r io.Reader, key []byte, aad string) error {
	g, err := streamGCM(key)
	if err != nil {
		return err
	}
	header := make([]byte, 19)
	if _, err = io.ReadFull(r, header); err != nil || string(header[:7]) != "PRXSTR1" {
		return ErrIntegrity
	}
	for n := uint32(0); ; n++ {
		if n == ^uint32(0) {
			return ErrIntegrity
		}
		var size uint32
		if err = binary.Read(r, binary.BigEndian, &size); err != nil || size < 16 || size > streamChunk+16 {
			return ErrIntegrity
		}
		ciphertext := make([]byte, size)
		if _, err = io.ReadFull(r, ciphertext); err != nil {
			return ErrIntegrity
		}
		plain, err := g.Open(nil, streamNonce(header[7:], n), ciphertext, []byte(fmt.Sprintf("%s/%d", aad, n)))
		if err != nil {
			return ErrIntegrity
		}
		if len(plain) == 0 {
			var extra [1]byte
			got, e := r.Read(extra[:])
			if got != 0 || e != io.EOF {
				return ErrIntegrity
			}
			return nil
		}
		if _, err = w.Write(plain); err != nil {
			return err
		}
	}
}
