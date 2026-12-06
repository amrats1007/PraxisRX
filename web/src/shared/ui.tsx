import {
  NumericDateInput,
  NumericDateTimeInput,
  syncNumericDates,
} from "./numeric-date-input";
import { settingsFormSnapshot } from "../administration/unsaved-settings";
import { operationErrorMessage, ToastOnlyError } from "./operation-errors";
import { RequiredMark } from "./required-mark";
import { PhoneInput } from "./contact-phone-input";
import { notifyOperationError } from "./operation-errors";
import { ActionButton, type SystemAction } from "./action-button";
import { emptyDataText, type EmptyMessageContext } from "./i18n";
import { useFormRecordState } from "./form-record-state";
import { PatientNationalIdBadge } from "../patients/patient-national-id-badge";
import { PatientName, PatientNameIcon } from "../patients/patient-name";
import { createPortal } from "react-dom";
import {
  createContext,
  use,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  useId,
  type ReactNode,
  type FormEvent,
  type MutableRefObject,
} from "react";
import {
  AlertCircle,
  Inbox,
  LoaderCircle,
  RefreshCw,
  Search,
  ServerOff,
} from "lucide-react";
import { api, ApiError, type Actor, type Row, field } from "./api";
import { displayLocale, type Lang, type T } from "./i18n";
import { formatDateTime } from "./date-time";
import { resourceScope } from "./event-scopes";
import {
  ResourceLoadingText,
  useResourceLoading,
} from "./resource-loading-boundary";
import { useLoadingPresentation } from "./use-loading-presentation";
import {
  ResourceTransitionCache,
  resourceRequestKey,
} from "./resource-transition";
import { PageHeadingTitleContext } from "./page-heading";
import { fieldPlaceholder } from "./field-placeholder";
import { useAdministrationDesign } from "../administration/administration-design";
import type { WorkspaceLocation } from "../workspaces/workspace-model";
import type { PrescriptionTestPrintOverrides } from "../prescriptions/prescription-print-options";
import { FormEditButton, useFormEditMode } from "./form-edit-mode";
import {
  mutationApplication,
  useApplicationID,
  useApplicationMutation,
  useApplicationMinimum,
} from "../access/application-access";
export type ClinicalDraft = {
  baseVersion?: number;
  fields: Record<string, string>;
  medicines: Row[];
  selectedTestOrderIds?: string[];
  testPrintOverrides?: PrescriptionTestPrintOverrides;
};
type Context = {
  lang: Lang;
  theme?: "light" | "dark";
  t: T;
  actor: Actor | null;
  sessionActor?: Actor | null;
  activeWorkspaceRole?: "doctor" | "assistant" | "admin";
  // The displayed workspace; "clinician" for the combined clinic workspace,
  // whose pages still run as doctor or reception via activeWorkspaceRole.
  workspaceRole?: "doctor" | "assistant" | "clinician" | "admin";
  workspaceLocation?: WorkspaceLocation;
  applicationScope?: string | null;
  online: boolean;
  refresh: number;
  epochs: Record<string, number>;
  accessRevision: number;
  clinicalContext: Row | null;
  workflowContext?: Row | null;
  navigate?: (page: string, context?: Row) => void;
  updateWorkflowContext?: (context: Row | null) => void;
  drafts: MutableRefObject<Record<string, ClinicalDraft>>;
  receptionDrafts: MutableRefObject<
    Record<string, import("../reception/reception-state").ReceptionDraft>
  >;
  receptionAccessPending: boolean;
  notify: (message: string, error?: boolean) => void;
  changed: () => void;
  applyPreferences?: (value: {
    language?: Lang;
    theme?: "light" | "dark";
  }) => void;
};
export const AppContext = createContext<Context>(null!);
export const useApp = () => useContext(AppContext);
function mergePages<T>(pages: T[]): T {
  const first = pages[0] as any;
  const dedupe = (items: any[], key = (item: any) => item?.id) => {
    const ids = new Set();
    return items.filter((item) => {
      const id = key(item);
      if (!id) return true;
      if (ids.has(id)) return false;
      ids.add(id);
      return true;
    });
  };
  if (Array.isArray(first))
    return dedupe(pages.flatMap((page) => page as any)) as T;
  if (first && Array.isArray(first.items)) {
    return {
      ...first,
      items: dedupe(
        pages.flatMap((page) => (page as any).items || []),
        (item) => (item?.id ? JSON.stringify([item.kind, item.id]) : undefined),
      ),
    } as T;
  }
  if (first && Array.isArray(first.rows)) {
    const last = pages[pages.length - 1] as any;
    return {
      ...first,
      rows: dedupe(pages.flatMap((page) => (page as any).rows || [])),
      hasMore: last.hasMore,
    } as T;
  }
  if (first && (Array.isArray(first.queue) || Array.isArray(first.patients))) {
    const last = pages[pages.length - 1] as any;
    return {
      ...first,
      ...(Array.isArray(first.queue)
        ? { queue: dedupe(pages.flatMap((page) => (page as any).queue || [])) }
        : {}),
      ...(Array.isArray(first.patients)
        ? {
            patients: dedupe(
              pages.flatMap((page) => (page as any).patients || []),
            ),
            patientsHasMore: last.patientsHasMore,
          }
        : {}),
      queueHasMore: last.queueHasMore,
    } as T;
  }
  return first;
}
export function usePrepareResources(paths: (string | null)[]) {
  const cache = useContext(ResourceTransitionCache);
  const { refresh, epochs, accessRevision, applicationScope } = useApp();
  if (cache?.preparing)
    for (const path of paths)
      if (path)
        cache.read(
          resourceRequestKey(
            path,
            refresh,
            0,
            epochs[resourceScope(path)] || 0,
            accessRevision,
            1,
            "append",
            applicationScope,
          ),
          path,
          undefined,
          applicationScope,
        );
}

