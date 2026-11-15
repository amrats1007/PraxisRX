export type Reachability = "unknown" | "reachable" | "unreachable";
export type ConnectivityStatus = {
  browserOnline: boolean;
  server: Reachability;
  wan: Reachability;
  serverObservedAt: number | null;
  wanObservedAt: number | null;
};
export type ConnectivityObservation =
  | { type: "browser-link"; online: boolean }
  | { type: "server" | "wan"; status: Reachability; observedAt: number };

// navigator.onLine is a browser hint, not a probe of the clinic or the WAN.
export function initialConnectivityStatus(
  browserOnline: boolean,
): ConnectivityStatus {
  return {
    browserOnline,
    server: "unknown",
    wan: "unknown",
    serverObservedAt: null,
    wanObservedAt: null,
  };
}

export function updateConnectivityStatus(
  current: ConnectivityStatus,
  observation: ConnectivityObservation,
): ConnectivityStatus {
  if (observation.type === "browser-link")
    return { ...current, browserOnline: observation.online };
  if (!Number.isFinite(observation.observedAt)) return current;
  const stamp =
    observation.type === "server"
      ? current.serverObservedAt
      : current.wanObservedAt;
  if (stamp !== null && observation.observedAt < stamp) return current;
  return observation.type === "server"
    ? {
        ...current,
        server: observation.status,
        serverObservedAt: observation.observedAt,
      }
    : {
        ...current,
        wan: observation.status,
        wanObservedAt: observation.observedAt,
      };
}

export function connectivityPresentation(
  state: ConnectivityStatus,
  lang: "ar" | "en",
) {
  const ar = lang === "ar";
  const label =
    state.server === "reachable"
      ? ar
        ? "يمكن الوصول إلى خادم العيادة"
        : "Clinic server reachable"
      : state.server === "unreachable"
        ? ar
          ? "تعذر الوصول إلى خادم العيادة — الحفظ غير متاح"
          : "Clinic server unreachable — saving unavailable"
        : ar
          ? "الاتصال بخادم العيادة غير متحقق"
          : "Clinic server connection unverified";
  const wan =
    state.wan === "unreachable"
      ? ar
        ? "الاتصال الخارجي WAN غير متاح؛ حالة خادم العيادة مستقلة."
        : "WAN unavailable; clinic server availability is independent."
      : state.wan === "reachable"
        ? ar
          ? "تم التحقق من الاتصال الخارجي WAN بصورة مستقلة."
          : "WAN reachability was checked independently."
        : ar
          ? "حالة الاتصال الخارجي WAN غير متحققة."
          : "WAN reachability is unverified.";
  const browser = !state.browserOnline
    ? ar
      ? " المتصفح يبلغ عن انقطاع الشبكة؛ هذا لا يثبت تعذر الخادم المحلي."
      : " Browser reports offline; this does not establish that the local server is unavailable."
    : "";
  return {
    label,
    detail: wan + browser,
    canSave: state.server === "reachable",
  };
}
