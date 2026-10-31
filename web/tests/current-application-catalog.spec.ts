import { test, expect } from "@playwright/test";
import {
  administrationApplications,
  administrationApplicationPermissionId,
} from "../src/administration-model";
import { systemRolePermissionGroups } from "../src/system-role-permission-groups";
import definitions from "../../internal/core/application_manifest.json" with { type: "json" };

test("frontend administration registry matches the backend role catalog", () => {
  expect(
    definitions
      .filter((app) => app.administrationId)
      .map((app) => app.administrationId)
      .sort(),
  ).toEqual(administrationApplications.map((app) => app.id).sort());
});

test("role management derives administration choices from the actual application registry", () => {
  const catalog = [
    "clinic",
    "patients",
    "guardians",
    "payment-channels",
    "refund-policy",
    "products",
    "report-stock",
    "unknown-future-resource",
  ].map((id) => ({ id, nameAr: id, nameEn: id }));
  const groups = systemRolePermissionGroups(catalog, {
    ar: false,
    applicationTitle: (id) => id,
  });
  expect(
    groups
      .find((group) => group.id === "administration")
      ?.permissions.map((permission) => permission.id),
  ).toEqual(["clinic"]);
  const allGroups = systemRolePermissionGroups(
    administrationApplications.map((app) => ({
      id: administrationApplicationPermissionId(app.id),
      nameAr: app.title[0],
      nameEn: app.title[1],
    })),
    { ar: false, applicationTitle: (id) => id },
  );
  expect(
    allGroups
      .find((group) => group.id === "administration")
      ?.permissions.map((permission) => permission.id)
      .sort(),
  ).toEqual(
    administrationApplications
      .map((app) => administrationApplicationPermissionId(app.id))
      .sort(),
  );
});
