import { useEffect, useState } from "react";
import { RefreshCw, ShieldAlert, ShieldCheck, UsersRound } from "lucide-react";
import { ActionButton } from "./action-button";
import { api } from "./api";
import { notifyOperationError } from "./operation-errors";
import Modal from "./modal";
import { Card, State, useApp, useResource } from "./ui";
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

// Accounts that cannot sign in under a mode; administrators always can.
export function blockedAccounts(
  mode: WorkflowModeValue,
  accounts: WorkflowModeState["accounts"],
) {
  return accounts.staff - accounts[mode];
}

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
  }, [current?.mode]);
  const choice = pendingChoice ?? current?.mode ?? "separate";
  const changed = current != null && choice !== current.mode;
  const blocked = current ? blockedAccounts(choice, current.accounts) : 0;
  const selectedTitle = workflowModeOptions(ar).find(
    ({ id }) => id === choice,
  )?.title;
  const accountCounts = [
    {
      id: "separate",
      label: ar
        ? "تدخل بمساحتي الطبيب والاستقبال"
        : "Doctor or reception workspace",
      count: current?.accounts.separate ?? 0,
    },
    {
      id: "combined",
      label: ar ? "تدخل بمساحة العيادة" : "Clinic workspace",
      count: current?.accounts.combined ?? 0,
    },
    {
      id: "administrators",
      label: ar ? "مدير" : "Administrator",
      count: current?.accounts.administrators ?? 0,
    },
  ];
  const allowedLabel =
    choice === "combined"
      ? ar
        ? "مساحة العيادة"
        : "the Clinic Workspace"
      : ar
        ? "مساحة الطبيب أو مساحة الاستقبال"
        : "the Doctor or Reception Workspace";
  const accessSummary = ar
    ? `بعد التغيير يدخل النظام الحسابات التي يمنحها دورها ${allowedLabel}، والمدير.`
    : `After the change, accounts whose role grants ${allowedLabel} sign in, together with administrators.`;
  const sessionSummary =
    blocked > 0
      ? ar
        ? `سيُمنع ${blocked} من الحسابات الحالية من الدخول، وتُغلق جلساتها المفتوحة مع الاحتفاظ ببياناتها.`
        : `${blocked} active accounts will lose access and their open sessions will close. Their data is kept.`
      : ar
        ? "لن تفقد أي حسابات فعّالة إمكانية الدخول."
        : "All currently active accounts retain access.";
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
              <div role="status">
                {changed && (
                  <div
                    className="workflow-mode-impact"
                    data-restricts-access={blocked > 0 || undefined}
                  >
                    {blocked > 0 && (
                      <ShieldAlert size={20} aria-hidden="true" />
                    )}
                    <div>
                      <strong>
                        {ar ? "أثر التغيير على الدخول" : "Impact on sign-in"}
                      </strong>
                      <p>
                        {accessSummary} {sessionSummary}
                      </p>
                    </div>
                  </div>
                )}
              </div>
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
      {confirming && (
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
          <div
            className="workflow-mode-impact"
            data-restricts-access={blocked > 0 || undefined}
          >
            {blocked > 0 ? (
              <ShieldAlert size={20} aria-hidden="true" />
            ) : (
              <ShieldCheck size={20} aria-hidden="true" />
            )}
            <div>
              <strong>
                {ar ? "أثر التغيير على الحسابات" : "Impact on accounts"}
              </strong>
              <p>{sessionSummary}</p>
            </div>
          </div>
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
