import { createContext, useContext, type ReactNode } from "react";
import type { Row } from "../shared/api";
import { resourceAccess } from "../access/permissions";
import { useApp, useResource } from "../shared/ui";
import {
  defaultPaymentMethods,
  type PaymentMethods,
} from "./payment-methods-model";

const PaymentMethodsContext = createContext({
  catalog: defaultPaymentMethods(),
  value: defaultPaymentMethods(),
  version: 0,
  loading: false,
  ready: true,
  error: "",
  reload: () => {},
});

export function PaymentMethodsProvider({ children }: { children: ReactNode }) {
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
    allowed && !receptionAccessPending ? "/staff/payment-methods" : null,
  );
  const catalog = (resource.data?.value ||
    defaultPaymentMethods()) as PaymentMethods;
  const ready =
    !allowed ||
    (!!resource.data?.value && !resource.loading && !resource.error);
  return (
    <PaymentMethodsContext.Provider
      value={{
        catalog,
        value: catalog,
        version: resource.data?.version || 0,
        loading: !!allowed && (!ready || resource.fetching),
        ready,
        error: resource.error,
        reload: resource.reload,
      }}
    >
      {children}
    </PaymentMethodsContext.Provider>
  );
}

export function usePaymentMethods() {
  return useContext(PaymentMethodsContext);
}
