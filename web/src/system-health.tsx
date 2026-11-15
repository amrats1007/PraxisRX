import { useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  CircleHelp,
  Clock,
  Database,
  DatabaseBackup,
  HardDrive,
  Info,
  LockKeyhole,
  Network,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import {
  administrationApplication,
  administrationApplicationAllowed,
} from "./administration-model";
import { Card, Empty, useApp, useResource } from "./ui";
import { displayLocale } from "./i18n";
import { CertificateRenewal } from "./certificate-renewal";
import { OperationalHealth } from "./operational-health";
import {
  AdministrationStatus,
  AdministrationToolbar,
  useAdministrationDesign,
} from "./administration-design";
import {
  backupStatus,
  certificateStatus,
  formatBytes,
  healthAlerts,
  healthStatusText,
  overallHealth,
  storageProtectionStatus,
  validMetric,
  volumeMetrics,
  volumeStatus,
  type HealthStatus,
  type HealthText,
  type HealthCertificate,
  type SystemHealthSnapshot,
} from "./system-health-model";
import "./system-health.css";

export function SystemHealth() {
  const { actor, accessRevision } = useApp();
  if (
    !administrationApplicationAllowed(
      actor,
      administrationApplication("system-health")!,
    )
  )
    return <Empty context="settingsUnavailable" />;
  // Remount the read state whenever identity or access changes. A retained snapshot
  // must never cross an authorization boundary.
  return <HealthSnapshot key={`${actor?.id}:${accessRevision}`} />;
}

function Status({
  status,
  children,
}: {
  status: HealthStatus;
  children?: ReactNode;
}) {
  const { lang } = useApp();
  const administrationDesign = useAdministrationDesign();
  const Icon =
    status === "ok"
      ? CheckCircle2
      : status === "unknown"
        ? CircleHelp
        : AlertCircle;
  const content = (
    <>
      <Icon size={15} aria-hidden="true" />
      {children || healthStatusText[status][lang === "ar" ? 0 : 1]}
    </>
  );
  return administrationDesign ? (
    <AdministrationStatus
      tone={
        status === "ok"
          ? "success"
          : status === "warning"
            ? "warning"
            : status === "critical"
              ? "danger"
              : "neutral"
      }
    >
      {content}
    </AdministrationStatus>
  ) : (
    <span className={`health-status health-${status}`}>{content}</span>
  );
}

function Details({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="health-details">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            <bdi>{value}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function HealthSnapshot() {
  const { actor, lang, online, navigate } = useApp();
  const administrationDesign = useAdministrationDesign();
  const Toolbar = administrationDesign ? AdministrationToolbar : "div";
  const ar = lang === "ar",
    text = (value: HealthText) => value[ar ? 0 : 1];
  const unknown = text(["غير متاح", "Unavailable"]);
  const resource = useResource<SystemHealthSnapshot>("/staff/health");
  const [renewedCertificate, setRenewedCertificate] =
    useState<HealthCertificate | null>(null);
  const snapshot =
    resource.data && renewedCertificate
      ? {
          ...resource.data,
          certificate: { ...resource.data.certificate, ...renewedCertificate },
        }
      : resource.data;
  useEffect(() => {
    if (
      renewedCertificate &&
      resource.data &&
      !resource.fetching &&
      !resource.error
    )
      // Completion also calls reload in the same batch. fetching is fenced by
      // useResource's requestKey/reload generation, so an older in-flight read
      // cannot release this overlay. Any successful newer read is authoritative,
      // including a certificate another administrator renewed in the meantime.
      setRenewedCertificate(null);
  }, [resource.data, resource.fetching, resource.error, renewedCertificate]);
  const [automatic, setAutomatic] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  useEffect(() => {
    if (resource.data) setRefreshFailed(false);
  }, [resource.data]);
  useEffect(() => {
    if (resource.error) setRefreshFailed(true);
  }, [resource.error]);
  useEffect(() => {
    if (!automatic || !online || resource.fetching) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") resource.reload();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [automatic, online, resource.fetching]);

  const bytes = (value: unknown) =>
    formatBytes(value, displayLocale(lang)) ?? unknown;
  const number = (value: unknown, digits = 0) =>
    validMetric(value)
      ? new Intl.NumberFormat(displayLocale(lang), {
          maximumFractionDigits: digits,
        }).format(value)
      : unknown;
  const bool = (
    value: unknown,
    yes = text(["فعّال", "Enabled"]),
    no = text(["غير فعّال", "Disabled"]),
  ) => (value === true ? yes : value === false ? no : unknown);
  const time = (value?: string) =>
    value && Number.isFinite(Date.parse(value))
      ? new Intl.DateTimeFormat(displayLocale(lang), {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "Africa/Cairo",
        }).format(new Date(value))
      : unknown;
  const uptime = (seconds?: number) => {
    if (!validMetric(seconds)) return unknown;
    const minutes = Math.floor(seconds / 60),
      hours = Math.floor(minutes / 60),
      days = Math.floor(hours / 24);
    return days
      ? `${number(days)} ${text(["يوم", "d"])} ${number(hours % 24)} ${text(["ساعة", "h"])}`
      : hours
        ? `${number(hours)} ${text(["ساعة", "h"])} ${number(minutes % 60)} ${text(["دقيقة", "min"])}`
        : `${number(minutes)} ${text(["دقيقة", "min"])}`;
  };
  const shortcut = (id: string, label: HealthText) =>
    administrationApplicationAllowed(actor, administrationApplication(id)!) &&
    navigate ? (
      <button className="health-shortcut" onClick={() => navigate(id)}>
        {text(label)}
      </button>
    ) : null;
  const summaryStatus = snapshot ? overallHealth(snapshot) : "unknown";
  const summary: Record<HealthStatus, HealthText> = {
    ok: ["الفحوص المتاحة سليمة", "Available checks are healthy"],
    warning: ["توجد أمور تحتاج إلى متابعة", "Some checks need attention"],
    critical: ["يلزم التدخل العاجل", "Immediate attention required"],
    unknown: ["بعض الفحوص غير متاحة", "Some checks are unavailable"],
  };
  const stale = !!snapshot && refreshFailed;
  const development =
    snapshot?.development === true || snapshot?.storage?.development === true;
  const database = snapshot?.database,
    backup = snapshot?.backup,
    certificate = snapshot?.certificate,
    storage = snapshot?.storage,
    security = snapshot?.security;
  const dbStatus: HealthStatus =
    database?.status === "ok"
      ? "ok"
      : database?.status === "unavailable"
        ? "critical"
        : "unknown";
  const tunnelStates: Record<string, HealthText> = {
    running: ["الخدمة تعمل", "Service running"],
    stopped: ["متوقفة", "Stopped"],
    not_installed: ["غير مثبتة", "Not installed"],
    unavailable: ["غير متاحة", "Unavailable"],
    unsupported: ["غير مدعومة", "Unsupported"],
    starting: ["جارٍ التشغيل", "Starting"],
    stopping: ["جارٍ الإيقاف", "Stopping"],
    paused: ["معلّقة", "Paused"],
    transitioning: ["جارٍ تغيير الحالة", "Changing state"],
  };
  const volumeCard = (kind: "data" | "backup") => {
    const volume = storage?.volumes?.find((item) => item.kind === kind);
    const metrics = volumeMetrics(volume),
      status = volumeStatus(volume);
    const title =
      kind === "data"
        ? text(["تخزين البيانات", "Data storage"])
        : text(["تخزين النسخ الاحتياطية", "Backup storage"]);
    return (
      <Card
        className="health-volume"
        title={
          <>
            <HardDrive size={20} aria-hidden="true" />
            {title}
          </>
        }
        aside={<Status status={status} />}
      >
        <p className="health-path" dir="ltr">
          {volume?.path || unknown}
        </p>
        {metrics ? (
          <>
            <div className="health-capacity">
              <strong dir="ltr">{bytes(metrics.available)}</strong>
              <span>{text(["متاح للخدمة", "available to the service"])}</span>
            </div>
            <div
              className={`health-meter health-${status}`}
              role="meter"
              aria-label={`${title}: ${text(["المساحة المستخدمة", "used space"])}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Number(metrics.usedPercent.toFixed(1))}
              aria-valuetext={`${bytes(metrics.used)} / ${bytes(metrics.total)}`}
            >
              <span style={{ width: `${metrics.usedPercent}%` }} />
            </div>
            <div className="health-meter-caption">
              <span>
                {text(["مستخدم", "Used"])} <bdi>{bytes(metrics.used)}</bdi>
              </span>
              <span>
                {text(["الإجمالي", "Total"])} <bdi>{bytes(metrics.total)}</bdi>
              </span>
            </div>
          </>
        ) : (
          <p className="health-unavailable">
            <CircleHelp size={18} aria-hidden="true" />
            {text([
              "سعة القرص غير متاحة لهذا الموقع.",
              "Disk capacity is unavailable for this location.",
            ])}
          </p>
        )}
        <Details
          rows={[
            [
              text(["وحدة التخزين", "Volume"]),
              <bdi>{volume?.volume || unknown}</bdi>,
            ],
            [
              text(["نظام الملفات", "File system"]),
              (kind === "data"
                ? storage?.dataFileSystem
                : storage?.backupFileSystem) || unknown,
            ],
          ]}
        />
      </Card>
    );
  };

  return (
    <div
      className={`system-health${administrationDesign ? " administration-system-health" : ""}`}
    >
      <OperationalHealth
        readiness={snapshot?.operationalReadiness}
        incidents={snapshot?.incidents}
        status={snapshot?.incidentStatus}
        reload={resource.reload}
        stale={stale || !!resource.error}
      />
      <section
        className={`card health-summary health-${stale ? "warning" : summaryStatus}`}
      >
        <div className="health-summary-top">
          <div className="health-summary-title">
            <Activity size={28} aria-hidden="true" />
            <div>
              <p className="health-eyebrow">
                {text(["نظرة على النظام", "System overview"])}
              </p>
              <h2 aria-live="polite">
                {stale
                  ? text(["البيانات المعروضة قديمة", "Snapshot is out of date"])
                  : snapshot
                    ? text(summary[summaryStatus])
                    : text(["انتظار فحص النظام", "Waiting for system checks"])}
              </h2>
            </div>
          </div>
          <button
            className="health-refresh"
            onClick={resource.reload}
            disabled={!online || resource.fetching}
            aria-busy={resource.fetching}
          >
            <RefreshCw
              size={17}
              className={resource.fetching ? "health-refreshing" : ""}
              aria-hidden="true"
            />
            {resource.fetching
              ? text(["جارٍ التحديث", "Refreshing"])
              : text(["تحديث", "Refresh"])}
          </button>
        </div>
        <Toolbar className="health-freshness">
          <span>
            {text(["وقت فحص الخادم", "Server check time"])}:{" "}
            <time dateTime={snapshot?.checkedAt}>
              {time(snapshot?.checkedAt)}
            </time>
          </span>
          <label className="system-toggle">
            <input
              type="checkbox"
              checked={automatic}
              onChange={(event) => setAutomatic(event.target.checked)}
            />
            {text([
              "تحديث تلقائي كل ٦٠ ثانية",
              "Refresh automatically every 60 seconds",
            ])}
          </label>
        </Toolbar>
        {!online && (
          <p className="health-inline-note">
            {text([
              "الجهاز غير متصل؛ التحديث متوقف مؤقتاً.",
              "You are offline; refresh is paused.",
            ])}
          </p>
        )}
        {snapshot && (
          <div className="health-summary-metrics">
            <div>
              <Clock size={18} aria-hidden="true" />
              <span>{text(["مدة تشغيل الخادم", "Server uptime"])}</span>
              <strong>{uptime(snapshot.uptimeSeconds)}</strong>
            </div>
            <div>
              <Network size={18} aria-hidden="true" />
              <span>
                {text(["اتصالات التحديث المباشر", "Live update connections"])}
              </span>
              <strong>{number(snapshot.sessionsConnected)}</strong>
            </div>
            <div>
              <DatabaseBackup size={18} aria-hidden="true" />
              <span>{text(["آخر نسخة ناجحة", "Last successful backup"])}</span>
              <strong>{time(backup?.lastSuccess)}</strong>
            </div>
          </div>
        )}
      </section>

      {stale && (
        <div className="health-alert health-warning" role="alert">
          <AlertCircle size={20} aria-hidden="true" />
          <p>
            {text([
              "فشل التحديث. تُعرض آخر بيانات ناجحة وقد تكون قديمة.",
              "Refresh failed. Showing the last successful snapshot; values may be out of date.",
            ])}
          </p>
        </div>
      )}
      {!snapshot && resource.error && (
        <div className="health-alert health-warning" role="alert">
          <AlertCircle size={20} aria-hidden="true" />
          <p>
            {text([
              "تعذر قراءة حالة النظام. أعد المحاولة باستخدام زر التحديث.",
              "System health could not be read. Use Refresh to try again.",
            ])}
          </p>
        </div>
      )}

      {snapshot && (
        <>
          <div
            className="health-alerts"
            aria-label={text([
              "تنبيهات وملاحظات النظام",
              "System alerts and information",
            ])}
          >
            {healthAlerts(snapshot).map((alert) => (
              <div
                key={alert.id}
                className={`health-alert health-${alert.status}`}
              >
                <span aria-hidden="true">
                  {alert.status === "info" ? (
                    <Info size={18} />
                  ) : (
                    <AlertCircle size={18} />
                  )}
                </span>
                <p>{text(alert.text)}</p>
              </div>
            ))}
          </div>
          <div className="health-grid">
            {volumeCard("data")}
            {volumeCard("backup")}
          </div>
          <p className="health-inline-note health-capacity-note">
            {text([
              "السعة تخص وحدة التخزين كاملة؛ قد يشترك الموقعان في الوحدة نفسها. التحذير عند أقل من ٥ GiB أو ١٠٪، والحالة الحرجة عند أقل من ١ GiB أو ٥٪ متاح.",
              "Capacity covers the whole volume; both locations may share a volume. Warning below 5 GiB or 10% available; critical below 1 GiB or 5%.",
            ])}
          </p>
          <div className="health-grid health-sections">
            <Card title={text(["الموارد والانتظار", "Resources and waits"])}>
              <Details
                rows={[
                  [
                    text(["ذاكرة العملية المقيمة", "Process working set"]),
                    bytes(snapshot.resources?.process?.workingSetBytes),
                  ],
                  [
                    text(["الذاكرة الخاصة المحجوزة", "Process private commit"]),
                    bytes(snapshot.resources?.process?.privateCommitBytes),
                  ],
                  [
                    text(["ذاكرة Go المستخدمة", "Go heap allocated"]),
                    bytes(snapshot.resources?.heapAllocatedBytes),
                  ],
                  [
                    text(["مهام Go المتزامنة", "Goroutines"]),
                    number(snapshot.resources?.goroutines),
                  ],
                  [
                    text([
                      "وقت المعالج التراكمي بالثواني",
                      "Cumulative CPU seconds",
                    ]),
                    number(snapshot.resources?.process?.cpuTotalSeconds, 3),
                  ],
                  [
                    text([
                      "اتصالات قاعدة البيانات المستخدمة",
                      "Database connections in use",
                    ]),
                    number(snapshot.resources?.databasePool?.inUse),
                  ],
                  [
                    text([
                      "اتصالات قاعدة البيانات المفتوحة",
                      "Database connections open",
                    ]),
                    number(snapshot.resources?.databasePool?.open),
                  ],
                  [
                    text([
                      "عدد مرات انتظار اتصال (تراكمي)",
                      "Connection waits (cumulative)",
                    ]),
                    number(snapshot.resources?.databasePool?.waitCount),
                  ],
                  [
                    text([
                      "وقت انتظار الاتصالات بالثواني (تراكمي)",
                      "Connection wait seconds (cumulative)",
                    ]),
                    number(
                      snapshot.resources?.databasePool?.waitTotalSeconds,
                      3,
                    ),
                  ],
                  [
                    text([
                      "توقفات GC بالثواني (تراكمي)",
                      "GC pause seconds (cumulative)",
                    ]),
                    number(snapshot.resources?.gcPauseTotalSeconds, 6),
                  ],
                ]}
              />
            </Card>
            <Card
              title={
                <>
                  <Database size={20} aria-hidden="true" />
                  {text(["قاعدة البيانات", "Database"])}
                </>
              }
              aside={
                <Status status={dbStatus}>
                  {database?.status === "ok"
                    ? text(["تستجيب", "Responding"])
                    : undefined}
                </Status>
              }
            >
              <Details
                rows={[
                  [text(["المحرك", "Runtime"]), database?.runtime || unknown],
                  [
                    text(["متانة الكتابة", "Write durability"]),
                    database?.synchronous === 2
                      ? "FULL"
                      : number(database?.synchronous),
                  ],
                  [
                    text(["المفاتيح الخارجية", "Foreign keys"]),
                    bool(database?.foreignKeys),
                  ],
                  [
                    text([
                      "مهلة SQLite بالمللي ثانية",
                      "SQLite busy timeout (ms)",
                    ]),
                    number(database?.busyTimeoutMilliseconds),
                  ],
                  [
                    text([
                      "صفحات Checkpoint التلقائي",
                      "Automatic checkpoint pages",
                    ]),
                    number(database?.autoCheckpointPages),
                  ],
                  [
                    text(["منتظرو الكتابة", "Queued writers"]),
                    number(database?.writer?.waiting),
                  ],
                  [
                    text([
                      "انتظار الكتابة بالثواني (تراكمي)",
                      "Writer wait seconds (cumulative)",
                    ]),
                    number(database?.writer?.waitTotalSeconds, 3),
                  ],
                  [
                    text([
                      "إطارات WAL المتبقية عند آخر فحص",
                      "WAL frames pending at last checkpoint",
                    ]),
                    number(database?.checkpoint?.lastCheckpoint?.pendingFrames),
                  ],
                  [
                    text(["آخر PASSIVE Checkpoint", "Last PASSIVE checkpoint"]),
                    time(database?.checkpoint?.lastCheckpoint?.checkedAt),
                  ],
                  [
                    text(["نمط التسجيل", "Journal mode"]),
                    database?.mode || unknown,
                  ],
                  [
                    text(["الحجم المنطقي", "Logical size"]),
                    bytes(database?.logicalSizeBytes),
                  ],
                  [
                    text(["ملف قاعدة البيانات", "Database file"]),
                    bytes(database?.sizeBytes),
                  ],
                  [
                    text(["سجل الكتابة WAL", "Write-ahead log (WAL)"]),
                    bytes(database?.walBytes),
                  ],
                  [
                    text(["الذاكرة المشتركة", "Shared memory file"]),
                    bytes(database?.sharedMemoryBytes),
                  ],
                  [
                    text(["صفحات قاعدة البيانات", "Database pages"]),
                    number(database?.pageCount),
                  ],
                  [
                    text(["حجم الصفحة", "Page size"]),
                    bytes(database?.pageSize),
                  ],
                  [
                    text(["صفحات قابلة لإعادة الاستخدام", "Reusable pages"]),
                    number(database?.freePages),
                  ],
                  [
                    text([
                      "مساحة داخلية قابلة لإعادة الاستخدام",
                      "Reusable internal space",
                    ]),
                    bytes(database?.freeBytes),
                  ],
                ]}
              />
              {database?.fileStatsAvailable === false && (
                <p className="health-inline-note">
                  {text([
                    "أحجام ملفات قاعدة البيانات غير متاحة لهذا الفحص.",
                    "Database file sizes are unavailable for this check.",
                  ])}
                </p>
              )}
              <p className="health-inline-note">
                {text([
                  "استجابة قاعدة البيانات لا تعني فحص سلامة محتواها.",
                  "Database responsiveness does not confirm data integrity.",
                ])}
              </p>
              <p className="health-inline-note">
                {text([
                  "المساحة الداخلية القابلة لإعادة الاستخدام ليست مساحة قرص حرة.",
                  "Reusable internal space is not free disk space.",
                ])}
              </p>
            </Card>
            <Card
              title={
                <>
                  <DatabaseBackup size={20} aria-hidden="true" />
                  {text(["النسخ الاحتياطي", "Backups"])}
                </>
              }
              aside={<Status status={backupStatus(snapshot)} />}
            >
              <Details
                rows={[
                  [
                    text(["جاهزية النسخ المحلي", "Local backup readiness"]),
                    bool(
                      backup?.ready,
                      text(["جاهز", "Ready"]),
                      text(["غير جاهز", "Not ready"]),
                    ),
                  ],
                  [
                    text(["مستودع النسخ", "Backup repository"]),
                    bool(
                      backup?.repositoryConfigured,
                      text(["مهيأ", "Configured"]),
                      text(["غير مهيأ", "Not configured"]),
                    ),
                  ],
                  [
                    text(["آخر نجاح محلي", "Last local success"]),
                    time(backup?.lastSuccess),
                  ],
                  [
                    text(["حداثة النسخة", "Backup freshness"]),
                    bool(
                      backup?.stale,
                      text(["قديمة", "Out of date"]),
                      text(["حديثة", "Current"]),
                    ),
                  ],
                  [
                    text(["النسخ السحابي", "Cloud backup"]),
                    bool(backup?.cloudEnabled),
                  ],
                  [
                    text(["آخر نجاح سحابي", "Last cloud success"]),
                    backup?.cloudEnabled === false
                      ? text(["غير فعّال", "Not enabled"])
                      : time(backup?.lastCloudSuccess),
                  ],
                ]}
              />
              {shortcut("backups-local", [
                "إعدادات النسخ الاحتياطي",
                "Backup settings",
              ])}
            </Card>
            <Card
              title={
                <>
                  <LockKeyhole size={20} aria-hidden="true" />
                  {text(["شهادة الاتصال الآمن", "TLS certificate"])}
                </>
              }
              aside={
                <Status status={certificateStatus(snapshot)}>
                  {development
                    ? text(["شهادة تطوير", "Development certificate"])
                    : undefined}
                </Status>
              }
            >
              <Details
                rows={[
                  [
                    text(["صلاحية الشهادة", "Certificate validity"]),
                    bool(
                      certificate?.valid,
                      text(["صالحة زمنياً", "Within validity period"]),
                      text([
                        "غير صالحة أو غير متاحة",
                        "Invalid or unavailable",
                      ]),
                    ),
                  ],
                  [
                    text(["تاريخ الانتهاء", "Expires at"]),
                    time(certificate?.notAfter),
                  ],
                  [
                    text(["الأيام المتبقية", "Days remaining"]),
                    typeof certificate?.daysRemaining === "number" &&
                    Number.isFinite(certificate.daysRemaining)
                      ? new Intl.NumberFormat(displayLocale(lang)).format(
                          certificate.daysRemaining,
                        )
                      : unknown,
                  ],
                  [
                    text(["التجديد مطلوب", "Renewal required"]),
                    bool(
                      certificate?.renewalRequired,
                      text(["نعم", "Yes"]),
                      text(["لا", "No"]),
                    ),
                  ],
                ]}
              />
              <p className="health-inline-note">
                {text([
                  "صلاحية الشهادة زمنياً لا تثبت ثقة أجهزة العيادة بها أو إمكانية الاتصال الخارجي.",
                  "The validity period does not confirm clinic devices trust the certificate or that external connections work.",
                ])}
              </p>
              <CertificateRenewal
                certificate={certificate}
                refreshing={resource.fetching}
                onRefresh={resource.reload}
                onCompleted={(completed) => {
                  setRenewedCertificate(completed);
                  resource.reload();
                }}
              />
            </Card>
            <Card
              title={
                <>
                  <Network size={20} aria-hidden="true" />
                  {text(["النظام والاتصال", "System & connectivity"])}
                </>
              }
            >
              <Details
                rows={[
                  [
                    text(["إصدار الخادم", "Server version"]),
                    snapshot.version || unknown,
                  ],
                  [
                    text(["بيئة التشغيل", "Environment"]),
                    snapshot.development === true
                      ? text(["تطوير", "Development"])
                      : snapshot.development === false
                        ? text(["إنتاج", "Production"])
                        : unknown,
                  ],
                  [
                    text(["بدء تشغيل الخادم", "Server started at"]),
                    time(snapshot.startedAt),
                  ],
                  [
                    text(["مستمع الشبكة المحلية", "LAN listener"]),
                    <bdi>{snapshot.lanListener || unknown}</bdi>,
                  ],
                  [
                    text(["وصول الفريق عن بُعد", "Remote staff access"]),
                    bool(security?.remoteStaffEnabled),
                  ],
                  [
                    text(["مستمع الفريق عن بُعد", "Remote staff listener"]),
                    bool(
                      snapshot.remoteStaffListenerConfigured,
                      text(["مهيأ", "Configured"]),
                      text(["غير مهيأ", "Not configured"]),
                    ),
                  ],
                  [
                    text(["بوابة أولياء الأمور", "Guardian portal"]),
                    bool(security?.guardianPortalEnabled),
                  ],
                  [
                    text([
                      "وصول أولياء الأمور عن بُعد",
                      "Remote guardian access",
                    ]),
                    bool(security?.remoteGuardianEnabled),
                  ],
                  [
                    text([
                      "مستمع أولياء الأمور عن بُعد",
                      "Remote guardian listener",
                    ]),
                    bool(
                      snapshot.remoteGuardianListenerConfigured,
                      text(["مهيأ", "Configured"]),
                      text(["غير مهيأ", "Not configured"]),
                    ),
                  ],
                  [
                    text(["جلسة الفريق (دقائق)", "Staff session (minutes)"]),
                    number(security?.sessionMinutes),
                  ],
                  [
                    text([
                      "جلسة ولي الأمر (دقائق)",
                      "Guardian session (minutes)",
                    ]),
                    number(security?.guardianSessionMinutes),
                  ],
                  [
                    text(["خدمة النفق", "Tunnel service"]),
                    text(
                      tunnelStates[snapshot.tunnel?.state || ""] || [
                        "غير متاح",
                        "Unavailable",
                      ],
                    ),
                  ],
                ]}
              />
              <p className="health-inline-note">
                {snapshot.tunnel?.state === "running" &&
                snapshot.tunnel.connectionVerified !== true
                  ? text([
                      "الخدمة تعمل؛ لم يتم التحقق من الاتصال الخارجي.",
                      "Service running; external connectivity is unverified.",
                    ])
                  : text([
                      "حالة الخدمة لا تثبت إمكانية الاتصال الخارجي.",
                      "Service status does not confirm external connectivity.",
                    ])}
              </p>
              {shortcut("security", ["إعدادات الأمان", "Security settings"])}
            </Card>
          </div>
          <Card
            className="health-protection"
            title={
              <>
                <ShieldCheck size={20} aria-hidden="true" />
                {text(["حماية التخزين", "Storage protection"])}
              </>
            }
            aside={
              <Status status={storageProtectionStatus(snapshot)}>
                {development
                  ? text([
                      "لم يُتحقق في وضع التطوير",
                      "Unverified in development",
                    ])
                  : undefined}
              </Status>
            }
          >
            <Details
              rows={[
                [
                  text([
                    "التحقق من إعداد التخزين",
                    "Storage configuration verification",
                  ]),
                  development
                    ? text(["غير متحقق للإنتاج", "Unverified for production"])
                    : bool(
                        storage?.verified,
                        text([
                          "تم التحقق من الإعداد",
                          "Configuration verified",
                        ]),
                        text(["غير متحقق", "Unverified"]),
                      ),
                ],
                [
                  text([
                    "حماية BitLocker للقرصين",
                    "BitLocker protection on both disks",
                  ]),
                  development
                    ? unknown
                    : bool(
                        storage?.bitlockerProtected,
                        text(["متحققة", "Verified"]),
                        text(["غير محمي", "Not protected"]),
                      ),
                ],
                [
                  text(["BitLocker مطلوب", "BitLocker required"]),
                  bool(
                    storage?.requireBitLocker,
                    text(["نعم", "Yes"]),
                    text(["لا", "No"]),
                  ),
                ],
                [
                  text([
                    "البيانات والنسخ على جهازين مستقلين",
                    "Data and backups on separate physical devices",
                  ]),
                  development
                    ? unknown
                    : bool(
                        storage?.physicalDevicesDistinct,
                        text(["تم التحقق", "Verified"]),
                        text(["الجهاز نفسه", "Same device"]),
                      ),
                ],
                [
                  text([
                    "صلاحيات ملفات البيانات",
                    "Data file system access controls",
                  ]),
                  development
                    ? unknown
                    : bool(
                        storage?.dataFileSystemACLs,
                        text(["مدعومة", "Supported"]),
                        text(["غير مدعومة", "Unsupported"]),
                      ),
                ],
                [
                  text([
                    "صلاحيات ملفات النسخ الاحتياطية",
                    "Backup file system access controls",
                  ]),
                  development
                    ? unknown
                    : bool(
                        storage?.backupFileSystemACLs,
                        text(["مدعومة", "Supported"]),
                        text(["غير مدعومة", "Unsupported"]),
                      ),
                ],
                [
                  text([
                    "مجلد الحالة الخاصة منفصل",
                    "Private state folder is separate",
                  ]),
                  bool(
                    storage?.privateStateSeparate,
                    text(["نعم", "Yes"]),
                    text(["لا", "No"]),
                  ),
                ],
              ]}
            />
          </Card>
        </>
      )}
    </div>
  );
}
