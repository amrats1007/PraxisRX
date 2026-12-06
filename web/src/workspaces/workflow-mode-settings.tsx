import { useEffect, useState } from "react";
import { RefreshCw, ShieldAlert, ShieldCheck, UsersRound } from "lucide-react";
import { ActionButton } from "../shared/action-button";
import { api } from "../shared/api";
import { notifyOperationError } from "../shared/operation-errors";
import Modal from "../shared/modal";
import { Card, State, useApp, useResource } from "../shared/ui";
import {
  WorkflowModeChoice,
  workflowModeOptions,
  type WorkflowModeValue,
} from "./workflow-mode-choice";

// Active staff accounts counted by the workflow modes they can sign in under.
// Administrators sign in under both and are counted apart.
type WorkflowModeState = {
  mode: WorkflowModeValue;
  accounts: {
    administrators: number;
    staff: number;
    separate: number;
    combined: number;
  };
};

/** Administration application for switching between the separate doctor and
 * reception workspaces and the combined clinic workspace. */
export function WorkflowModeSettings() {
  const { lang, online, notify } = useApp();
  const ar = lang === "ar";
  const resource = useResource<WorkflowModeState>("/staff/workflow-mode");
  const current = resource.data;
  const [pendingChoice, setChoice] = useState<WorkflowModeValue>();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setChoice(undefined);
    setConfirming(false);
  }, [current?.mode]);
  const choice = pendingChoice ?? current?.mode ?? "separate";
  const changed = current != null && choice !== current.mode;
  // Staff can sign in under at least one mode. Subtracting the eligible staff
  // in each mode counts the accounts exclusive to the other mode.
  const losingAccess = changed
    ? current.accounts.staff - current.accounts[choice]
    : 0;
  const regainingAccess = changed
    ? current.accounts.staff - current.accounts[current.mode]
    : 0;
  const selectedTitle = workflowModeOptions(ar).find(
    ({ id }) => id === choice,
  )?.title;
  const accountCounts = [
    {
      id: "separate",
      label: ar
        ? "إمكانية الدخول بوضع الطبيب والاستقبال"
        : "Can sign in under Doctor and Reception",
      count: current?.accounts.separate ?? 0,
    },
    {
      id: "combined",
      label: ar
        ? "إمكانية الدخول بوضع العيادة المدمجة"
        : "Can sign in under Combined Clinic",
      count: current?.accounts.combined ?? 0,
    },
    {
      id: "administrators",
      label: ar ? "مدير" : "Administrator",
      count: current?.accounts.administrators ?? 0,
    },
  ];
  const ImpactIcon = losingAccess > 0 ? ShieldAlert : ShieldCheck;
  const impact = (
    <div
      className="workflow-mode-impact"
      data-restricts-access={losingAccess > 0 || undefined}
    >
      <ImpactIcon size={20} aria-hidden="true" />
      <div>
        <strong>{ar ? "أثر التغيير على الدخول" : "Impact on sign-in"}</strong>
        {losingAccess > 0 && (
          <p>
            {ar
              ? `سيُمنع ${losingAccess} من الحسابات من الدخول، وتُغلق جلساتها المفتوحة مع الاحتفاظ ببياناتها.`
              : `${losingAccess} active ${losingAccess === 1 ? "account" : "accounts"} will lose access. Open sessions for these accounts will close and their data will be kept.`}
          </p>
        )}
        {regainingAccess > 0 && (
          <p>
            {ar
              ? `ستستعيد ${regainingAccess} من الحسابات إمكانية الدخول.`
              : `${regainingAccess} active ${regainingAccess === 1 ? "account" : "accounts"} will regain access.`}
          </p>
        )}
        {losingAccess === 0 && regainingAccess === 0 && (
          <p>
            {ar
              ? "تحتفظ الحسابات الفعّالة الحالية بإمكانية الدخول."
              : "All currently eligible accounts retain access."}
          </p>
        )}
      </div>
    </div>
  );
  const save = async () => {
    setBusy(true);
    try {
      await api("/staff/workflow-mode", "PUT", { mode: choice });
      notify(ar ? "تم تغيير طريقة العمل" : "Workflow mode changed");
      // Navigation, workspaces and open sessions all follow the mode.
      window.location.reload();
    } catch (e) {
      notifyOperationError(notify, e);
      setBusy(false);
      setConfirming(false);
    }
  };
  return (
    <State resource={resource}>
      {current && (
        <Card>
          <div className="workflow-mode-settings">
            <WorkflowModeChoice
              value={choice}
              onChange={setChoice}
              ar={ar}
              disabled={busy}
              currentMode={current.mode}
            />
            <section aria-labelledby="workflow-mode-accounts-heading">
              <h3
                id="workflow-mode-accounts-heading"
                className="workflow-mode-accounts-heading"
              >
                <UsersRound size={18} aria-hidden="true" />
                {ar ? "الحسابات الفعّالة" : "Active accounts"}
              </h3>
              <ul
                className="workflow-mode-accounts"
                aria-labelledby="workflow-mode-accounts-heading"
              >
                {accountCounts.map(({ id, label, count }) => (
                  <li key={id}>
                    <span>{label}</span>
                    <strong>{count}</strong>
                  </li>
                ))}
              </ul>
            </section>
            <div>
              <div role="status">{changed && impact}</div>
              <div className="workflow-mode-actions">
                <ActionButton
                  action="save"
                  type="button"
                  disabled={!online || busy || !changed}
                  onClick={() => setConfirming(true)}
                >
                  {ar ? "حفظ" : "Save"}
                </ActionButton>
              </div>
            </div>
          </div>
        </Card>
      )}
      {confirming && changed && (
        <Modal
          id="workflow-mode-confirm"
          className="workflow-mode-confirm"
          title={ar ? "تأكيد تغيير طريقة العمل" : "Confirm Workflow Change"}
          subtitle={
            ar
              ? `الانتقال إلى «${selectedTitle}»`
              : `Switch to ${selectedTitle}`
          }
          closeLabel={ar ? "إغلاق" : "Close"}
          onClose={() => !busy && setConfirming(false)}
          footer={
            <div className="workflow-mode-confirm-actions">
              <ActionButton
                action="cancel"
                type="button"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                {ar ? "إلغاء" : "Cancel"}
              </ActionButton>
              <ActionButton
                action="confirm"
                type="button"
                primary
                busy={busy}
                disabled={!online || busy}
                onClick={() => void save()}
              >
                {ar ? "تأكيد التغيير" : "Confirm Change"}
              </ActionButton>
            </div>
          }
        >
          {impact}
          <p className="workflow-mode-reload-note">
            <RefreshCw size={16} aria-hidden="true" />
            <span>
              {ar
                ? "تُعاد تهيئة مساحات العمل بعد الحفظ."
                : "Workspaces reload after saving."}
            </span>
          </p>
        </Modal>
      )}
    </State>
  );
}
