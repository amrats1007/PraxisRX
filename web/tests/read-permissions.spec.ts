import { test, expect } from "@playwright/test";
import type { Actor } from "../src/api";
import {
  applicationMutationPermissions,
  hasOperation,
  resourceAccess,
  expandedPreset,
  isRetiredPermission,
} from "../src/permissions";
import { receptionCapabilities } from "../src/reception-model";
import { receptionCommandPermissions } from "../src/reception-state";
import { visibleAdministrationApplications } from "../src/administration-model";

const actor = (permissions: string[]): Actor => ({
  id: "reader",
  name: "Reader",
  portal: "staff",
  permissions,
  mustChangePassword: false,
  workspaceRole: "assistant",
});
test("read-only grants expose their resources without acquiring operation grants", () => {
  const reader = actor([
    "settings.read",
    "users.read",
    "printing.read",
    "backup.read",
    "payments.read",
    "refunds.read",
  ]);
  for (const permission of [
    "settings.manage",
    "users.manage",
    "printing.manage",
    "backup.manage",
    "payments.record",
    "refunds.approve",
  ]) {
    expect(resourceAccess(reader, permission)).toBe(true);
    expect(hasOperation(reader, permission)).toBe(false);
  }
  const apps = visibleAdministrationApplications(reader).map((app) => app.id);
  for (const id of [
    "clinic",
    "team",
    "print-templates",
    "backups-local",
  ])
    expect(apps).toContain(id);
  for (const [application, rights] of Object.entries(
    applicationMutationPermissions,
  ))
    expect(
      rights.some((right) => hasOperation(reader, right)),
      application,
    ).toBe(application === "chat");
});
test("retired growth grants cannot restore removed administration applications", () => {
  const apps = visibleAdministrationApplications(
    actor(["growth.read", "growth.manage", "growth.create"]),
  ).map((app) => app.id);
  for (const id of ["growth-references", "growth-metrics"]) {
    expect(apps).not.toContain(id);
    expect(applicationMutationPermissions).not.toHaveProperty(id);
  }
});

test("retired clinical signing cannot grant mutation and consultation finish belongs only to visits", () => {
  const legacy = actor(["clinical.sign", "results.read"]);
  expect(isRetiredPermission("clinical.sign")).toBe(true);
  expect(expandedPreset(["clinical.sign", "clinical.read"])).toEqual([
    "clinical.read",
  ]);
  for (const [application, rights] of Object.entries(
    applicationMutationPermissions,
  )) {
    expect(rights).not.toContain("clinical.sign");
    expect(
      rights.some((right) => hasOperation(legacy, right)),
      application,
    ).toBe(application === "chat");
  }
  expect(applicationMutationPermissions.visits).toContain("visits.finish");
  expect(applicationMutationPermissions.clinical).not.toContain(
    "visits.finish",
  );
  expect(applicationMutationPermissions.results).not.toContain("visits.finish");
  expect(receptionCapabilities(actor(["clinical.sign"])).resultsRead).toBe(
    false,
  );
});
test("reception read capabilities never enable a business command", () => {
  const reader = actor([
    "patients.read",
    "appointments.read",
    "visits.read",
    "visits.intake.read",
    "results.read",
    "payments.read",
    "refunds.read",
    "guardians.read",
  ]);
  const capabilities = receptionCapabilities(reader);
  expect(capabilities.queueRead).toBe(true);
  expect(capabilities.booking).toBe(true);
  expect(capabilities.intakeRead).toBe(true);
  expect(capabilities.resultsRead).toBe(true);
  expect(capabilities.intake).toBe(false);
  expect(capabilities.bookingCreate).toBe(false);
  expect(capabilities.queueManage).toBe(false);
  expect(capabilities.captureResults).toBe(false);
  for (const [command, allowed] of Object.entries(
    receptionCommandPermissions(reader),
  ))
    expect(allowed, command).toBe(command.startsWith("chat."));
});
