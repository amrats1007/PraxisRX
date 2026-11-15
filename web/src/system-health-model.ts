export type HealthStatus = "ok" | "warning" | "critical" | "unknown";
export type HealthText = [string, string];
export type HealthCertificate = {
  valid?: boolean;
  notAfter?: string;
  daysRemaining?: number;
  renewalRequired?: boolean;
  revision?: string;
  renewalAllowed?: boolean;
  renewalUnavailableCode?: string;
  code?: string;
};
export type HealthVolume = {
  kind: "data" | "backup";
  path?: string;
  volume?: string;
  totalBytes?: number;
  availableBytes?: number;
  freeBytes?: number;
  usedBytes?: number;
  status?: "ok" | "warning" | "critical" | "unavailable";
  code?: string;
};
export type SystemHealthSnapshot = {
  operationalReadiness?: import("./operational-health").OperationalReadiness;
  incidents?: import("./operational-health").OperationalIncident[];
  incidentStatus?: string;
  version?: string;
  development?: boolean;
  checkedAt?: string;
  startedAt?: string;
  uptimeSeconds?: number;
  sessionsConnected?: number;
  resources?: {
    heapAllocatedBytes?: number;
    heapReservedBytes?: number;
    goroutines?: number;
    gcCycles?: number;
    gcPauseTotalSeconds?: number;
    process?: {
      cpuTotalSeconds?: number;
      workingSetBytes?: number;
      privateCommitBytes?: number;
    };
    databasePool?: {
      maxOpen?: number;
      open?: number;
      inUse?: number;
      idle?: number;
      waitCount?: number;
      waitTotalSeconds?: number;
    };
  };
  database?: {
    status?: "ok" | "unavailable";
    runtime?: string;
    synchronous?: number;
    foreignKeys?: boolean;
    busyTimeoutMilliseconds?: number;
    autoCheckpointPages?: number;
    writer?: {
      waiting?: number;
      waitCount?: number;
      waitTotalSeconds?: number;
    };
    checkpoint?: {
      observedAt?: string;
      walBytes?: number;
      errorCode?: string;
      lastCheckpoint?: {
        checkedAt?: string;
        durationMilliseconds?: number;
        busy?: number;
        logFrames?: number;
        checkpointedFrames?: number;
        pendingFrames?: number;
      };
    };
    mode?: string;
    pageCount?: number;
    pageSize?: number;
    freePages?: number;
    logicalSizeBytes?: number;
    freeBytes?: number;
    sizeBytes?: number;
    walBytes?: number;
    sharedMemoryBytes?: number;
    fileStatsAvailable?: boolean;
    code?: string;
  };
  storage?: {
    verified?: boolean;
    development?: boolean;
    bitlockerProtected?: boolean | null;
    requireBitLocker?: boolean;
    physicalDevicesDistinct?: boolean | null;
    dataFileSystem?: string;
    backupFileSystem?: string;
    dataFileSystemACLs?: boolean;
    backupFileSystemACLs?: boolean;
    privateStateSeparate?: boolean;
    warnings?: string[];
    volumes?: HealthVolume[];
    code?: string;
  };
  backup?: {
    ready?: boolean;
    lastSuccess?: string;
    stale?: boolean;
    error?: string;
    repositoryConfigured?: boolean;
    cloudEnabled?: boolean | null;
    lastCloudSuccess?: string;
    cloudError?: string;
  };
  certificate?: HealthCertificate;
  security?: {
    remoteStaffEnabled?: boolean;
    remoteGuardianEnabled?: boolean;
    guardianPortalEnabled?: boolean;
    sessionMinutes?: number;
    guardianSessionMinutes?: number;
  };
  lanListener?: string;
  remoteStaffListenerConfigured?: boolean;
  remoteGuardianListenerConfigured?: boolean;
  tunnel?: { state?: string; connectionVerified?: boolean };
};

export const healthStatusText: Record<HealthStatus, HealthText> = {
  ok: ["سليم", "Healthy"],
  warning: ["يحتاج متابعة", "Needs attention"],
  critical: ["عاجل", "Critical"],
  unknown: ["غير متاح", "Unavailable"],
};

export const validMetric = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

