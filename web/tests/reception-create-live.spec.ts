import {
  test,
  expect,
  type APIRequestContext,
  type Request,
} from "@playwright/test";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const origin =
  process.env.PRAXISRX_CREATE_LIVE_ORIGIN || "http://127.0.0.1:8080";
const serverPath = resolve(
  process.env.PRAXISRX_CREATE_LIVE_SERVER ||
    "../bin/installers/x64/clinic-server.exe",
);
const password = "Synthetic-Live-Create-2026!";
const typeId = "live-create-consult";
const digest = (data: Buffer) =>
  createHash("sha256").update(data).digest("hex");

test.use({ baseURL: origin, serviceWorkers: "block" });

async function get(request: APIRequestContext, path: string) {
  const response = await request.get(origin + "/api/v1" + path);
  expect(response.ok(), path + " " + (await response.text())).toBeTruthy();
  return (await response.json()).data;
}

async function command(
  request: APIRequestContext,
  path: string,
  body: unknown,
  csrf = "",
  method = "POST",
) {
  const response = await request.fetch(origin + "/api/v1" + path, {
    method,
    data: body,
    headers: { "Idempotency-Key": randomUUID(), "X-CSRF-Token": csrf },
  });
  expect(response.ok(), path + " " + (await response.text())).toBeTruthy();
  return (await response.json()).data;
}

