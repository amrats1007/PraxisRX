import { useEffect, useState } from "react";
import { ActionButton } from "./action-button";
import { AdministrationSection } from "./administration-design";
import { api } from "./api";
import { notifyOperationError } from "./operation-errors";
import Modal from "./modal";
import { State, useApp, useResource } from "./ui";
import {
  WorkflowModeChoice,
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
  const [choice, setChoice] = useState<WorkflowModeValue>("separate");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (current?.mode) setChoice(current.mode);
  }, [current?.mode]);
  const blocked = current ? blockedAccounts(choice, current.accounts) : 0;
  const allowedLabel =
    choice === "combined"
      ? ar
        ? "مساحة العيادة"
        : "the Clinic Workspace"
      : ar
        ? "مساحة الطبيب أو مساحة الاستقبال"
        : "the Doctor or Reception Workspace";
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
        <AdministrationSection
          className="workflow-mode-settings"
          title={ar ? "طريقة عمل العيادة" : "Clinic Workflow Mode"}
          description={
            ar
              ? "تحدد مساحات العمل المتاحة للفريق ومن يمكنه الدخول إلى النظام."
              : "Decides the team's workspaces and who can sign in."
          }
        >
          <WorkflowModeChoice
            value={choice}
            onChange={setChoice}
            ar={ar}
            disabled={busy}
          />
          <ul
            className="workflow-mode-accounts"
            aria-label={ar ? "الحسابات الفعّالة" : "Active Accounts"}
          >
            <li>
              {ar
                ? "تدخل بمساحتي الطبيب والاستقبال: "
                : "Doctor or reception workspace: "}
              {current.accounts.separate}
            </li>
            <li>
              {ar ? "تدخل بمساحة العيادة: " : "Clinic workspace: "}
              {current.accounts.combined}
            </li>
            <li>
              {ar ? "مدير: " : "Administrator: "}
              {current.accounts.administrators}
            </li>
          </ul>
          {choice !== current.mode && (
            <p className="workflow-mode-warning" role="status">
              {ar
                ? `بعد التغيير يدخل النظام الحسابات التي يمنحها دورها ${allowedLabel}، والمدير. سيُمنع ${blocked} من الحسابات الحالية من الدخول وتُغلق جلساتها المفتوحة، دون حذف بياناتها.`
                : `After the change, accounts whose role grants ${allowedLabel} sign in, together with administrators. ${blocked} current accounts will be blocked and their open sessions closed; their data is kept.`}
            </p>
          )}
          <div className="workflow-mode-actions">
            <ActionButton
              action="save"
              type="button"
              disabled={!online || busy || choice === current.mode}
              onClick={() => setConfirming(true)}
            >
              {ar ? "حفظ" : "Save"}
            </ActionButton>
          </div>
        </AdministrationSection>
      )}
      {confirming && (
        <Modal
          id="workflow-mode-confirm"
          title={ar ? "تأكيد تغيير طريقة العمل" : "Confirm Workflow Change"}
          subtitle={
            ar
              ? `سيُمنع ${blocked} من الحسابات من الدخول حتى تعود طريقة العمل الخاصة بها.`
              : `${blocked} accounts will be blocked until their workflow mode returns.`
          }
          closeLabel={ar ? "إلغاء" : "Cancel"}
          onClose={() => !busy && setConfirming(false)}
          footer={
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
          }
        >
          <p>
            {ar
              ? "تُعاد تهيئة مساحات العمل بعد الحفظ."
              : "Workspaces reload after saving."}
          </p>
        </Modal>
      )}
    </State>
  );
}
