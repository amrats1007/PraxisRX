import type { Page } from "@playwright/test";
import { serveRegistrationBuild } from "./registration-design-fixture";
import { openApplicationStates } from "./application-access-fixture";

export async function examinationSettingsFixture(
  page: Page,
  lang: string,
  path = "/staff/admin/examination",
  extra: Record<string, any> = {},
) {
  await serveRegistrationBuild(page);
  const permissions = ["settings.manage", "settings.create", "settings.delete"];
  await page.addInitScript(
    (value) => localStorage.setItem("praxisrx-language", value),
    lang,
  );
  const writes: any[] = [];
  const settings: any = {
    clinicalMasterData: {
      diagnoses: [
        {
          id: "d1",
          nameAr: "تشخيص اختبار",
          nameEn: "Test diagnosis",
          enabled: true,
        },
      ],
      examinationFields: [
        {
          id: "general",
          nameAr: "الحالة العامة",
          nameEn: "General condition",
          type: "text",
          enabled: true,
          required: false,
        },
      ],
      ...extra,
    },
    _versions: { clinicalMasterData: 2 },
  };
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: any = [];
    if (path.endsWith("/data-access"))
      data = { closed: false, version: 0, canClose: false, canOpen: false };
    else if (path.endsWith("/application-access"))
      data = openApplicationStates(permissions);
    else if (path.endsWith("/setup"))
      data = { required: false, development: true };
    else if (path.endsWith("/public/clinic"))
      data = {
        clinic: { nameAr: "عيادة اختبار", nameEn: "Test clinic" },
        policies: [],
      };
    else if (path.endsWith("/auth/me"))
      data = {
        actor: {
          id: "admin",
          name: "Test admin",
          portal: "staff",
          workspaceRole: "admin",
          permissions,
          mustChangePassword: false,
        },
        csrf: "test",
      };
    else if (path.endsWith("/staff/settings")) data = settings;
    else if (
      path.endsWith("/staff/settings/clinicalMasterData") &&
      route.request().method() === "PUT"
    ) {
      const body = route.request().postDataJSON();
      writes.push(body);
      settings.clinicalMasterData = body.value;
      settings._versions.clinicalMasterData++;
      data = {
        value: body.value,
        version: settings._versions.clinicalMasterData,
      };
    }
    return route.fulfill({ json: { data } });
  });
  await page.goto(path);
  return { writes, settings };
}