for (const lang of ["ar", "en"] as const) {
  test(`live ${lang} combined new-child arrival creates one patient visit and charge per intent`, async ({
    page,
    request,
  }, info) => {
    test.setTimeout(180000);
    const url = new URL(origin);
    expect(url.protocol).toBe("http:");
    expect(url.hostname).toBe("127.0.0.1");
    // The development CSRF origin allowlist explicitly permits this port.
    expect(url.port).toBe("8080");
    const run = resolve(
      "../.local/reception-create-live-20261015",
      `${info.project.name}-${lang}-${Date.now()}-${randomUUID()}`,
    );
    await mkdir(run, { recursive: true });
    const executable = resolve(run, "clinic-server.exe");
    await copyFile(serverPath, executable);
    const executableSHA256 = digest(await readFile(executable));
    expect(executableSHA256).toBe(digest(await readFile(serverPath)));
    let logs = "";
    const child = spawn(
      executable,
      [
        "serve",
        "--dev",
        "--data-dir",
        resolve(run, "synthetic-data"),
        "--backup-dir",
        resolve(run, "synthetic-backups"),
        "--listen",
        `${url.hostname}:${url.port}`,
      ],
      { cwd: run, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    );
    child.stdout.on("data", (data) => {
      logs += String(data);
    });
    child.stderr.on("data", (data) => {
      logs += String(data);
    });
    const writes: {
      path: string;
      key?: string;
      body: any;
      status?: number;
      result?: any;
    }[] = [];
    const requests = new Map<Request, (typeof writes)[number]>();
    const snapshots: any[] = [];
    try {
      await expect
        .poll(
          async () => {
            if (child.exitCode !== null)
              throw new Error("Synthetic server exited: " + logs);
            try {
              return (
                await request.get(origin + "/api/v1/setup", { timeout: 1500 })
              ).status();
            } catch {
              return 0;
            }
          },
          { timeout: 15000, intervals: [100, 250, 500] },
        )
        .toBe(200);
      const setup = await get(request, "/setup");
      expect(setup).toMatchObject({ required: true, development: true });
      const html = await (await request.get(origin + "/")).text();
      const asset = html.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1];
      expect(asset).toBeTruthy();
      const assetResponse = await request.get(origin + asset);
      expect(assetResponse.ok()).toBeTruthy();
      const manifest = {
        executable: serverPath,
        executableSHA256,
        origin,
        engine: info.project.name,
        language: lang,
        ownedSyntheticData: resolve(run, "synthetic-data"),
        asset,
        assetSHA256: digest(await assetResponse.body()),
        evidence: run,
      };
      await writeFile(
        resolve(run, "manifest.json"),
        JSON.stringify(manifest, null, 2),
      );
      const ownerUsername = "synthetic.live.owner";
      await command(request, "/setup", {
        username: ownerUsername,
        password,
        doctorName: "طبيب اختبار إنشاء الزيارة",
        clinic: {
          nameAr: "عيادة اختبار مصطنعة معزولة",
          nameEn: "Isolated synthetic create clinic",
          specialtyAr: "طب الأطفال",
          specialtyEn: "Pediatrics",
          address: "Synthetic fixture only",
          addressEn: "Synthetic fixture only",
          phone: "01000000000",
        },
        schedule: {
          opens: "00:00",
          closes: "23:55",
          days: [0, 1, 2, 3, 4, 5, 6],
          visitTypes: [],
        },
      });
      const owner = await command(request, "/staff/auth/login", {
        username: ownerUsername,
        password,
      });
      const settings = await get(request, "/staff/settings");
      await command(
        request,
        "/staff/settings/schedule",
        {
          version: settings._versions.schedule,
          value: {
            ...settings.schedule,
            opens: "00:00",
            closes: "23:55",
            days: [0, 1, 2, 3, 4, 5, 6],
            visitTypes: [
              {
                id: typeId,
                nameAr: "كشف اختبار حي",
                nameEn: "Live test examination",
                durationMinutes: 5,
                urgentDurationMinutes: 5,
                priceMinor: 25000,
                urgentPriceMinor: 35000,
                enabled: true,
              },
            ],
          },
        },
        owner.csrf,
        "PUT",
      );
      const policies = await get(request, "/public/policies");
      expect(policies.length).toBeGreaterThan(0);
      const receptionist = "synthetic.live.reception";
      await command(
        request,
        "/staff/users",
        {
          portal: "staff",
          workspaceRole: "assistant",
          username: receptionist,
          name: "موظف اختبار إنشاء الزيارة",
          password,
          temporary: false,
          permissions: [
            "patients.read",
            "patients.register",
            "queue.read",
            "queue.manage",
            "visits.intake",
            "payments.record",
            "payments.verify",
          ],
        },
        owner.csrf,
      );
      await page.context().addInitScript((language) => {
        localStorage.setItem("praxisrx-language", language);
        localStorage.setItem("praxisrx-theme", "light");
      }, lang);
      await command(page.context().request, "/staff/auth/login", {
        username: receptionist,
        password,
      });
      page.on("request", (req) => {
        const path = new URL(req.url()).pathname;
        if (
          req.method() !== "POST" ||
          !/^\/api\/v1\/staff\/(patients|visits)$/.test(path)
        )
          return;
        const write = {
          path,
          key: req.headers()["idempotency-key"],
          body: req.postDataJSON(),
        };
        writes.push(write);
        requests.set(req, write);
      });
      page.on("response", async (response) => {
        const write = requests.get(response.request());
        if (!write) return;
        write.status = response.status();
        try {
          write.result = await response.json();
        } catch {
          write.result = { unreadable: true };
        }
      });
      await page.goto(origin + "/staff/reception");
      await expect(page.locator(".reception-desk")).toBeVisible();
      const selectedPatients: string[] = [];
      const selectedVisits: string[] = [];
      for (let index = 1; index <= 2; index++) {
        const name = `Synthetic live child ${lang} ${index} ${Date.now()}`;
        if (index === 1) {
          await page
            .getByRole("combobox", {
              name:
                lang === "ar"
                  ? "ابحث عن المريض أولًا"
                  : "Find the patient first",
              exact: true,
            })
            .fill(name);
          await page
            .getByRole("option", {
              name: lang === "ar" ? "تسجيل مريض جديد" : "Register new patient",
              exact: true,
            })
            .click();
        } else {
          await page
            .getByRole("button", {
              name: lang === "ar" ? "تسجيل/حجز زيارة" : "Register / book visit",
              exact: true,
            })
            .click();
        }
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        if (index !== 1) {
          await expect(
            dialog.locator(".patient-search"),
            `Intent ${index} must start without a prior confirmed patient/visit`,
          ).toBeVisible();
          await dialog
            .getByRole("button", {
              name: lang === "ar" ? "طفل جديد" : "New child",
              exact: true,
            })
            .click();
        }
        await expect(dialog).toHaveAccessibleName(
          lang === "ar" ? "حجز وتسجيل" : "Booking and registration",
        );
        const fields = dialog.locator("#registration-new-patient-fields");
        await fields.locator('[name="name"]').fill(name);
        await fields.locator('[name="dob"]').fill("2023-05-01");
        await fields
          .locator('[name="gender"]')
          .selectOption(index === 1 ? "female" : "male");
        await fields
          .locator('[name="phone"]')
          .fill(`01000000${lang === "ar" ? "1" : "2"}0${index}`);
        await fields
          .locator('[name="address"]')
          .fill("Synthetic isolated address");
        await dialog
          .getByLabel(lang === "ar" ? "نوع الزيارة" : "Visit type", {
            exact: true,
          })
          .selectOption(typeId);
        await expect(
          dialog.getByRole("button", {
            name: lang === "ar" ? "زيارة اليوم" : "Today visit",
            exact: true,
          }),
        ).toHaveAttribute("aria-pressed", "true");
        await page.screenshot({
          path: resolve(run, `intent-${index}-before-save.png`),
          fullPage: true,
        });
        await dialog
          .getByRole("button", {
            name: lang === "ar" ? "تسجيل في الانتظار" : "Register in waiting",
            exact: true,
          })
          .click();
        await expect(dialog, JSON.stringify(writes)).not.toBeVisible({
          timeout: 15000,
        });
        const patients = await get(
          request,
          "/staff/patients?search=" + encodeURIComponent(name),
        );
        expect(patients).toHaveLength(1);
        const patient = patients[0];
        const visits = await get(
          request,
          "/staff/visits?patientId=" + encodeURIComponent(patient.id),
        );
        const charges = await get(
          request,
          "/staff/charges?patientId=" + encodeURIComponent(patient.id),
        );
        expect(visits, JSON.stringify(writes)).toHaveLength(1);
        expect(
          charges.filter(
            (charge: any) =>
              charge.description === "consultation" &&
              charge.visitId === visits[0].id,
          ),
        ).toHaveLength(1);
        expect(charges).toHaveLength(1);
        const day = await get(request, "/staff/reception/day");
        expect(
          day.rows.some(
            (row: any) =>
              row.patientId === patient.id &&
              row.visitId === visits[0].id &&
              row.status === "waiting",
          ),
        ).toBe(true);
        selectedPatients.push(patient.id);
        selectedVisits.push(visits[0].id);
        snapshots.push({ intent: index, patient, visits, charges });
        expect(new Set(selectedPatients).size).toBe(index);
        expect(new Set(selectedVisits).size).toBe(index);
        expect(
          writes.filter((write) => write.path.endsWith("/patients")),
        ).toHaveLength(index);
        expect(
          writes.filter((write) => write.path.endsWith("/visits")),
        ).toHaveLength(index);
        expect(writes.every((write) => write.status === 200)).toBe(true);
        await writeFile(
          resolve(run, "results.json"),
          JSON.stringify({ manifest, writes, snapshots }, null, 2),
        );
        await page.screenshot({
          path: resolve(run, `intent-${index}-saved.png`),
          fullPage: true,
        });
      }
    } catch (error) {
      await writeFile(
        resolve(run, "failure.json"),
        JSON.stringify({ message: String(error), writes, snapshots }, null, 2),
      );
      await page
        .screenshot({ path: resolve(run, "failure.png"), fullPage: true })
        .catch(() => {});
      throw error;
    } finally {
      child.kill();
      await new Promise<void>((resolveClose) => {
        if (child.exitCode !== null) resolveClose();
        else {
          child.once("exit", () => resolveClose());
          setTimeout(resolveClose, 5000);
        }
      });
      await writeFile(resolve(run, "server.log"), logs);
    }
  });
}
