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
const decoded = (value: any) =>
  typeof value === "string" ? JSON.parse(value) : value;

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
  test(`live ${lang} full unpaid after-search registration creates one patient visit and charge per intent`, async ({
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
      "../.local/reception-create-live-20261016",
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
      // Never mistake another local server for this test's owned process.
      await expect
        .poll(
          () => {
            if (child.exitCode !== null)
              throw new Error("Synthetic server exited: " + logs);
            return logs.includes('"msg":"PraxisRX listeners ready"');
          },
          { timeout: 15000, intervals: [100, 250, 500] },
        )
        .toBe(true);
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
      expect(settings.vitals.fields.map((field: any) => field.key)).toEqual(
        expect.arrayContaining([
          "chiefComplaint",
          "weight",
          "temperature",
          "height",
        ]),
      );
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
          !/^\/api\/v1\/staff\/(patients|visits|payments|transfer-reports)(\/|$)/.test(
            path,
          )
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
        const fullIntake = index === 1;
        const contact = {
          name: `Synthetic relative ${lang}`,
          phone: "01055555555",
          relationship: "mother",
          address: "Synthetic contact address",
        };
        const chiefComplaint = "Synthetic cough reported by guardian";
        const notes = "Synthetic urgent phone registration note";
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
          await expect(
            dialog.getByRole("button", {
              name: lang === "ar" ? "طفل جديد" : "New child",
              exact: true,
            }),
          ).toHaveCount(0);
          await dialog.press("Escape");
          await page
            .locator(".reception-patient-search")
            .getByRole("combobox")
            .fill(name);
          await page
            .locator(".reception-patient-search")
            .getByRole("option", {
              name: lang === "ar" ? "تسجيل مريض جديد" : "Register new patient",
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
        const payment = dialog.getByLabel(
          lang === "ar" ? "تسجيل الدفع" : "Payment treatment",
          { exact: true },
        );
        await payment.selectOption("later");
        await expect(payment).toHaveValue("later");
        await expect(payment.locator("option:checked")).toHaveText(
          lang === "ar" ? "غير مدفوع" : "Unpaid",
        );
        if (fullIntake) {
          const contacts = fields.locator(".registration-contact-details");
          await expect(contacts).toHaveAttribute("open", "");
          await contacts
            .getByRole("button", {
              name: lang === "ar" ? "إضافة جهة اتصال" : "Add contact person",
              exact: true,
            })
            .click();
          for (const [key, labelAr, labelEn] of [
            ["name", "الاسم", "Name"],
            ["phone", "الهاتف", "Phone"],
            ["relationship", "صلة القرابة", "Relationship"],
            ["address", "العنوان", "Address"],
          ] as const)
            await contacts
              .getByLabel(`${lang === "ar" ? labelAr : labelEn} 1`, {
                exact: true,
              })
              .fill(contact[key]);
          await dialog
            .getByLabel(lang === "ar" ? "الأولوية" : "Priority", {
              exact: true,
            })
            .selectOption("urgent");
          await dialog
            .getByLabel(
              lang === "ar"
                ? "مصدر التسجيل / الحجز"
                : "Registration / booking source",
              { exact: true },
            )
            .selectOption("phone");
          await dialog
            .getByLabel(lang === "ar" ? "ملاحظات" : "Organizational notes", {
              exact: true,
            })
            .fill(notes);
          const complaint = dialog.locator(".registration-complaint-details");
          await complaint.locator("summary").click();
          await complaint
            .getByLabel(lang === "ar" ? "الشكوى الرئيسية" : "Chief complaint", {
              exact: true,
            })
            .fill(chiefComplaint);
          const measurements = dialog.locator(
            ".registration-measurements-details",
          );
          await measurements.locator("summary").click();
          for (const [labelAr, labelEn, value] of [
            ["الوزن", "Weight", "14"],
            ["درجة الحرارة", "Temperature", "37.1"],
            ["الطول", "Height", "98"],
          ])
            await measurements
              .getByLabel(lang === "ar" ? labelAr : labelEn, { exact: true })
              .fill(value);
          await measurements
            .getByLabel(lang === "ar" ? "وضع قياس الطول" : "Height posture", {
              exact: true,
            })
            .selectOption("standing");
        }
        await expect(
          dialog.getByRole("button", {
            name: lang === "ar" ? "تسجيل زيارة" : "Register visit",
            exact: true,
          }),
        ).toHaveAttribute("aria-pressed", "true");
        await page.screenshot({
          path: resolve(run, `intent-${index}-before-save.png`),
          fullPage: true,
        });
        await dialog
          .getByRole("button", {
            name: lang === "ar" ? "حفظ" : "Save",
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
        expect(charges[0]).toMatchObject({
          amountMinor: fullIntake ? 35000 : 25000,
          outstandingMinor: fullIntake ? 35000 : 25000,
          allocatedMinor: 0,
        });
        const payments = await get(
          request,
          "/staff/payments?patientId=" + encodeURIComponent(patient.id),
        );
        const transfers = await get(
          request,
          "/staff/transfer-reports?patientId=" + encodeURIComponent(patient.id),
        );
        expect(payments).toEqual([]);
        expect(transfers).toEqual([]);
        const day = await get(request, "/staff/reception/day");
        const waiting = day.rows.filter(
          (row: any) =>
            row.patientId === patient.id &&
            row.visitId === visits[0].id &&
            row.status === "waiting",
        );
        expect(waiting).toHaveLength(1);
        if (fullIntake) {
          expect(decoded(patient.contacts)).toEqual([contact]);
          expect(visits[0]).toMatchObject({
            chiefComplaint,
            priority: "urgent",
            visitType: typeId,
            status: "waiting",
          });
          expect(decoded(visits[0].observations)).toMatchObject({
            weight: { value: 14, unit: "kg" },
            temperature: { value: 37.1, unit: "°C" },
            height: { value: 98, unit: "cm", posture: "standing" },
          });
          expect(waiting[0]).toMatchObject({
            source: "phone",
            notes,
            priority: "urgent",
          });
          await expect(
            page.locator(".reception-queue-panel tbody").getByRole("button", {
              name,
              exact: true,
            }),
          ).toHaveCount(1);
        }
        selectedPatients.push(patient.id);
        selectedVisits.push(visits[0].id);
        snapshots.push({
          intent: index,
          patient,
          visits,
          charges,
          payments,
          transfers,
          waiting,
        });
        expect(new Set(selectedPatients).size).toBe(index);
        expect(new Set(selectedVisits).size).toBe(index);
        expect(
          writes.filter((write) => write.path.endsWith("/patients")),
        ).toHaveLength(index);
        expect(
          writes.filter((write) => write.path.endsWith("/visits")),
        ).toHaveLength(index);
        expect(
          writes.filter((write) =>
            /\/(payments|transfer-reports)(\/|$)/.test(write.path),
          ),
        ).toEqual([]);
        await expect
          .poll(() => writes.every((write) => write.status === 200))
          .toBe(true);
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
