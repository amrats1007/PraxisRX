import { fieldPlaceholder } from "../shared/field-placeholder";
import { createContext, useContext, type ReactNode } from "react";
import type { Row } from "../shared/api";
import { resourceAccess } from "../access/permissions";
import { useApp, useResource } from "../shared/ui";
import {
  defaultRegistrationSources,
  registrationSourceName,
  registrationSourceOptions,
  type RegistrationSources,
} from "./registration-sources-model";

const SourceContext = createContext({
  value: defaultRegistrationSources(),
  ready: true,
  error: "",
  reload: () => {},
});
export function RegistrationSourcesProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { actor, receptionAccessPending } = useApp();
  const allowed =
    actor?.portal === "staff" &&
    [
      "patients.read",
      "appointments.manage",
      "visits.manage",
      "queue.read",
      "queue.manage",
      "visits.intake",
      "clinical.read",
      "reports.read",
      "settings.manage",
    ].some((permission) => resourceAccess(actor, permission));
  const resource = useResource<Row>(
    allowed && !receptionAccessPending ? "/staff/registration-sources" : null,
  );
  const value = (resource.data?.value ||
    defaultRegistrationSources()) as RegistrationSources;
  return (
    <SourceContext.Provider
      value={{
        value,
        ready:
          !allowed ||
          (!!resource.data?.value && !resource.loading && !resource.error),
        error: resource.error,
        reload: resource.reload,
      }}
    >
      {children}
    </SourceContext.Provider>
  );
}
export function useRegistrationSources() {
  const context = useContext(SourceContext),
    { lang } = useApp();
  return {
    ...context,
    label: (id: string) => registrationSourceName(context.value, id, lang),
    options: (current?: string) =>
      registrationSourceOptions(context.value, current),
  };
}
export function RegistrationSourceName({ value }: { value: string }) {
  return useRegistrationSources().label(value);
}
export function RegistrationSourceSelect({
  value,
  current,
  onChange,
  label,
  showPlaceholder = true,
  disabled = false,
}: {
  value: string;
  current?: string;
  onChange: (value: string) => void;
  label: string;
  showPlaceholder?: boolean;
  disabled?: boolean;
}) {
  const source = useRegistrationSources(),
    { lang } = useApp();
  return (
    <>
      <select
        aria-label={label}
        required
        value={value}
        disabled={disabled || !source.ready}
        onChange={(event) => onChange(event.target.value)}
      >
        {showPlaceholder && (
          <option value="" data-field-placeholder="true">
            {fieldPlaceholder(label, "select")}
          </option>
        )}
        {source.options(current).map((option) => (
          <option key={option.id} value={option.id}>
            {source.label(option.id)}
          </option>
        ))}
      </select>
      {source.error && (
        <small role="alert">
          {source.error}{" "}
          <button type="button" onClick={source.reload}>
            {lang === "ar" ? "إعادة المحاولة" : "Retry"}
          </button>
        </small>
      )}
    </>
  );
}
