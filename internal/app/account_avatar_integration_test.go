package app

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/png"
	"path/filepath"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/platform"
)

func TestAccountAvatarThroughRunningApplicationHandler(t *testing.T) {
	for _, portal := range []string{"staff", "guardian"} {
		t.Run(portal, func(t *testing.T) {
			root := t.TempDir()
			a, err := New(t.Context(), platform.Runtime{Development: true, DataDir: filepath.Join(root, "data"), BackupDir: filepath.Join(root, "backups"), Listen: "127.0.0.1:8080"}, nil)
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { a.Close() })
			client := fileActor(t, a, "photo-integration", portal, []string{})
			path := "/api/v1/guardian/profile"
			if portal == "staff" {
				path = "/api/v1/staff/auth/profile"
			}
			var raw bytes.Buffer
			if err := png.Encode(&raw, image.NewRGBA(image.Rect(0, 0, 16, 16))); err != nil {
				t.Fatal(err)
			}
			avatar := "data:image/png;base64," + base64.StdEncoding.EncodeToString(raw.Bytes())
			body := core.JSON(map[string]string{"avatar": avatar})
			fileStatus(t, fileJSON(t, a, client, "PUT", path+"/avatar", "photo-upload", body), 200)
			read := fileJSON(t, a, client, "GET", path, "", "")
			fileStatus(t, read, 200)
			if fileData(t, read)["avatar"] != avatar {
				t.Fatal("saved photo missing through application middleware")
			}
			fileStatus(t, fileJSON(t, a, client, "PUT", path+"/avatar", "photo-delete", `{"avatar":""}`), 200)
			read = fileJSON(t, a, client, "GET", path, "", "")
			fileStatus(t, read, 200)
			if fileData(t, read)["avatar"] != "" {
				t.Fatal("deleted photo still present")
			}
		})
	}
}
