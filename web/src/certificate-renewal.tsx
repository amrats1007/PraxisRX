import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { api, ApiError } from "./api";
import { displayLocale } from "./i18n";
import Modal from "./modal";
import { useApp } from "./ui";
import type { HealthCertificate, HealthText } from "./system-health-model";
import "./certificate-renewal.css";

const validRevision = (value?: string) =>
  !!value && /^[a-f0-9]{64}$/.test(value);

export function CertificateRenewal({
  certificate,
  refreshing,
  onRefresh,
  onCompleted,
}: {
  certificate?: HealthCertificate;
  refreshing: boolean;
  onRefresh: () => void;
  onCompleted: (certificate: HealthCertificate) => void;
}) {
  const { lang, online, notify } = useApp();
  const ar = lang === "ar";
  const text = (value: HealthText) => value[ar ? 0 : 1];
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState<HealthCertificate | null>(null);
  const inFlight = useRef(false);
  const command = useRef<{ revision: string; key: string } | null>(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const date = (value?: string) =>
    value && Number.isFinite(Date.parse(value))
      ? new Intl.DateTimeFormat(displayLocale(lang), {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "Africa/Cairo",
        }).format(new Date(value))
      : text(["غير متاح", "Unavailable"]);
  const allowed = certificate?.renewalAllowed === true;
  const currentRevision = certificate?.revision;
  const changed = !!confirmation && confirmation !== currentRevision;
  const requiresReview = error === "certificate_changed" || changed;
  const disabled = !online || !validRevision(currentRevision) || pending;
  const errorText = (code: string) => {
    switch (code) {
      case "certificate_changed":
        return text([
          "تغيّرت الشهادة. حدّث الحالة، ثم أغلق هذه النافذة وراجع الشهادة الحالية وأكّد التجديد من جديد.",
          "The certificate has changed. Refresh status, then close this dialog, review the current certificate and confirm renewal again.",
        ]);
      case "certificate_renewal_unavailable":
        return text([
          "التجديد غير متاح على هذا الخادم. راجع مسؤول خادم العيادة لاستخدام أدوات صيانة الشهادة.",
          "Renewal is unavailable on this server. Ask the clinic server administrator to use the certificate maintenance tools.",
        ]);
      case "certificate_authority_invalid":
        return text([
          "جهة إصدار شهادة العيادة غير متاحة أو انتهت صلاحيتها. اطلب من مسؤول الخادم إصلاح إعداد الشهادة.",
          "The clinic certificate authority is unavailable or expired. Ask the server administrator to repair the certificate setup.",
        ]);
      case "forbidden":
      case "unauthorized":
        return text([
          "لم يعد لديك إذن التجديد. أغلق النافذة وأعد فتح حالة النظام بعد مراجعة صلاحياتك.",
          "Your renewal access has changed. Close this dialog and reopen System health after checking your permissions.",
        ]);
      case "application_closed":
      case "data_closed":
        return text([
          "حالة النظام مقفلة للتعديل. اطلب من المسؤول فتحها قبل إعادة المحاولة.",
          "System health is locked for changes. Ask an administrator to reopen it before retrying.",
        ]);
      case "disconnected":
      case "invalid_response":
        return text([
          "تعذر تأكيد نتيجة التجديد. بعد عودة الاتصال، حدّث الحالة قبل إعادة المحاولة؛ قد يكون الطلب قد اكتمل.",
          "The renewal outcome could not be confirmed. After reconnecting, refresh status before retrying; the request may have completed.",
        ]);
      default:
        return text([
          "تعذر تجديد الشهادة. أعد المحاولة، وإذا استمرت المشكلة فراجع مسؤول خادم العيادة.",
          "Could not renew the certificate. Try again; if the problem continues, contact the clinic server administrator.",
        ]);
    }
  };
  const close = () => {
    if (!inFlight.current) setConfirmation(null);
  };
  const open = () => {
    if (disabled || !allowed || !currentRevision) return;
    setError("");
    setConfirmation(currentRevision);
  };
  const renew = async () => {
    if (
      inFlight.current ||
      disabled ||
      !navigator.onLine ||
      !allowed ||
      !confirmation ||
      requiresReview
    )
      return;
    // Retain the same key across retries, including an unconfirmed network result.
    if (command.current?.revision !== confirmation)
      command.current = { revision: confirmation, key: crypto.randomUUID() };
    inFlight.current = true;
    setPending(true);
    setError("");
    let result: HealthCertificate;
    try {
      result = await api<HealthCertificate>(
        "/staff/health/certificate/renew",
        "POST",
        { expectedRevision: confirmation },
        { "Idempotency-Key": command.current.key },
      );
      if (
        !validRevision(result?.revision) ||
        !result?.notAfter ||
        !Number.isFinite(Date.parse(result.notAfter))
      )
        throw new ApiError("invalid_response", "");
    } catch (failure) {
      if (active.current)
        setError(
          failure instanceof ApiError
            ? failure.code
            : "certificate_renewal_failed",
        );
      return;
    } finally {
      inFlight.current = false;
      if (active.current) setPending(false);
    }
    if (!active.current) return;
    // The command is complete. A later status-read failure cannot undo this result.
    setCompleted(result);
    setConfirmation(null);
    notify(
      `${text(["تم تجديد الشهادة. تنتهي في", "Certificate renewed. Expires at"])} ${date(result.notAfter)}`,
    );
    onCompleted(result);
  };

  return (
    <div className="certificate-renewal">
      {allowed && (
        <button
          type="button"
          className="health-shortcut certificate-renewal-trigger"
          onClick={(event) => {
            // Safari does not focus buttons on pointer activation. Give the
            // shared Modal a concrete trigger to restore when it closes.
            event.currentTarget.focus({ preventScroll: true });
            open();
          }}
          disabled={disabled}
        >
          <RefreshCw size={16} aria-hidden="true" />
          {text(["تجديد الشهادة", "Renew certificate"])}
        </button>
      )}
      {allowed && !validRevision(currentRevision) && (
        <p className="health-inline-note">
          {text([
            "حدّث حالة النظام لقراءة الشهادة الحالية قبل التجديد.",
            "Refresh System health to read the current certificate before renewing.",
          ])}
        </p>
      )}
      {completed && (
        <div className="certificate-renewal-result" role="status">
          <CheckCircle2 size={18} aria-hidden="true" />
          <p>
            <strong>{text(["تم تجديد الشهادة", "Certificate renewed"])}</strong>
            <span>
              {text(["تاريخ الانتهاء", "Expires at"])}:{" "}
              <time dateTime={completed.notAfter}>
                {date(completed.notAfter)}
              </time>
            </span>
          </p>
        </div>
      )}
      {allowed && confirmation && (
        <Modal
          title={text(["تجديد شهادة الاتصال الآمن", "Renew TLS certificate"])}
          closeLabel={text(["إغلاق", "Close"])}
          onClose={close}
          className="certificate-renewal-dialog"
          footer={
            <div className="certificate-renewal-footer">
              <button type="button" onClick={close} disabled={pending}>
                {text(["إلغاء", "Cancel"])}
              </button>
              {!!error && (
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={!online || pending || refreshing}
                >
                  {text(["تحديث الحالة", "Refresh status"])}
                </button>
              )}
              <button
                type="button"
                className="primary"
                onClick={renew}
                disabled={disabled || requiresReview}
                aria-busy={pending}
              >
                {pending && (
                  <RefreshCw
                    size={16}
                    className="health-refreshing"
                    aria-hidden="true"
                  />
                )}
                {pending
                  ? text(["جارٍ تجديد الشهادة", "Renewing certificate"])
                  : error
                    ? text(["إعادة المحاولة", "Try again"])
                    : text(["تأكيد التجديد", "Confirm renewal"])}
              </button>
            </div>
          }
        >
          <div className="certificate-renewal-assurance">
            <ShieldCheck size={24} aria-hidden="true" />
            <p>
              {text([
                "ستظل ثقة أجهزة العيادة الحالية محفوظة. لا تحتاج الأجهزة إلى إعادة الإعداد.",
                "Existing clinic device trust is preserved. Devices do not need to be set up again.",
              ])}
            </p>
          </div>
          <p>
            {text([
              "يحدّث الخادم الشهادة المستخدمة لاتصالات العيادة الآمنة. راجع تاريخ الانتهاء الحالي قبل التأكيد.",
              "The server updates the certificate used for secure clinic connections. Review the current expiry before confirming.",
            ])}
          </p>
          <dl className="certificate-renewal-expiry">
            <dt>{text(["تاريخ الانتهاء الحالي", "Current expiry"])}</dt>
            <dd>
              <time dateTime={certificate?.notAfter}>
                {date(certificate?.notAfter)}
              </time>
            </dd>
          </dl>
          {!online && (
            <p className="certificate-renewal-offline" role="status">
              {text([
                "الجهاز غير متصل. اتصل بالخادم قبل تأكيد التجديد.",
                "You are offline. Reconnect to the server before confirming renewal.",
              ])}
            </p>
          )}
          {(error || changed) && (
            <div className="certificate-renewal-error" role="alert">
              <AlertCircle size={18} aria-hidden="true" />
              <p>{errorText(requiresReview ? "certificate_changed" : error)}</p>
            </div>
          )}
          {pending && (
            <p role="status">
              {text([
                "جارٍ انتظار نتيجة التجديد من الخادم. اترك هذه النافذة مفتوحة.",
                "Waiting for the server to complete renewal. Keep this dialog open.",
              ])}
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