export function formatBytes(
  value: unknown,
  locale = "en-GB-u-nu-latn",
): string | null {
  if (!validMetric(value)) return null;
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"];
  const unit =
    value === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            Math.floor(Math.log(value) / Math.log(1024)),
            units.length - 1,
          ),
        );
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: unit === 0 ? 0 : 1 }).format(value / 1024 ** unit)} ${units[unit]}`;
}

export function volumeMetrics(volume?: HealthVolume) {
  if (
    !volume ||
    volume.status === "unavailable" ||
    !validMetric(volume.totalBytes) ||
    volume.totalBytes <= 0 ||
    !validMetric(volume.availableBytes) ||
    !validMetric(volume.usedBytes) ||
    volume.availableBytes > volume.totalBytes ||
    volume.usedBytes > volume.totalBytes ||
    volume.availableBytes + volume.usedBytes > volume.totalBytes
  )
    return null;
  return {
    total: volume.totalBytes,
    available: volume.availableBytes,
    used: volume.usedBytes,
    usedPercent: (volume.usedBytes / volume.totalBytes) * 100,
  };
}

export function volumeStatus(volume?: HealthVolume): HealthStatus {
  const metrics = volumeMetrics(volume);
  if (!metrics) return "unknown";
  const ratio = metrics.available / metrics.total;
  if (
    volume?.status === "critical" ||
    metrics.available < 1024 ** 3 ||
    ratio < 0.05
  )
    return "critical";
  if (
    volume?.status === "warning" ||
    metrics.available < 5 * 1024 ** 3 ||
    ratio < 0.1
  )
    return "warning";
  return volume?.status === "ok" ? "ok" : "unknown";
}

export function backupStatus(snapshot: SystemHealthSnapshot): HealthStatus {
  const backup = snapshot.backup;
  if (!backup) return "unknown";
  if (
    backup.error ||
    backup.cloudError === "invalid_configuration" ||
    backup.cloudError === "cloud_status_unavailable" ||
    (backup.cloudEnabled && backup.cloudError) ||
    backup.ready === false ||
    backup.repositoryConfigured === false ||
    backup.stale === true
  )
    return "warning";
  if (backup.cloudEnabled === null || backup.cloudEnabled === undefined)
    return "unknown";
  return backup.ready === true &&
    backup.repositoryConfigured === true &&
    backup.stale === false &&
    !!backup.lastSuccess
    ? "ok"
    : "unknown";
}

export function certificateStatus(
  snapshot: SystemHealthSnapshot,
): HealthStatus {
  if (snapshot.development || snapshot.storage?.development) return "unknown";
  if (snapshot.certificate?.valid === false) return "critical";
  if (snapshot.certificate?.renewalRequired === true) return "warning";
  return snapshot.certificate?.valid === true &&
    snapshot.certificate.renewalRequired === false
    ? "ok"
    : "unknown";
}

export function storageProtectionStatus(
  snapshot: SystemHealthSnapshot,
): HealthStatus {
  const storage = snapshot.storage;
  if (snapshot.development || storage?.development) return "unknown";
  if (
    storage?.verified === false ||
    storage?.warnings?.length ||
    storage?.bitlockerProtected === false ||
    storage?.physicalDevicesDistinct === false ||
    storage?.dataFileSystemACLs === false ||
    storage?.backupFileSystemACLs === false ||
    storage?.privateStateSeparate === false
  )
    return "warning";
  return storage?.verified === true &&
    storage.bitlockerProtected === true &&
    storage.physicalDevicesDistinct === true &&
    storage.dataFileSystemACLs === true &&
    storage.backupFileSystemACLs === true &&
    storage.privateStateSeparate === true
    ? "ok"
    : "unknown";
}

export function overallHealth(snapshot: SystemHealthSnapshot): HealthStatus {
  const volumes = snapshot.storage?.volumes;
  const statuses: HealthStatus[] = [
    snapshot.database?.status === "ok"
      ? "ok"
      : snapshot.database?.status === "unavailable"
        ? "critical"
        : "unknown",
    snapshot.database?.fileStatsAvailable === true ? "ok" : "unknown",
    backupStatus(snapshot),
    certificateStatus(snapshot),
    storageProtectionStatus(snapshot),
    volumeStatus(volumes?.find((volume) => volume.kind === "data")),
    volumeStatus(volumes?.find((volume) => volume.kind === "backup")),
  ];
  const remoteStatus = remoteTunnelStatus(snapshot);
  if (remoteStatus) statuses.push(remoteStatus);
  if (
    typeof snapshot.security?.remoteStaffEnabled !== "boolean" ||
    typeof snapshot.security?.remoteGuardianEnabled !== "boolean"
  )
    statuses.push("unknown");
  if (
    (snapshot.security?.remoteStaffEnabled &&
      snapshot.remoteStaffListenerConfigured === undefined) ||
    (snapshot.security?.remoteGuardianEnabled &&
      snapshot.remoteGuardianListenerConfigured === undefined)
  )
    statuses.push("unknown");
  if (
    (snapshot.security?.remoteStaffEnabled &&
      snapshot.remoteStaffListenerConfigured === false) ||
    (snapshot.security?.remoteGuardianEnabled &&
      snapshot.remoteGuardianListenerConfigured === false)
  )
    statuses.push("warning");
  return statuses.includes("critical")
    ? "critical"
    : statuses.includes("warning")
      ? "warning"
      : statuses.includes("unknown")
        ? "unknown"
        : "ok";
}

function remoteTunnelStatus(
  snapshot: SystemHealthSnapshot,
): HealthStatus | null {
  if (
    snapshot.security?.remoteStaffEnabled === false &&
    snapshot.security?.remoteGuardianEnabled === false
  )
    return null;
  if (
    snapshot.security?.remoteStaffEnabled !== true &&
    snapshot.security?.remoteGuardianEnabled !== true
  )
    return "unknown";
  const state = snapshot.tunnel?.state;
  if (state === "running") return "ok";
  if (
    state &&
    [
      "stopped",
      "not_installed",
      "unavailable",
      "unsupported",
      "starting",
      "stopping",
      "paused",
      "transitioning",
    ].includes(state)
  )
    return "warning";
  return "unknown";
}

export type HealthAlert = {
  id: string;
  status: Exclude<HealthStatus, "ok"> | "info";
  text: HealthText;
};
const protectionWarnings: Record<string, HealthText> = {
  disk_encryption_not_verified: [
    "لم يتم التحقق من تشفير أقراص البيانات والنسخ الاحتياطي.",
    "Disk encryption for data and backups is not verified.",
  ],
  local_database_access_not_isolated_by_filesystem: [
    "صلاحيات نظام الملفات لا تعزل الوصول إلى قاعدة البيانات.",
    "File system permissions do not isolate database access.",
  ],
  backup_repository_access_not_isolated_by_filesystem: [
    "صلاحيات نظام الملفات لا تعزل الوصول إلى النسخ الاحتياطية.",
    "File system permissions do not isolate backup access.",
  ],
  backup_may_share_primary_device: [
    "قد توجد البيانات والنسخ الاحتياطية على الجهاز نفسه؛ عطل واحد قد يؤثر عليهما.",
    "Data and backups may share a physical device; one device failure could affect both.",
  ],
};

export function healthAlerts(snapshot: SystemHealthSnapshot): HealthAlert[] {
  const alerts: HealthAlert[] = [];
  const add = (id: string, status: HealthAlert["status"], text: HealthText) =>
    alerts.push({ id, status, text });
  for (const kind of ["data", "backup"] as const) {
    const status = volumeStatus(
      snapshot.storage?.volumes?.find((volume) => volume.kind === kind),
    );
    if (status === "critical")
      add(
        kind,
        status,
        kind === "data"
          ? [
              "المساحة المتاحة لتخزين البيانات منخفضة بشكل حرج.",
              "Data storage is critically low on available space.",
            ]
          : [
              "المساحة المتاحة لتخزين النسخ الاحتياطية منخفضة بشكل حرج.",
              "Backup storage is critically low on available space.",
            ],
      );
    else if (status === "warning")
      add(
        kind,
        status,
        kind === "data"
          ? [
              "المساحة المتاحة لتخزين البيانات منخفضة؛ راجع سعة القرص.",
              "Data storage is low on available space; review disk capacity.",
            ]
          : [
              "المساحة المتاحة للنسخ الاحتياطية منخفضة؛ راجع سعة القرص.",
              "Backup storage is low on available space; review disk capacity.",
            ],
      );
  }
  if (snapshot.database?.status === "unavailable")
    add("database", "critical", [
      "تعذر الحصول على استجابة قاعدة البيانات؛ راجع حالة الخدمة.",
      "The database did not respond to the health check; review the service.",
    ]);
  if (snapshot.backup?.stale)
    add("backup-stale", "warning", [
      "آخر نسخة احتياطية ناجحة قديمة.",
      "The last successful backup is out of date.",
    ]);
  if (snapshot.backup?.error)
    add("backup-error", "warning", [
      "فشلت عملية نسخ احتياطي؛ راجع حالة النسخ الاحتياطية.",
      "A backup operation failed; review backup status.",
    ]);
  if (
    snapshot.backup?.ready === false ||
    snapshot.backup?.repositoryConfigured === false
  )
    add("backup-ready", "warning", [
      "النسخ الاحتياطي المحلي غير جاهز؛ راجع إعدادات وموقع الحفظ.",
      "Local backup is not ready; review its settings and storage location.",
    ]);
  if (snapshot.backup?.cloudError === "cloud_status_unavailable")
    add("cloud-unavailable", "warning", [
      "تعذر قراءة حالة النسخ السحابي في هذا الفحص؛ حالة التفعيل غير معروفة.",
      "Cloud backup status could not be read for this check; enablement is unknown.",
    ]);
  else if (snapshot.backup?.cloudError === "invalid_configuration")
    add("cloud-configuration", "warning", [
      "إعداد النسخ السحابي غير صالح؛ راجع إعداداته.",
      "Cloud backup configuration is invalid; review cloud backup settings.",
    ]);
  else if (snapshot.backup?.cloudEnabled === false)
    add("cloud-disabled", "info", [
      "النسخ السحابي معطل",
      "Cloud backup is disabled",
    ]);
  if (
    snapshot.backup?.cloudEnabled &&
    snapshot.backup.cloudError &&
    snapshot.backup.cloudError !== "invalid_configuration" &&
    snapshot.backup.cloudError !== "cloud_status_unavailable"
  )
    add("cloud-error", "warning", [
      "تعذر رفع نسخة احتياطية إلى السحابة.",
      "A cloud backup upload failed.",
    ]);
  if (snapshot.development || snapshot.storage?.development)
    add("development", "info", [
      "وضع التطوير: لم يتم التحقق من حماية التخزين وTLS للإنتاج.",
      "Development mode: production storage and TLS protection are not verified.",
    ]);
  else {
    if (snapshot.certificate?.valid === false)
      add("certificate-invalid", "critical", [
        "شهادة TLS غير صالحة أو غير متاحة؛ راجع إعداد الاتصال الآمن.",
        "The TLS certificate is invalid or unavailable; review secure connection settings.",
      ]);
    else if (snapshot.certificate?.renewalRequired)
      add("certificate-renewal", "warning", [
        "شهادة TLS تحتاج إلى تجديد.",
        "The TLS certificate needs renewal.",
      ]);
    if (snapshot.storage?.verified === false)
      add("storage-unverified", "warning", [
        "لم يتم التحقق من حماية التخزين؛ راجع إعداد الجهاز المحلي.",
        "Storage protection is not verified; review the local installation.",
      ]);
    const warnings = new Set(snapshot.storage?.warnings || []);
    if (snapshot.storage?.bitlockerProtected === false)
      warnings.add("disk_encryption_not_verified");
    if (snapshot.storage?.physicalDevicesDistinct === false)
      warnings.add("backup_may_share_primary_device");
    if (snapshot.storage?.dataFileSystemACLs === false)
      warnings.add("local_database_access_not_isolated_by_filesystem");
    if (snapshot.storage?.backupFileSystemACLs === false)
      warnings.add("backup_repository_access_not_isolated_by_filesystem");
    for (const warning of warnings)
      add(
        warning,
        "warning",
        protectionWarnings[warning] || [
          "فحوص إضافية لحماية التخزين تحتاج إلى مراجعة.",
          "Additional storage protection checks need review.",
        ],
      );
    if (snapshot.storage?.privateStateSeparate === false)
      add("private-state", "warning", [
        "مجلد الحالة الخاصة غير منفصل عن مجلد البيانات.",
        "The private state folder is not separate from the data folder.",
      ]);
  }
  if (
    (snapshot.security?.remoteStaffEnabled &&
      snapshot.remoteStaffListenerConfigured === false) ||
    (snapshot.security?.remoteGuardianEnabled &&
      snapshot.remoteGuardianListenerConfigured === false)
  )
    add("remote-listener", "warning", [
      "الوصول عن بُعد فعّال لكن مستمع الاتصال المطلوب غير مهيأ.",
      "Remote access is enabled but its required listener is not configured.",
    ]);
  if (remoteTunnelStatus(snapshot) === "warning")
    add("remote-tunnel", "warning", [
      "الوصول عن بُعد فعّال لكن خدمة النفق لا تعمل؛ راجع الخدمة المحلية.",
      "Remote access is enabled but the tunnel service is not running; review the local service.",
    ]);
  return alerts;
}