export function useResource<T = any>(
  path: string | null,
  mode: "append" | "page" | "all" = "append",
  requestOptions?: {
    applicationScope?: string | null;
    // Share a key across paths that may display one another's results while loading.
    keepPreviousDataFor?: string;
  },
) {
  const {
    refresh,
    epochs,
    accessRevision,
    applicationScope: contextScope,
    online,
  } = useApp();
  const applicationScope =
    requestOptions?.applicationScope === undefined
      ? contextScope
      : requestOptions.applicationScope;
  const transitionCache = useContext(ResourceTransitionCache);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);
  const [loadedPath, setLoadedPath] = useState<string | null>(null);
  const [loadedAccess, setLoadedAccess] = useState(accessRevision);
  const [loadedScope, setLoadedScope] = useState(applicationScope);
  const [loadedDataGroup, setLoadedDataGroup] = useState<string>();
  const [hasMore, setMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageRequest, setPageRequest] = useState({
    path,
    access: accessRevision,
    scope: applicationScope,
    count: 1,
  });
  const previous = useRef<string | null>(null);
  const pages =
    pageRequest.path === path &&
    pageRequest.access === accessRevision &&
    pageRequest.scope === applicationScope
      ? pageRequest.count
      : 1;
  const epoch = epochs[resourceScope(path)] || 0;
  const requestKey = resourceRequestKey(
    path,
    refresh,
    reload,
    epoch,
    accessRevision,
    pages,
    mode,
    applicationScope,
  );
  const [settledRequest, setSettledRequest] = useState<string | null>(null);
  const [loadedPage, setLoadedPage] = useState(1);
  const pageLimit = useRef(200);
  const dataGroup = requestOptions?.keepPreviousDataFor;
  const sameAccess =
    loadedAccess === accessRevision && loadedScope === applicationScope;
  const keepPreviousData =
    !!path &&
    loadedPath !== path &&
    sameAccess &&
    dataGroup !== undefined &&
    dataGroup === loadedDataGroup &&
    data !== null;
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    // Refresh displayed data quietly, including within an opted-in data group.
    const background =
      !error &&
      ((loadedPath === path && sameAccess && loadedPage === pages) ||
        keepPreviousData);
    if (!keepPreviousData && (previous.current !== path || !sameAccess)) {
      setData(null);
      setLoadedPath(null);
      setLoading(!!path);
    }
    previous.current = path;
    setError("");
    setErrorCode("");
    if (!path) return;
    setSettledRequest(null);
    setLoadingMore(pages > 1 && !background);
    const read = async (url: string) => {
      const prepared =
        !background && url === path && pages === 1
          ? transitionCache?.pages.get(requestKey)
          : undefined;
      if (prepared) {
        const page = await prepared;
        if (page.error)
          throw new ApiError(page.errorCode || "request_failed", page.error);
        return { ...page, data: page.data as T };
      }
      let more = false;
      let limit = 200;
      let nextCursor: string | null = null;
      const data = await api<T>(
        url,
        "GET",
        undefined,
        undefined,
        (response) => {
          more = response.headers.get("X-Has-More") === "true";
          nextCursor = response.headers.get("X-Next-Cursor");
          limit = Number(
            response.headers.get("X-Page-Limit") ||
              new URL(url, "http://clinic").searchParams.get("limit") ||
              200,
          );
        },
        { background, applicationScope, signal: controller.signal },
      );
      return { data, more, limit, nextCursor };
    };
    const fetchPages = async () => {
      let firstPath = path;
      if (mode === "page" && pages > 1) {
        const url = new URL(path, "http://clinic");
        url.searchParams.set("limit", String(pageLimit.current));
        url.searchParams.set(
          "offset",
          String(
            Number(url.searchParams.get("offset") || 0) +
              (pages - 1) * pageLimit.current,
          ),
        );
        firstPath = url.pathname + url.search;
      }
      const first = await read(firstPath);
      if (!active) return;
      pageLimit.current = first.limit;
      const subsequent = await Promise.all(
        Array.from({ length: mode === "page" ? 0 : pages - 1 }, (_, index) => {
          const url = new URL(path, "http://clinic");
          const offset =
            Number(url.searchParams.get("offset") || 0) +
            (index + 1) * first.limit;
          url.searchParams.set("limit", String(first.limit));
          url.searchParams.set("offset", String(offset));
          return read(url.pathname + url.search);
        }),
      );
      const result = [first, ...subsequent];
      if (mode === "all") {
        while (active && result[result.length - 1].more) {
          const url = new URL(path, "http://clinic");
          url.searchParams.set("limit", String(first.limit));
          url.searchParams.set(
            "offset",
            String(
              Number(url.searchParams.get("offset") || 0) +
                result.length * first.limit,
            ),
          );
          result.push(await read(url.pathname + url.search));
        }
      }
      if (active) {
        setData(mergePages(result.map((page) => page.data)));
        setMore(result[result.length - 1].more);
        setNextCursor(result[result.length - 1].nextCursor || null);
        setLoadedPath(path);
        setLoadedAccess(accessRevision);
        setLoadedScope(applicationScope);
        setLoadedDataGroup(dataGroup);
        setLoadedPage(pages);
      }
    };
    void fetchPages()
      .catch((error) => {
        if (!active) return;
        setError(error.message);
        setErrorCode(error instanceof ApiError ? error.code || "" : "");
      })
      .finally(() => {
        if (active) {
          setSettledRequest(requestKey);
          setLoading(false);
          setLoadingMore(false);
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    path,
    refresh,
    reload,
    epoch,
    accessRevision,
    pages,
    mode,
    applicationScope,
    dataGroup,
  ]);
  const current =
    loadedPath === path &&
    sameAccess &&
    (mode === "append" || loadedPage === pages);
  const initialLoading =
    !keepPreviousData && (loading || !!(path && !current && !error));
  const prepared =
    transitionCache && path && !current && pages === 1
      ? transitionCache.pages.get(requestKey) ||
        (transitionCache.preparing
          ? transitionCache.read(
              requestKey,
              path,
              resourceRequestKey(
                path,
                refresh,
                0,
                epoch,
                accessRevision,
                pages,
                mode,
                applicationScope,
              ),
              applicationScope,
              mode === "all" ? mergePages : undefined,
            )
          : undefined)
      : undefined;
  const snapshot = prepared ? use(prepared) : undefined;
  useResourceLoading(snapshot ? false : initialLoading);
  const shownError = snapshot ? snapshot.error || "" : error;
  // A read that failed while the clinic server was away recovers by itself
  // once the connection check reaches the server again.
  const wasOnline = useRef(online);
  useEffect(() => {
    const reconnected = online && !wasOnline.current;
    wasOnline.current = online;
    if (reconnected && shownError && path) setReload((value) => value + 1);
  }, [online]);
  return {
    data: snapshot
      ? ((snapshot.data as T) ?? null)
      : current || keepPreviousData
        ? data
        : null,
    error: shownError,
    errorCode: snapshot ? snapshot.errorCode || "" : errorCode,
    loading: snapshot ? false : initialLoading,
    // Opt-in request freshness; prior data and default loading/display are preserved.
    fetching: snapshot ? false : !!path && settledRequest !== requestKey,
    showingPreviousData: !snapshot && !current && keepPreviousData,
    reload: () => setReload((value) => value + 1),
    hasMore: snapshot ? snapshot.more : current && hasMore,
    nextCursor: snapshot
      ? snapshot.nextCursor || null
      : current && settledRequest === requestKey
        ? nextCursor
        : null,
    loadingMore,
    paginationMode: mode,
    hasPrevious: mode === "page" && pages > 1,
    page: pages,
    resetPage: () =>
      setPageRequest({
        path,
        access: accessRevision,
        scope: applicationScope,
        count: 1,
      }),
    previousPage: () =>
      setPageRequest({
        path,
        access: accessRevision,
        scope: applicationScope,
        count: Math.max(1, pages - 1),
      }),
    loadMore: () => {
      if (current && hasMore && !loadingMore && settledRequest === requestKey)
        setPageRequest({
          path,
          access: accessRevision,
          scope: applicationScope,
          count: pages + 1,
        });
    },
  };
}
export function More({
  resource,
  label,
}: {
  resource: {
    hasMore: boolean;
    loadingMore: boolean;
    fetching?: boolean;
    loadMore: () => void;
  };
  label?: string;
}) {
  const { lang, online } = useApp();
  return resource.hasMore ? (
    <div className="pagination">
      <button
        disabled={resource.loadingMore || resource.fetching || !online}
        aria-busy={resource.loadingMore || undefined}
        onClick={resource.loadMore}
      >
        {label || (lang === "ar" ? "تحميل المزيد" : "Load More")}
      </button>
    </div>
  ) : null;
}
export function State({
  resource,
  children,
  moreLabel,
}: {
  resource: {
    error: string;
    errorCode?: string;
    loading: boolean;
    reload: () => void;
    hasMore?: boolean;
    loadingMore?: boolean;
    fetching?: boolean;
    loadMore?: () => void;
    paginationMode?: string;
    hasPrevious?: boolean;
    page?: number;
    previousPage?: () => void;
  };
  children: ReactNode;
  moreLabel?: string;
}) {
  const { t } = useApp();
  // A panel can receive a resource fetched outside its loading boundary.
  useResourceLoading(resource.loading);
  const showLoading = useLoadingPresentation("inline", resource.loading);
  if (resource.loading)
    return (
      <div
        className={showLoading ? "state data-loading-fallback" : "state"}
        // Delayed or delegated loading feedback must not reserve layout space.
        style={showLoading ? undefined : { display: "none" }}
        role={showLoading ? "status" : undefined}
        aria-label={showLoading ? t("loading") : undefined}
        aria-busy="true"
      >
        {showLoading && (
          <>
            <LoaderCircle className="spin" />
            <ResourceLoadingText presenter>{t("loading")}</ResourceLoadingText>
          </>
        )}
      </div>
    );
  if (resource.error) {
    const unreachable = resource.errorCode === "disconnected";
    return (
      <div
        className={"state error" + (unreachable ? " state-unreachable" : "")}
        role="alert"
      >
        {unreachable ? (
          <ServerOff aria-hidden="true" />
        ) : (
          <AlertCircle aria-hidden="true" />
        )}
        <div className="state-error-copy">
          <strong>
            {t(
              unreachable
                ? "dataUnavailableTitle"
                : resource.errorCode === "invalid_response"
                  ? "dataUnreadableTitle"
                  : "loadFailedTitle",
            )}
          </strong>
          <span>{resource.error}</span>
        </div>
        <button type="button" onClick={resource.reload}>
          <RefreshCw size={16} aria-hidden="true" />
          {t("retry")}
        </button>
      </div>
    );
  }
  return (
    <>
      {children}
      {resource.paginationMode === "page" && resource.loadMore ? (
        <div className="pagination">
          <button
            disabled={
              !resource.hasPrevious ||
              !!resource.loadingMore ||
              !!resource.fetching
            }
            onClick={resource.previousPage}
          >
            {t("previousPage")}
          </button>
          <span>{resource.page}</span>
          <button
            disabled={
              !resource.hasMore || !!resource.loadingMore || !!resource.fetching
            }
            onClick={resource.loadMore}
          >
            {t("nextPage")}
          </button>
        </div>
      ) : (
        resource.hasMore &&
        resource.loadMore && (
          <More
            resource={{
              hasMore: resource.hasMore,
              loadingMore: !!resource.loadingMore,
              fetching: resource.fetching,
              loadMore: resource.loadMore,
            }}
            label={moreLabel}
          />
        )
      )}
    </>
  );
}
export function Empty({
  context,
  icon = true,
}: {
  context: EmptyMessageContext;
  icon?: boolean;
}) {
  const { lang } = useApp();
  return (
    <div data-empty-state="true" className="empty">
      {icon && <Inbox size={28} aria-hidden="true" />}
      <span>{emptyDataText(lang === "ar", context)}</span>
    </div>
  );
}
export function Badge({
  children,
  status,
}: {
  children: ReactNode;
  status?: string;
}) {
  const { t } = useApp();
  return (
    <span className={`badge badge-${status ?? children}`}>
      {typeof children === "string" ? t(children) : children}
    </span>
  );
}
export function Card({
  title,
  subtitle,
  icon,
  aside,
  children,
  className = "",
  busy = false,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  busy?: boolean;
}) {
  const pageTitle = useContext(PageHeadingTitleContext);
  const administrative = useAdministrationDesign();
  const visibleTitle =
    typeof title === "string" && title === pageTitle ? undefined : title;
  const heading = subtitle ? (
    <div className="card-title-heading">
      {visibleTitle && <h2>{visibleTitle}</h2>}
      <p className="card-title-subtitle">{subtitle}</p>
    </div>
  ) : (
    visibleTitle && <h2>{visibleTitle}</h2>
  );
  return (
    <section
      className={`card ${administrative ? "admin-panel" : ""} ${className}`}
      aria-busy={busy || undefined}
      inert={busy || undefined}
    >
      {(visibleTitle || subtitle || aside) && (
        <div className="card-title">
          {icon && heading ? (
            <div className="card-title-main">
              <span className="card-title-icon" aria-hidden="true">
                {icon}
              </span>
              {heading}
            </div>
          ) : (
            heading
          )}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}
const FormErrorContext = createContext<{
  id: string;
  fields: readonly string[];
} | null>(null);

export function Field({
  name,
  label,
  type = "text",
  required = false,
  options,
  defaultValue,
  help,
  min,
  max,
  step,
  onValue,
  placeholder,
  hidePlaceholderOption = false,
  ...rest
}: {
  name: string;
  label: string;
  type?: string;
  dir?: "ltr" | "rtl" | "auto";
  required?: boolean;
  options?: { value: string; label: string; disabled?: boolean }[];
  defaultValue?: any;
  help?: string;
  min?: number | string;
  max?: number | string;
  value?: string;
  step?: string;
  placeholder?: string;
  hidePlaceholderOption?: boolean;
  disabled?: boolean;
  onValue?: (value: string) => void;
  list?: string;
  readOnly?: boolean;
  autoComplete?: string;
  maxLength?: number;
  minLength?: number;
  pattern?: string;
  rows?: number;
}) {
  const helpId = useId();
  const formError = useContext(FormErrorContext);
  const invalid = !!formError?.fields.includes(name);
  const description =
    [help ? helpId : "", invalid ? formError?.id : ""]
      .filter(Boolean)
      .join(" ") || undefined;
  const lang = useApp()?.lang;
  const hint = placeholder?.trim()
    ? placeholder
    : fieldPlaceholder(label, options ? "select" : type, lang);
  return (
    <label className={type === "textarea" ? "field wide" : "field"}>
      <span>
        {label}
        {required && (
          <b className="required" aria-hidden="true">
            {" "}
            *
          </b>
        )}
      </span>
      {options ? (
        <select
          aria-describedby={description}
          aria-invalid={invalid || undefined}
          aria-label={label}
          name={name}
          defaultValue={
            defaultValue ?? (hidePlaceholderOption ? "" : undefined)
          }
          required={required}
          onChange={(e) => onValue?.(e.target.value)}
          {...rest}
        >
          {!defaultValue && (
            <option
              value=""
              data-field-placeholder="true"
              hidden={hidePlaceholderOption}
              disabled={hidePlaceholderOption}
            >
              {hint}
            </option>
          )}
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
      ) : type === "textarea" ? (
        <textarea
          placeholder={hint}
          aria-describedby={description}
          aria-invalid={invalid || undefined}
          aria-label={label}
          name={name}
          defaultValue={defaultValue}
          required={required}
          rows={3}
          onChange={(e) => onValue?.(e.target.value)}
          {...rest}
        />
      ) : type === "tel" ? (
        <PhoneInput
          placeholder={hint}
          aria-describedby={description}
          aria-invalid={invalid || undefined}
          label={label}
          name={name}
          required={required}
          defaultValue={defaultValue ?? ""}
          onValue={onValue}
          {...rest}
        />
      ) : type === "date" || type === "datetime-local" ? (
        type === "date" ? (
          <NumericDateInput
            aria-describedby={description}
            aria-invalid={invalid || undefined}
            aria-label={label}
            name={name}
            required={required}
            defaultValue={defaultValue}
            min={min}
            max={max}
            onValue={onValue}
            {...rest}
          />
        ) : (
          <NumericDateTimeInput
            aria-describedby={description}
            aria-invalid={invalid || undefined}
            aria-label={label}
            name={name}
            required={required}
            defaultValue={defaultValue}
            onValue={onValue}
            {...rest}
          />
        )
      ) : (
        <input
          placeholder={hint}
          aria-describedby={description}
          aria-invalid={invalid || undefined}
          aria-label={label}
          name={name}
          type={type}
          lang={
            [
              "number",
              "date",
              "time",
              "datetime-local",
              "tel",
              "month",
              "week",
            ].includes(type)
              ? "en"
              : undefined
          }
          required={required}
          defaultValue={defaultValue}
          min={min}
          max={max}
          step={step}
          onChange={(e) => onValue?.(e.target.value)}
          {...rest}
        />
      )}{" "}
      {help && <small id={helpId}>{help}</small>}
    </label>
  );
}
export const values = (form: HTMLFormElement) =>
  Object.fromEntries(new FormData(form).entries()) as Record<string, string>;
export function CommandForm({
  children,
  beforeFields,
  onSubmit,
  submitLabel,
  submitAction = "save",
  reset = true,
  notifySuccess = true,
  errorMode = "both",
  errorPosition = "start",
  errorFields,
  disabled = false,
  submitDisabled = false,
  className = "",
  draft,
  onDraft,
  onCancel,
  showCancel = false,
  cancelDisabled = false,
  onEditingChange,
  submitHint,
  submitIcon,
  editFirst = false,
  editKey = "",
  formId,
  actionsTarget,
  editActionsTarget,
  minimumLevel,
  actionControls,
  autoComplete,
  ariaLabel,
}: {
  children: ReactNode;
  beforeFields?: (fieldsDisabled: boolean) => ReactNode;
  onSubmit: (v: Record<string, string>, form: HTMLFormElement) => Promise<any>;
  submitLabel?: string;
  submitAction?: SystemAction;
  reset?: boolean;
  notifySuccess?: boolean;
  /** Inline mode owns its error feedback and clears stale feedback on correction. */
  errorMode?: "both" | "inline" | "toast";
  errorPosition?: "start" | "after-fields";
  errorFields?: (failure: unknown) => readonly string[];
  disabled?: boolean;
  /** Block submission while leaving the form available for editing. */
  submitDisabled?: boolean;
  className?: string;
  draft?: Record<string, string>;
  onDraft?: (fields: Record<string, string>) => void;
  onCancel?: () => void;
  showCancel?: boolean;
  cancelDisabled?: boolean;
  onEditingChange?: (editing: boolean) => void;
  submitHint?: ReactNode;
  submitIcon?: ReactNode;
  editFirst?: boolean;
  editKey?: string;
  formId?: string;
  actionsTarget?: HTMLElement | null;
  editActionsTarget?: HTMLElement | null;
  minimumLevel?: number;
  actionControls?: ReactNode;
  autoComplete?: "on" | "off";
  ariaLabel?: string;
}) {
  const administrative = useAdministrationDesign();
  const record = useFormRecordState();
  const saved = (reset === false ? record?.saved : undefined) ?? editFirst;
  const generatedFormId = useId();
  formId ??=
    actionsTarget !== undefined || editActionsTarget !== undefined
      ? generatedFormId
      : undefined;
  const hasActionControls = !!actionControls;
  const { online, notify, t, changed, lang, actor, accessRevision } = useApp();
  const applicationWritable = useApplicationMinimum(
    minimumLevel ?? (saved ? 3 : 2),
  );
  disabled = disabled || !applicationWritable;
  const edit = useFormEditMode(
    saved,
    JSON.stringify([actor?.id, accessRevision, editKey]),
    undefined,
    false,
  );
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const settingsBaseline = useRef<string | null>(null);
  const [submitError, setSubmitError] = useState("");
  const [submitErrorFields, setSubmitErrorFields] = useState<readonly string[]>(
    [],
  );
  const errorId = useId();
  const errorRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (errorMode === "inline" && submitError && !busy)
      errorRef.current?.focus();
  }, [errorMode, submitError, busy]);
  function clearUnsaved() {
    settingsBaseline.current = null;
    if (formRef.current) delete formRef.current.dataset.unsaved;
  }
  function rememberSettings(form: HTMLFormElement) {
    if (
      form.closest(".administration-application") &&
      settingsBaseline.current === null
    )
      settingsBaseline.current = settingsFormSnapshot(form);
  }
  useEffect(() => {
    onEditingChange?.(!edit.locked && !disabled && !busy);
    return () => onEditingChange?.(false);
  }, [edit.locked, disabled, busy, onEditingChange]);
  const baseline = useRef<
    {
      control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
      value: string;
      checked?: boolean;
    }[]
  >([]);
  function begin() {
    baseline.current = Array.from(formRef.current?.elements || [])
      .filter(
        (
          element,
        ): element is
          HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
          element instanceof HTMLInputElement ||
          element instanceof HTMLSelectElement ||
          element instanceof HTMLTextAreaElement,
      )
      .map((control) => ({
        control,
        value: control.value,
        checked:
          control instanceof HTMLInputElement ? control.checked : undefined,
      }));
    edit.begin();
  }
  function cancel() {
    if (busy || cancelDisabled) return;
    clearUnsaved();
    setSubmitError("");
    for (const { control, value, checked } of baseline.current) {
      if (control instanceof HTMLInputElement && control.type === "file")
        control.value = "";
      else control.value = value;
      if (control instanceof HTMLInputElement && checked !== undefined)
        control.checked = checked;
    }
    if (formRef.current) {
      syncNumericDates(formRef.current);
      onDraft?.(values(formRef.current));
    }
    onCancel?.();
    record?.cancel();
    edit.end();
  }
  useEffect(() => {
    if (!draft || !formRef.current) return;
    for (const [name, value] of Object.entries(draft)) {
      const control = formRef.current.elements.namedItem(name);
      if (
        control instanceof HTMLInputElement ||
        control instanceof HTMLTextAreaElement ||
        control instanceof HTMLSelectElement
      ) {
        if (control instanceof HTMLInputElement && control.type === "file")
          continue;
        control.value = value;
      }
    }
    syncNumericDates(formRef.current);
  }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (
      submitting.current ||
      !online ||
      disabled ||
      submitDisabled ||
      edit.locked
    )
      return;
    const form = e.currentTarget;
    submitting.current = true;
    setBusy(true);
    setSubmitError("");
    setSubmitErrorFields([]);
    try {
      await onSubmit(values(form), form);
      clearUnsaved();
      if (notifySuccess) notify(t("success"));
      if (reset && !editFirst) form.reset();
      edit.end();
      changed();
    } catch (e) {
      if (e instanceof ToastOnlyError) {
        notifyOperationError(notify, e);
        return;
      }
      setSubmitError(operationErrorMessage(e));
      setSubmitErrorFields(errorFields?.(e) || []);
      if (errorMode !== "inline") {
        if (errorMode === "both")
          requestAnimationFrame(() => errorRef.current?.focus());
        notifyOperationError(notify, e);
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  const externalActionsTarget =
    saved && edit.locked ? (editActionsTarget ?? actionsTarget) : actionsTarget;
  const actions = (
      <div
        className={`form-actions${administrative ? " admin-form-actions" : ""}`}
      >
        {actionControls}
        {submitHint && (
          <div className="form-submit-hint">
            <fieldset
              style={{ display: "contents" }}
              disabled={busy || !online || disabled || edit.locked}
            >
              {submitHint}
            </fieldset>
          </div>
        )}
        {saved && edit.locked ? (
          <FormEditButton
            lang={lang}
            minimumLevel={minimumLevel}
            onClick={begin}
            disabled={busy || !online || disabled}
          />
        ) : (
          <ActionButton
            action={submitAction}
            primary
            busy={busy}
            icon={submitIcon}
            type="submit"
            form={formId}
            disabled={busy || !online || disabled || submitDisabled}
          >
            {submitLabel || t("save")}
          </ActionButton>
        )}
        {(saved || showCancel) && !edit.locked && (
          <ActionButton
            action="cancel"
            type="button"
            onClick={cancel}
            disabled={busy || !online || disabled || cancelDisabled}
          >
            {t("cancel")}
          </ActionButton>
        )}
      </div>
  );
  const errorFeedback = submitError && (
    <div
      className="callout error wide"
      role={errorMode === "toast" ? undefined : "alert"}
      hidden={errorMode === "toast"}
      style={errorMode === "toast" ? { display: "none" } : undefined}
      id={errorId}
      tabIndex={-1}
      ref={errorRef}
    >
      {submitError}
    </div>
  );
  return (
    <>
      <form
        id={formId}
        ref={formRef}
        autoComplete={autoComplete}
        aria-label={ariaLabel}
        aria-describedby={submitError ? errorId : undefined}
        onFocusCapture={(event) => {
          if ((event.target as HTMLElement).matches("input,select,textarea"))
            rememberSettings(event.currentTarget);
        }}
        onInputCapture={(event) => {
          const form = event.currentTarget;
          if (settingsBaseline.current !== null)
            form.dataset.unsaved = String(
              settingsFormSnapshot(form) !== settingsBaseline.current,
            );
        }}
        data-edit-locked={saved && edit.locked ? "true" : undefined}
        onChange={(event) => {
          if (errorMode !== "both" && submitError && !busy) {
            setSubmitError("");
            setSubmitErrorFields([]);
          }
          if (settingsBaseline.current !== null)
            event.currentTarget.dataset.unsaved = String(
              settingsFormSnapshot(event.currentTarget) !==
                settingsBaseline.current,
            );
          if (!edit.locked && !busy && online && !disabled)
            onDraft?.(values(event.currentTarget));
        }}
        onSubmit={submit}
        className={`form-grid ${administrative ? "admin-form" : ""} ${className}`}
      >
        {errorPosition === "start" && errorFeedback}
        {beforeFields?.(busy || !online || disabled || edit.locked)}
        <fieldset
          disabled={busy || !online || disabled || edit.locked}
        >
          <FormErrorContext.Provider
            value={
              submitError ? { id: errorId, fields: submitErrorFields } : null
            }
          >
            {children}
            {errorPosition === "after-fields" && errorFeedback}
            {!saved &&
              !hasActionControls &&
              externalActionsTarget === undefined &&
              actions}
          </FormErrorContext.Provider>
        </fieldset>
        {(saved || hasActionControls) &&
          externalActionsTarget === undefined &&
          actions}
      </form>
      {externalActionsTarget && createPortal(actions, externalActionsTarget)}
    </>
  );
}

export function Action({
  path,
  body = {},
  children,
  className = "",
  method = "POST",
  onDone,
  disabled = false,
}: {
  path: string;
  body?: any;
  children: ReactNode;
  className?: string;
  method?: string;
  onDone?: (data: any) => void;
  disabled?: boolean;
}) {
  const { online, notify, changed, t } = useApp();
  const currentApplication = useApplicationID();
  const minimum =
    method === "DELETE" ||
    /\/(?:cancel|void|reverse|revoke|remove|delete|deactivate)$/.test(path)
      ? 5
      : method === "PUT" ||
          method === "PATCH" ||
          /\/(?:access|finish|room|entry|exit|verify|approve|execute|restrict|publish|close)$/.test(
            path,
          )
        ? 3
        : 2;
  const applicationWritable = useApplicationMinimum(
    minimum,
    currentApplication === "administrators"
      ? currentApplication
      : mutationApplication(path) || undefined,
  );
  disabled = disabled || !applicationWritable;
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={className}
      data-action={
        method === "DELETE" || /\/(?:remove|delete)$/.test(path)
          ? "delete"
          : undefined
      }
      disabled={busy || !online || disabled}
      onClick={async () => {
        setBusy(true);
        try {
          const data = await api(path, method, body);
          notify(t("success"));
          changed();
          onDone?.(data);
        } catch (e) {
          notifyOperationError(notify, e);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <LoaderCircle className="spin" size={16} /> : null}
      {children}
    </button>
  );
}
export function SelectPatient({
  patients,
  value,
  onChange,
  name,
  required = false,
  clinical = false,
  searchable = true,
  nameIcon = true,
  selectRef,
}: {
  patients: Row[];
  value: string;
  onChange: (id: string) => void;
  name?: string;
  required?: boolean;
  clinical?: boolean;
  searchable?: boolean;
  /** Show the patient-name icon beside the chosen patient. */
  nameIcon?: boolean;
  selectRef?: React.Ref<HTMLSelectElement>;
}) {
  const { t, lang, actor } = useApp();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const results = useResource<Row[]>(
    actor?.portal === "staff" && searchable && query
      ? "/staff/patients?search=" + encodeURIComponent(query)
      : null,
  );
  const options =
    searchable && query && actor?.portal === "staff"
      ? results.data || []
      : patients;
  const selected = patients.find((patient) => patient.id === value);
  const choices =
    selected && !options.some((patient) => patient.id === value)
      ? [selected, ...options]
      : options;
  return (
    <div className="patient-picker">
      {actor?.portal === "staff" && searchable && (
        <label className="field">
          <span>{lang === "ar" ? "بحث عن مريض" : "Find a Patient"}</span>
          <input
            aria-label={lang === "ar" ? "بحث عن مريض" : "Find a Patient"}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            autoComplete="off"
            placeholder={
              lang === "ar"
                ? "الاسم أو الهاتف أو رقم الملف"
                : "Name, phone or file number"
            }
          />
          {clinical && (
            <Search
              className="clinical-patient-search-icon"
              size={22}
              aria-hidden="true"
            />
          )}
          {results.error && <small role="alert">{results.error}</small>}
        </label>
      )}
      <label className="field">
        <span>
          {clinical
            ? lang === "ar"
              ? "اختر مريض"
              : "Select a Patient"
            : t("patient")}
          <RequiredMark required={required} />
        </span>
        <span className="patient-picker-selection">
          {nameIcon && value && choices.some((p) => p.id === value) && (
            <PatientNameIcon />
          )}
          <select
            ref={selectRef}
            aria-label={t("patient")}
            name={name}
            required={required}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          >
            <option value="" data-field-placeholder="true">
              {t("patient")}
            </option>
            {choices.map((p) => (
              <option key={p.id} value={p.id}>
                {field(p, "name")}
                {clinical && p.patientNumber
                  ? ` (${lang === "ar" ? "ملف" : "Record"} ${p.patientNumber})`
                  : ""}
              </option>
            ))}
          </select>
        </span>
      </label>
      {actor?.portal !== "guardian" && (
        <PatientNationalIdBadge
          patient={choices.find((patient) => patient.id === value)}
        />
      )}
      {searchable && query && (
        <More
          resource={results}
          label={
            lang === "ar"
              ? "تحميل نتائج بحث إضافية"
              : "Load More Search Results"
          }
        />
      )}
    </div>
  );
}
export function Rows({
  rows,
  columns,
  onSelect,
  selectedId,
  rowLabel,
  scrollLabel,
  emptyContext,
  selectionDisabled = false,
  rowSelectClassName,
}: {
  rows: Row[];
  columns: { key: string; title: string; render?: (r: Row) => ReactNode }[];
  onSelect?: (r: Row) => void;
  selectedId?: string;
  rowLabel?: (row: Row) => string;
  scrollLabel?: string;
  emptyContext: EmptyMessageContext;
  selectionDisabled?: boolean;
  rowSelectClassName?: string;
}) {
  const administrative = useAdministrationDesign();
  const { lang } = useApp();
  scrollLabel ??= administrative
    ? lang === "ar"
      ? "جدول البيانات"
      : "Data Table"
    : undefined;
  if (!rows.length) return <Empty context={emptyContext} />;
  const cell = (row: Row, column: (typeof columns)[number]) => {
    if (column.render) return column.render(row);
    const value = String(field(row, column.key, "—"));
    return column.key === "patientName" && row.patientName ? (
      <PatientName>{value}</PatientName>
    ) : (
      value
    );
  };
  return (
    <div
      className={`table-wrap${administrative ? " admin-table" : ""}`}
      role={scrollLabel ? "region" : undefined}
      aria-label={scrollLabel}
      tabIndex={scrollLabel ? 0 : undefined}
    >
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key}>{c.title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={r.id || i}
              data-row-id={r.id}
              onClick={(event) => {
                const target = event.target as Element;
                const control = target.closest(
                  "button, input, textarea, select, summary, a, form",
                );
                if (
                  selectionDisabled ||
                  !event.currentTarget.contains(target) ||
                  (control && event.currentTarget.contains(control))
                )
                  return;
                onSelect?.(r);
              }}
              className={onSelect && !selectionDisabled ? "selectable" : ""}
            >
              {columns.map((c, index) => (
                <td key={c.key}>
                  {onSelect && index === 0 ? (
                    <button
                      type="button"
                      className={
                        rowSelectClassName
                          ? `row-select ${rowSelectClassName}`
                          : "row-select"
                      }
                      disabled={selectionDisabled}
                      aria-pressed={
                        selectedId === undefined
                          ? undefined
                          : selectedId === r.id
                      }
                      aria-label={
                        rowLabel?.(r) ??
                        String(
                          field(
                            r,
                            "patientName",
                            field(
                              r,
                              "name",
                              field(r, "reference", field(r, c.key, "—")),
                            ),
                          ),
                        )
                      }
                      onClick={(event) => {
                        event.stopPropagation();
                        onSelect(r);
                      }}
                    >
                      {cell(r, c)}
                    </button>
                  ) : (
                    cell(r, c)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function money(minor: any, lang: Lang) {
  return new Intl.NumberFormat(displayLocale(lang), {
    style: "currency",
    currency: "EGP",
  }).format(Number(minor || 0) / 100);
}
export function date(value: any, lang: Lang) {
  if (!value) return "—";
  const d = new Date(value);
  return isNaN(d.getTime())
    ? String(value)
    : formatDateTime(d, displayLocale(lang));
}
/** Clinic time of day only, for lists whose day is already chosen (booking slots on touch screens). */
export function time(value: any, lang: Lang) {
  if (!value) return "—";
  const d = new Date(value);
  return isNaN(d.getTime())
    ? String(value)
    : new Intl.DateTimeFormat(displayLocale(lang), {
        timeStyle: "short",
        timeZone: "Africa/Cairo",
      }).format(d);
}
export const day = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
export const timestamp = (dateTime: string) => {
  const intended = new Date(dateTime + ":00Z");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Cairo",
    timeZoneName: "longOffset",
  }).formatToParts(intended);
  const offset =
    parts.find((p) => p.type === "timeZoneName")?.value.replace("GMT", "") ||
    "+02:00";
  return new Date(dateTime + ":00" + offset).toISOString();
};
