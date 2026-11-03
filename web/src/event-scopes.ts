export function resourceScope(path: string | null) {
  if (!path) return "";
  if (path.includes("/notification-settings")) return "notification-settings";
  if (path.includes("/holidays/availability")) return "holiday-availability";
  if (path.includes("/data-access")) return "data-access";
  if (/\/(?:visits|appointments)\/[^/?]+\/timeline(?:\?|$)/.test(path))
    return "visit-timeline";
  if (
    path.includes("/access-roles") ||
    path.includes("/system-roles") ||
    path.includes("/system-role-options") ||
    path.includes("/access-applications")
  )
    return "settings";
  if (/\/reception\/(?:visits|appointments)\/[^/]+\/refund/.test(path))
    return "finance";
  if (path.includes("/application-access")) return "application-access";
  if (path.includes("/clinical-master-data")) return "settings";
  if (path.includes("/growth-standards")) return "settings";
  if (path.includes("/registration-sources")) return "settings";
  if (path.includes("/payment-methods")) return "settings";
  if (path.includes("/reception/preferences")) return "reception-preferences";
  if (path.includes("/reception/booking-position")) return "appointments";
  if (path.includes("/reception/followups")) return "followups";
  if (path.includes("/reception/visits/")) return "reception";
  if (path.includes("/external-results")) return "external-results";
  if (path.includes("/booking-requests")) return "booking-requests";
  if (path.includes("/reception/day")) return "reception";
  if (path.includes("/patient-visit-history")) return "reception";
  if (path.includes("/notifications")) return "notifications";
  if (path.includes("/dashboard")) return "dashboard";
  if (path.includes("/print-")) return "printing";
  if (path.includes("/backups") || path.endsWith("/health")) return "backup";
  if (
    path.includes("/settings") ||
    path.includes("/workflow-settings") ||
    path.includes("/intake-settings") ||
    path.includes("/policies") ||
    path.includes("/users") ||
    path.includes("/permissions")
  )
    return "settings";
  if (path.includes("/test-orders")) return "tests";
  if (path.includes("/records") || path.includes("/clinical-profiles"))
    return "records";
  if (path.includes("/attachments")) return "attachments";
  if (path.includes("/chat")) return "chat";
  if (/\/(charges|payments|refunds|register|financial-summary)/.test(path))
    return "finance";
  if (path.includes("/reports")) return "reports";
  if (path.includes("/appointments")) return "appointments";
  if (path.includes("/visits")) return "visits";
  if (/\/(patients|children|guardians|bindings|child-requests)/.test(path))
    return "patients";
  return "identity";
}
function baseEventScopes(action: string): string[] {
  if (action.startsWith("system_role."))
    return [
      "settings",
      "identity",
      "data-access",
      "application-access",
      "chat",
      "attachments",
    ];
  if (action === "notification.policy.update")
    return ["notification-settings", "notifications"];
  if (action === "holiday.calendar.changed") return ["holiday-availability"];
  if (action.startsWith("data."))
    return [
      "data-access",
      "settings",
      "records",
      "visits",
      "reception",
      "finance",
    ];
  if (action.startsWith("access.") || action.startsWith("access_role."))
    return ["settings", "identity", "data-access"];
  if (action === "workday_rollover")
    return [
      "holiday-availability",
      "reception",
      "visits",
      "dashboard",
      "settings",
      "appointments",
      "reports",
    ];
  if (action === "registration.sources.changed") return ["settings"];
  if (action === "payment.methods.changed") return ["settings"];
  if (action === "reports.collections.changed")
    return [
      "reports",
      "dashboard",
      ...eventScopes("reception.identity.changed"),
    ];
  if (action === "reception.followups.changed")
    return ["followups", "reception", "visits", "appointments", "dashboard"];
  if (action === "profile.create") return ["records"];
  if (action === "refund.reception.execute")
    return ["reception", "appointments", "finance", "dashboard", "reports"];
  if (action.startsWith("application.")) return ["application-access"];
  if (action === "visit.finish")
    return ["reports", "followups", "reception", "dashboard", "visits"];
  if (action === "patient.merge" || action === "patient.family.changed")
    return [
      "reports",
      "followups",
      "patients",
      "identity",
      "reception",
      "appointments",
      "visits",
      "records",
      "tests",
      "external-results",
      "finance",
      "attachments",
      "printing",
      "chat",
      "dashboard",
    ];
  if (action.startsWith("booking_request."))
    return [
      "booking-requests",
      "followups",
      "appointments",
      "reception",
      "dashboard",
    ];
  if (/^external\./.test(action))
    return [
      "external-results",
      "records",
      "tests",
      "attachments",
      "printing",
      "reception",
    ];
  if (action === "reception.identity.changed")
    return [
      "reports",
      "followups",
      "reception",
      "appointments",
      "patients",
      "identity",
      "visits",
      "records",
      "tests",
      "external-results",
      "finance",
      "attachments",
      "printing",
      "chat",
    ];
  if (action === "reception.queue.changed")
    return ["reception", "followups", "reports"];
  if (
    /^reception\.(readiness|payment|preparation|registration|result)\./.test(
      action,
    )
  )
    return ["reception"];
  if (action === "binding.revoke")
    return [
      "patients",
      "external-results",
      "records",
      "tests",
      "finance",
      "appointments",
      "booking-requests",
      "chat",
      "attachments",
    ];
  if (action === "session.changed")
    return [
      "holiday-availability",
      "identity",
      "reception",
      "settings",
      "patients",
      "external-results",
      "records",
      "tests",
      "finance",
      "appointments",
      "booking-requests",
      "chat",
      "attachments",
      "dashboard",
      "visits",
    ];
  if (/^(visit|room|queue|appointment)\./.test(action))
    return [
      "reports",
      "followups",
      "reception",
      "dashboard",
      "visits",
      "appointments",
      "booking-requests",
      "patients",
      "finance",
    ];
  if (/^(record|clinical|test)\./.test(action))
    return [
      "external-results",
      "records",
      "tests",
      "attachments",
      "printing",
      "dashboard",
      "followups",
    ];
  if (/^(charge|payment|refund|register)\./.test(action))
    return ["reception", "finance", "dashboard", "reports"];
  if (action === "chat.save_clinical") return ["chat", "records"];
  if (/^(chat|message)\./.test(action)) return ["chat"];
  if (/^attachment\./.test(action))
    return [
      "attachments",
      "chat",
      "tests",
      "external-results",
      "records",
      "printing",
    ];
  if (
    /^(setting|settings|policy|clinic|user|binding|patient|child)\./.test(
      action,
    )
  )
    return [
      "holiday-availability",
      "reports",
      "reception",
      "settings",
      "identity",
      "patients",
      "appointments",
      "dashboard",
    ];
  if (/^(print|template)/.test(action)) return ["printing", "records"];
  if (/^backup\./.test(action)) return ["backup"];
  return [];
}

export function eventScopes(action: string): string[] {
  const scopes = baseEventScopes(action);
  const affectsVisitTimeline =
    scopes.some((scope) =>
      ["visits", "records", "appointments"].includes(scope),
    ) || action === "reception.queue.changed";
  return affectsVisitTimeline
    ? Array.from(new Set([...scopes, "visit-timeline"]))
    : scopes;
}
