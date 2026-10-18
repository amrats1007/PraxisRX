export function resourceScope(path: string | null) {
  if (!path) return "";
  if (path.includes("/clinical-master-data")) return "settings";
  if (path.includes("/reception/preferences")) return "reception-preferences";
  if (path.includes("/reception/booking-position")) return "appointments";
  if (path.includes("/reception/visits/")) return "reception";
  if (path.includes("/external-results")) return "external-results";
  if (path.includes("/booking-requests")) return "booking-requests";
  if (path.includes("/reception/day")) return "reception";
  if (path.includes("/notifications")) return "notifications";
  if (path.includes("/dashboard")) return "dashboard";
  if (path.includes("/growth")) return "growth";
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
  if (path.includes("/tasks")) return "tasks";
  if (path.includes("/stock")) return "stock";
  if (path.includes("/attachments")) return "attachments";
  if (path.includes("/chat")) return "chat";
  if (
    /\/(charges|payments|refunds|register|transfer-reports|financial-summary)/.test(
      path,
    )
  )
    return "finance";
  if (path.includes("/reports")) return "reports";
  if (path.includes("/appointments")) return "appointments";
  if (path.includes("/visits")) return "visits";
  if (/\/(patients|children|guardians|bindings|child-requests)/.test(path))
    return "patients";
  return "identity";
}
export function eventScopes(action: string) {
  if (action === "visit.finalize")
    return [
      "reception",
      "dashboard",
      "visits",
      "records",
      "tasks",
      "printing",
      "growth",
      "patients",
    ];
  if (action === "patient.merge" || action === "patient.family.changed")
    return [
      "patients",
      "identity",
      "reception",
      "appointments",
      "visits",
      "records",
      "tests",
      "external-results",
      "tasks",
      "finance",
      "attachments",
      "printing",
      "chat",
      "dashboard",
    ];
  if (action.startsWith("booking_request."))
    return ["booking-requests", "appointments", "reception", "dashboard"];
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
      "reception",
      "appointments",
      "patients",
      "identity",
      "visits",
      "records",
      "tests",
      "external-results",
      "tasks",
      "finance",
      "attachments",
      "printing",
      "chat",
    ];
  if (action === "reception.queue.changed") return ["reception"];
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
      "growth",
    ];
  if (action === "session.changed")
    return [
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
      "tasks",
      "stock",
    ];
  if (/^(visit|room|queue|appointment)\./.test(action))
    return [
      "reception",
      "dashboard",
      "visits",
      "appointments",
      "booking-requests",
      "patients",
      "tasks",
      "finance",
      "growth",
    ];
  if (/^(record|clinical|test)\./.test(action))
    return [
      "external-results",
      "records",
      "tests",
      "tasks",
      "growth",
      "printing",
      "dashboard",
    ];
  if (action === "task.book")
    return ["tasks", "appointments", "reception", "dashboard"];
  if (/^task\./.test(action)) return ["tasks", "dashboard", "stock", "records"];
  if (/^(charge|payment|refund|register|transfer)\./.test(action))
    return ["reception", "finance", "dashboard", "reports"];
  if (/^(chat|message)\./.test(action)) return ["chat"];
  if (/^attachment\./.test(action)) return ["attachments", "chat", "tests"];
  if (/^(stock|vaccination)\./.test(action))
    return ["stock", "records", "tasks", "reports"];
  if (
    /^(setting|settings|policy|clinic|user|binding|patient|child)\./.test(
      action,
    )
  )
    return [
      "reception",
      "settings",
      "identity",
      "patients",
      "appointments",
      "dashboard",
    ];
  if (/^(print|template)/.test(action)) return ["printing", "records"];
  if (/^growth\./.test(action)) return ["growth", "settings"];
  if (/^backup\./.test(action)) return ["backup"];
  return [];
}
