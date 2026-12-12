import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  useVoiceRecording,
  voiceMessageSeconds,
  voiceMessageType,
  voiceTime,
  type VoiceRecordingIssue,
} from "./message-audio";
import { acquireMessageFile } from "./message-file-cache";
import { prepareMessagePhoto } from "./message-photo";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCheck,
  ChevronDown,
  Clock3,
  Download,
  FileText,
  Inbox,
  MessageSquarePlus,
  MessagesSquare,
  Mic,
  Paperclip,
  Phone,
  Play,
  Search,
  SendHorizontal,
  Square,
  Stethoscope,
  X,
} from "lucide-react";
import { api, applicationScopeHeaders, ApiError } from "../shared/api";
import { useDeviceClass } from "../shared/device-class";
import { displayLocale } from "../shared/i18n";
import { messagesScope, messagingLevel } from "./messages-access";
import { useWorkspaceShellRole } from "../workspaces/active-workspace";
import { useApp, useResource } from "../shared/ui";
import {
  parseGuardianTestResultMessage,
  parseGuardianTestResultPreview,
  splitDirectionalLines,
  textDirection,
  type ParsedTestResultMessage,
} from "./test-result-message";
import "./messages.css";

type Lang = "ar" | "en";
type Portal = "staff" | "guardian";
type Child = { id: string; name: string };
type Guardian = {
  id: string;
  name: string;
  nameEn: string;
  phone: string;
  active: boolean;
  hasAvatar?: boolean;
  children: Child[];
};
type MessageFile = {
  id: string;
  name: string;
  mediaType: string;
  size: number;
};
type Message = {
  id: string;
  seq: number;
  authorId: string;
  authorPortal: Portal;
  authorName: string;
  authorNameEn: string;
  body: string;
  patientId?: string;
  patientName?: string;
  file?: MessageFile;
  /** Files of a requested-test result this message announced. */
  testFiles?: MessageFile[];
  createdAt: string;
  own: boolean;
};
type Detail = {
  conversation: {
    id: string;
    lastSeq: number;
    lastMessageAt: string;
  } | null;
  guardian?: Guardian;
  children: Child[];
  messages: Message[];
  hasMore: boolean;
  readSeq: number;
  counterpartReadSeq: number;
  unread: number;
  /** What the administration's guardian messaging settings allow now. */
  policy?: MessagingPolicy;
};
type MessagingPolicy = {
  mode: "enabled" | "readOnly" | "disabled";
  canSend: boolean;
  reason?: "readOnly" | "outsideHours" | "guardianMessagesDisabled";
  photos: boolean;
  files: boolean;
  voice: boolean;
  workingHoursOnly: boolean;
  changesAt?: string;
};
type InboxItem = {
  id: string;
  guardian: Guardian;
  lastSeq: number;
  lastMessageAt: string;
  lastMessage: {
    body: string;
    authorPortal: Portal;
    authorName: string;
    authorNameEn: string;
    fileName?: string;
    fileMediaType?: string;
  } | null;
  unread: number;
  awaitingReply: boolean;
};
type Pending = {
  key: string;
  body: string;
  fileName?: string;
  voice?: boolean;
  patientName?: string;
  createdAt: string;
};
type Pulse = {
  action: string;
  resource: string;
  guardianId: string;
  actorId: string;
  portal: Portal;
  name?: string;
};

const TIME_ZONE = "Africa/Cairo";

function personName(lang: Lang, name?: string, nameEn?: string) {
  return (lang === "ar" ? name || nameEn : nameEn || name) || "";
}
function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] || "") + (parts.length > 1 ? parts[1][0] : "");
}
function dayKey(value: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}
function clock(value: string, lang: Lang) {
  return new Intl.DateTimeFormat(displayLocale(lang), {
    timeZone: TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}
/** The next opening time, as a weekday and clock in clinic time. */
function openingLabel(value: string, lang: Lang) {
  const key = dayKey(value);
  const time = clock(value, lang);
  if (key === dayKey(new Date().toISOString()))
    return (lang === "ar" ? "اليوم " : "today ") + time;
  const day = new Intl.DateTimeFormat(displayLocale(lang), {
    timeZone: TIME_ZONE,
    weekday: "long",
  }).format(new Date(value));
  return `${day} ${time}`;
}
function readOnlyText(
  reason: MessagingPolicy["reason"] | undefined,
  viewer: Portal,
  changesAt: string | undefined,
  lang: Lang,
) {
  const ar = lang === "ar";
  if (reason === "guardianMessagesDisabled")
    return ar
      ? "رسائل بوابة ولي الأمر متوقفة من الإدارة؛ يمكنك قراءة الرسائل السابقة فقط."
      : "Guardian portal messages are turned off by administration; you can only read earlier messages.";
  if (reason === "readOnly" && viewer === "guardian")
    return ar
      ? "المراسلة متاحة للقراءة فقط حاليًا. للتواصل العاجل اتصل بالعيادة."
      : "Messaging is read-only right now. For urgent matters, call the clinic.";
  if (reason === "outsideHours")
    return (
      (ar
        ? "يمكنك إرسال الرسائل خلال ساعات عمل العيادة فقط."
        : "You can send messages during clinic working hours only.") +
      (changesAt
        ? (ar ? " يمكنك الإرسال بدءًا من " : " You can send from ") +
          openingLabel(changesAt, lang) +
          (ar ? "." : ".")
        : "")
    );
  return ar
    ? "صلاحيتك تسمح بقراءة الرسائل فقط."
    : "Your access lets you read messages only.";
}
function dayLabel(value: string, lang: Lang) {
  const key = dayKey(value);
  const today = dayKey(new Date().toISOString());
  const yesterday = dayKey(new Date(Date.now() - 864e5).toISOString());
  if (key === today) return lang === "ar" ? "اليوم" : "Today";
  if (key === yesterday) return lang === "ar" ? "أمس" : "Yesterday";
  return new Intl.DateTimeFormat(displayLocale(lang), {
    timeZone: TIME_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(value));
}
function listTime(value: string, lang: Lang) {
  if (!value) return "";
  const key = dayKey(value);
  if (key === dayKey(new Date().toISOString())) return clock(value, lang);
  if (key === dayKey(new Date(Date.now() - 864e5).toISOString()))
    return lang === "ar" ? "أمس" : "Yesterday";
  return new Intl.DateTimeFormat(displayLocale(lang), {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "short",
  }).format(new Date(value));
}
function fileSize(size: number, lang: Lang) {
  const kb = size / 1024;
  const value =
    kb < 1024
      ? `${Math.max(1, Math.round(kb))} ${lang === "ar" ? "ك.ب" : "KB"}`
      : `${(kb / 1024).toFixed(1)} ${lang === "ar" ? "م.ب" : "MB"}`;
  return value;
}
function errorText(error: unknown, lang: Lang) {
  if (error instanceof ApiError || error instanceof Error) return error.message;
  return lang === "ar" ? "تعذر إتمام الطلب" : "The request failed";
}

/** Fetches a protected file once and exposes it as an object URL. */
function useFileURL(
  path: string | null,
  scope: string | null | undefined,
  attempt = 0,
) {
  const { actor } = useApp();
  const [url, setURL] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!path) return;
    let active = true;
    setFailed(false);
    // Shared across mounts in this tab (see message-file-cache), keyed by the
    // account so one account never reuses another's download.
    const file = acquireMessageFile(
      JSON.stringify([actor?.id ?? "", path, scope ?? ""]),
      () =>
        fetch("/api/v1" + path, {
          credentials: "include",
          cache: "no-store",
          headers: applicationScopeHeaders(path, scope),
        }).then((response) => {
          if (!response.ok) throw new Error(String(response.status));
          return response.blob();
        }),
    );
    file.url.then(
      (created) => active && setURL(created),
      () => active && setFailed(true),
    );
    return () => {
      active = false;
      file.release();
      setURL(null);
    };
  }, [path, scope, actor?.id, attempt]);
  return { url, failed };
}

/** True once the element comes within a screen of the viewport, and stays true. */
function useNearViewport<T extends Element>() {
  const ref = useRef<T | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near) return;
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (items) => {
        if (items.some((item) => item.isIntersecting)) setNear(true);
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);
  return [ref, near] as const;
}

async function saveFile(path: string, name: string, scope?: string | null) {
  const response = await fetch("/api/v1" + path, {
    credentials: "include",
    cache: "no-store",
    headers: applicationScopeHeaders(path, scope),
  });
  if (!response.ok) throw new Error(String(response.status));
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Attachment({
  file,
  path,
  scope,
  lang,
  onLoad,
}: {
  file: MessageFile;
  path: string;
  scope?: string | null;
  lang: Lang;
  onLoad?: () => void;
}) {
  const image = file.mediaType.startsWith("image/");
  // Images download only when scrolled near, not all at once for the thread.
  const [imageRef, nearViewport] = useNearViewport<HTMLButtonElement>();
  const { url, failed } = useFileURL(
    image && nearViewport ? path + "?inline=1" : null,
    scope,
  );
  const { notify } = useApp();
  const download = () =>
    saveFile(path, file.name, scope).catch(() =>
      notify(
        lang === "ar" ? "تعذر تنزيل الملف" : "Could not download the file",
        true,
      ),
    );
  if (image)
    return (
      <button
        ref={imageRef}
        type="button"
        className="message-image"
        onClick={() =>
          url ? window.open(url, "_blank", "noopener") : download()
        }
        aria-label={(lang === "ar" ? "عرض الصورة " : "View image ") + file.name}
      >
        {url ? (
          <img src={url} alt={file.name} onLoad={onLoad} />
        ) : (
          <span className="message-image-placeholder">
            {failed
              ? lang === "ar"
                ? "تعذر عرض الصورة"
                : "Image unavailable"
              : lang === "ar"
                ? "جارٍ تحميل الصورة…"
                : "Loading image…"}
          </span>
        )}
      </button>
    );
  return (
    <button type="button" className="message-file" onClick={download}>
      <span className="message-file-icon" aria-hidden="true">
        <FileText size={20} />
      </span>
      <span>
        <strong dir="auto">{file.name}</strong>
        <small>
          PDF · {fileSize(file.size, lang)} ·{" "}
          {lang === "ar" ? "تنزيل" : "Download"}
        </small>
      </span>
    </button>
  );
}

function VoiceAttachment({
  file,
  path,
  scope,
  ar,
  open,
  onOpen,
  onLoad,
}: {
  file: MessageFile;
  path: string;
  scope?: string | null;
  ar: boolean;
  open: boolean;
  onOpen: () => void;
  onLoad: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [unplayableURL, setUnplayableURL] = useState<string | null>(null);
  const { url, failed } = useFileURL(open ? path : null, scope, attempt);
  const label = ar ? "رسالة صوتية" : "Voice Message";
  if (open && url && url === unplayableURL) {
    const download = ar ? "تنزيل الرسالة الصوتية" : "Download Voice Message";
    return (
      <a
        className="message-file message-voice-load"
        href={url}
        download={file.name}
        aria-label={download}
      >
        <span className="message-file-icon" aria-hidden="true">
          <Download size={19} />
        </span>
        <span>
          <strong>{download}</strong>
          <small>
            {ar ? "تعذر تشغيل الصوت في المتصفح" : "Audio playback unavailable"}
          </small>
        </span>
      </a>
    );
  }
  if (open && url) {
    return (
      <audio
        className="message-voice-player"
        aria-label={label}
        src={url}
        controls
        autoPlay
        onLoadedMetadata={onLoad}
        onError={() => setUnplayableURL(url)}
      />
    );
  }
  const loading = open && !failed;
  const retry = open && failed;
  return (
    <button
      type="button"
      className="message-file message-voice-load"
      disabled={loading}
      onClick={retry ? () => setAttempt((value) => value + 1) : onOpen}
      aria-label={
        retry
          ? ar
            ? "إعادة تحميل الرسالة الصوتية"
            : "Retry Loading Voice Message"
          : ar
            ? "تشغيل الرسالة الصوتية"
            : "Play Voice Message"
      }
    >
      <span className="message-file-icon" aria-hidden="true">
        <Play size={19} />
      </span>
      <span>
        <strong>{label}</strong>
        <small dir={open ? undefined : "ltr"}>
          {retry
            ? ar
              ? "تعذر تحميل الرسالة الصوتية"
              : "Voice message unavailable"
            : loading
              ? ar
                ? "جارٍ التحميل…"
                : "Loading…"
              : voiceTime(voiceMessageSeconds(file.size))}
        </small>
      </span>
    </button>
  );
}

function VoiceDraft({ file, ar }: { file: File; ar: boolean }) {
  const [url, setURL] = useState<string>();
  useEffect(() => {
    const created = URL.createObjectURL(file);
    setURL(created);
    return () => URL.revokeObjectURL(created);
  }, [file]);
  return (
    <audio
      className="message-voice-player"
      aria-label={ar ? "معاينة الرسالة الصوتية" : "Voice message preview"}
      src={url}
      controls
      preload="metadata"
    />
  );
}

const recordingIssues: Record<VoiceRecordingIssue, { ar: string; en: string }> =
  {
    unsupported: {
      ar: "التسجيل الصوتي غير متاح في هذا المتصفح.",
      en: "Voice recording is unavailable in this browser.",
    },
    permission: {
      ar: "اسمح باستخدام الميكروفون في إعدادات الموقع ثم حاول مرة أخرى.",
      en: "Allow microphone access in the site settings, then try again.",
    },
    unavailable: {
      ar: "تعذر الوصول إلى الميكروفون. تأكد من توصيله وإتاحته ثم حاول مرة أخرى.",
      en: "The microphone is unavailable. Check that it is connected and try again.",
    },
    empty: {
      ar: "لم يُلتقط أي صوت. أعد التسجيل ثم حاول مرة أخرى.",
      en: "No audio was captured. Please record again.",
    },
    failed: {
      ar: "تعذر تسجيل الرسالة الصوتية. حاول مرة أخرى.",
      en: "The voice message could not be recorded. Try again.",
    },
  };

/** A stable palette slot per name so each family is easy to spot in the inbox. */
function avatarHue(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return hash % 6;
}

function Avatar({
  name,
  tone,
  size,
  guardian,
}: {
  name: string;
  tone?: "clinic";
  size?: "large";
  guardian?: Guardian;
}) {
  const { applicationScope } = useApp();
  const [ref, near] = useNearViewport<HTMLSpanElement>();
  const photo = useResource<{ avatar: string }>(
    near && guardian?.hasAvatar
      ? `/staff/messages/${encodeURIComponent(guardian.id)}/avatar`
      : null,
    "append",
    { applicationScope },
  );
  return (
    <span
      ref={ref}
      className="message-avatar"
      data-tone={tone}
      data-hue={tone ? undefined : avatarHue(name)}
      data-size={size}
      aria-hidden="true"
    >
      {tone === "clinic" ? (
        <Stethoscope size={size ? 20 : 18} />
      ) : guardian?.hasAvatar && photo.data?.avatar ? (
        <img className="message-avatar-photo" src={photo.data.avatar} alt="" />
      ) : (
        initials(name) || "؟"
      )}
    </span>
  );
}

function TestResultHeading({
  updated,
  testName,
  lang,
}: {
  updated: boolean;
  testName: string;
  lang: Lang;
}) {
  const ar = lang === "ar";
  if (ar) {
    return updated ? (
      <>
        تحديث نتيجة الفحص المطلوب «<bdi>{testName}</bdi>»
      </>
    ) : (
      <>
        نتيجة الفحص المطلوب «<bdi>{testName}</bdi>»
      </>
    );
  }
  return updated ? (
    <>
      Updated result for the requested test “<bdi>{testName}</bdi>”
    </>
  ) : (
    <>
      Result for the requested test “<bdi>{testName}</bdi>”
    </>
  );
}

function DirectionalText({
  text,
  lang,
  className,
}: {
  text: string;
  lang: Lang;
  className?: string;
}) {
  const fallback = lang === "ar" ? "rtl" : "ltr";
  const { blockDir, lines } = splitDirectionalLines(text, fallback);
  if (lines) {
    return (
      <div className={className} dir={blockDir}>
        {lines.map((line, index) => (
          <span key={index} className="message-text-line" dir={line.dir}>
            {line.text || <br />}
          </span>
        ))}
      </div>
    );
  }
  return (
    <p dir={blockDir} className={className}>
      {text}
    </p>
  );
}

function MessageTestResult({
  parsed,
  lang,
}: {
  parsed: ParsedTestResultMessage;
  lang: Lang;
}) {
  const ar = lang === "ar";
  return (
    <div className="message-test-result">
      <p className="message-test-result-heading">
        <TestResultHeading
          updated={parsed.updated}
          testName={parsed.testName}
          lang={lang}
        />
      </p>
      {parsed.result && (
        <div className="message-test-result-section">
          <strong className="message-test-result-label">
            {ar ? "النتيجة:" : "Result:"}
          </strong>
          <DirectionalText
            text={parsed.result}
            lang={lang}
            className="message-text message-test-result-value"
          />
        </div>
      )}
      {parsed.attachments !== undefined && parsed.attachments > 0 && (
        <p className="message-test-result-attachments">
          <strong>{ar ? "المرفقات:" : "Attachments:"}</strong>{" "}
          <bdi dir="ltr">{parsed.attachments}</bdi>
        </p>
      )}
    </div>
  );
}

/** A live conversation: history, read receipts, typing and the composer. */
function MessageSubjectPicker({
  children,
  value,
  onChange,
  disabled,
  lang,
}: {
  children: Child[];
  value: string;
  onChange: (id: string) => void;
  disabled: boolean;
  lang: Lang;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const ar = lang === "ar";
  const options = [
    { id: "", name: ar ? "استفسار عام" : "General Question" },
    ...children,
  ];
  const selected = Math.max(
    0,
    options.findIndex((option) => option.id === value),
  );
  const last = options.length - 1;
  const active =
    activeIndex === null || disabled ? null : Math.min(activeIndex, last);
  const open = active !== null;
  const activeId = active === null ? undefined : `${id}-option-${active}`;

  useEffect(() => {
    if (disabled) setActiveIndex(null);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setActiveIndex(null);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  useEffect(() => {
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function choose(index: number) {
    onChange(options[index].id);
    setActiveIndex(null);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex(
        active === null ? selected : Math.max(0, Math.min(last, active + step)),
      );
    } else if (
      active !== null &&
      (event.key === "Home" || event.key === "End")
    ) {
      event.preventDefault();
      setActiveIndex(event.key === "Home" ? 0 : last);
    } else if (
      active !== null &&
      (event.key === "Enter" || event.key === " ")
    ) {
      event.preventDefault();
      choose(active);
    } else if (active !== null && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex(null);
    }
  }

  return (
    <div className="message-subject" ref={root}>
      <button
        type="button"
        role="combobox"
        className="message-about"
        aria-labelledby={`${id}-label`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={activeId}
        disabled={disabled}
        onBlur={() => setActiveIndex(null)}
        onClick={(event) => {
          event.currentTarget.focus();
          setActiveIndex(active === null ? selected : null);
        }}
        onKeyDown={onKeyDown}
      >
        <span id={`${id}-label`}>{ar ? "بخصوص" : "About"}</span>
        <bdi>{options[selected].name}</bdi>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      <div
        id={`${id}-list`}
        className="message-subject-list"
        role="listbox"
        aria-labelledby={`${id}-label`}
        hidden={!open}
      >
        {options.map((option, index) => (
          <div
            id={`${id}-option-${index}`}
            key={option.id}
            role="option"
            aria-selected={index === selected}
            data-active={index === active || undefined}
            onPointerDown={(event) => event.preventDefault()}
            onPointerMove={() => setActiveIndex(index)}
            onClick={() => choose(index)}
          >
            <bdi>{option.name}</bdi>
            {index === selected && <Check size={15} aria-hidden="true" />}
          </div>
        ))}
      </div>
    </div>
  );
}

function ConversationThread({
  basePath,
  viewer,
  guardianId,
  canSend,
  scope,
  header,
  intro,
}: {
  basePath: string;
  viewer: Portal;
  guardianId: string;
  canSend: boolean;
  scope?: string | null;
  header?: (detail: Detail | null) => ReactNode;
  intro?: ReactNode | ((detail: Detail | null) => ReactNode);
}) {
  const { lang, actor, notify, online } = useApp();
  const ar = lang === "ar";
  const resource = useResource<Detail>(basePath, "append", {
    applicationScope: scope,
  });
  const detail = resource.data;
  const policy = detail?.policy;
  // The administration's guardian messaging policy narrows the composer; the
  // server enforces the same decision on every send.
  const sendable = canSend && (policy?.canSend ?? true);
  const photosAllowed = policy?.photos ?? true;
  const filesAllowed = policy?.files ?? true;
  const voiceAllowed = policy?.voice ?? true;
  const attachAccept = [
    ...(photosAllowed ? ["image/jpeg", "image/png", "image/webp"] : []),
    ...(filesAllowed ? ["application/pdf"] : []),
  ].join(",");
  const attachLabel =
    photosAllowed && filesAllowed
      ? lang === "ar"
        ? "إرفاق صورة أو ملف PDF"
        : "Attach a Photo or PDF"
      : photosAllowed
        ? lang === "ar"
          ? "إرفاق صورة"
          : "Attach a Photo"
        : lang === "ar"
          ? "إرفاق ملف PDF"
          : "Attach a PDF";
  const [older, setOlder] = useState<Message[]>([]);
  const [olderMore, setOlderMore] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [typing, setTyping] = useState<{ name: string; until: number } | null>(
    null,
  );
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [openVoice, setOpenVoice] = useState<string | null>(null);
  const [patientId, setPatientId] = useState("");
  const [sending, setSending] = useState(false);
  // True while a chosen photo is being resized; sending waits for it.
  const [preparingFile, setPreparingFile] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const lastTyping = useRef(0);
  const readSent = useRef(0);
  const lastAttempt = useRef<{
    key: string;
    body: string;
    file: File | null;
    patientId: string;
  } | null>(null);
  const voiceDraft = file?.type === voiceMessageType ? file : null;
  const { phase, seconds, start, stop, cancel } = useVoiceRecording(
    setFile,
    (issue) => notify(recordingIssues[issue][lang], true),
  );

  useEffect(() => {
    if (!sendable) cancel();
  }, [sendable, cancel]);

  // Working-hours limits open and close the composer on their own schedule.
  const changesAt = policy?.changesAt;
  const reload = resource.reload;
  useEffect(() => {
    if (!changesAt) return;
    const delay = new Date(changesAt).getTime() - Date.now();
    if (!Number.isFinite(delay) || delay > 2 ** 31 - 1) return;
    const timer = setTimeout(reload, Math.max(0, delay) + 1000);
    return () => clearTimeout(timer);
  }, [changesAt, reload]);

  useEffect(() => {
    setOlder([]);
    setOlderMore(null);
    setPending([]);
    setTyping(null);
    setBody("");
    setFile(null);
    setOpenVoice(null);
    setPatientId("");
    lastAttempt.current = null;
    stick.current = true;
    readSent.current = 0;
  }, [basePath]);

  const messages = useMemo(() => {
    const seen = new Set<string>();
    return [...older, ...(detail?.messages || [])].filter((message) =>
      seen.has(message.id) ? false : (seen.add(message.id), true),
    );
  }, [older, detail?.messages]);
  const children = detail?.children || detail?.guardian?.children || [];
  const hasMore = olderMore ?? detail?.hasMore ?? false;
  const lastSeq = detail?.conversation?.lastSeq || 0;

  // Keep the newest message in view unless the reader scrolled up.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && stick.current) element.scrollTop = element.scrollHeight;
  }, [messages.length, pending.length, typing?.name, basePath]);
  // Images load after layout; keep the reader at the newest message.
  const keepLatestInView = () => {
    const element = scroller.current;
    if (element && stick.current) element.scrollTop = element.scrollHeight;
  };
  const onScroll = () => {
    const element = scroller.current;
    if (!element) return;
    stick.current =
      element.scrollHeight - element.scrollTop - element.clientHeight < 80;
  };

  // Read receipts: mark the latest message read while the page is visible.
  const markRead = useCallback(() => {
    if (
      !lastSeq ||
      document.visibilityState !== "visible" ||
      lastSeq <= Math.max(readSent.current, detail?.readSeq || 0)
    )
      return;
    readSent.current = lastSeq;
    void api(
      basePath + "/read",
      "POST",
      { seq: lastSeq },
      undefined,
      undefined,
      { applicationScope: scope, background: true },
    ).catch(() => {
      readSent.current = 0;
    });
  }, [basePath, lastSeq, detail?.readSeq, scope]);
  useEffect(() => {
    markRead();
    document.addEventListener("visibilitychange", markRead);
    window.addEventListener("focus", markRead);
    return () => {
      document.removeEventListener("visibilitychange", markRead);
      window.removeEventListener("focus", markRead);
    };
  }, [markRead]);

  // Typing indicators arrive as live pulses for this guardian's conversation.
  useEffect(() => {
    const listener = (event: Event) => {
      const pulse = (event as CustomEvent<Pulse>).detail;
      if (!pulse || pulse.guardianId !== guardianId) return;
      if (pulse.action === "conversation.typing" && pulse.actorId !== actor?.id)
        setTyping({
          name:
            pulse.portal === "staff" && viewer === "guardian"
              ? pulse.name || (ar ? "فريق العيادة" : "Clinic team")
              : pulse.name || "",
          until: Date.now() + 5000,
        });
      if (pulse.action === "conversation.updated") setTyping(null);
    };
    window.addEventListener("praxisrx-conversation", listener);
    return () => window.removeEventListener("praxisrx-conversation", listener);
  }, [guardianId, actor?.id, viewer, ar]);
  useEffect(() => {
    if (!typing) return;
    const timer = setTimeout(
      () => setTyping(null),
      Math.max(0, typing.until - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [typing]);

  const loadOlder = async () => {
    const first = messages[0];
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    const element = scroller.current;
    const previousHeight = element?.scrollHeight || 0;
    try {
      const page = await api<Detail>(
        `${basePath}${basePath.includes("?") ? "&" : "?"}before=${first.seq}`,
        "GET",
        undefined,
        undefined,
        undefined,
        { applicationScope: scope },
      );
      stick.current = false;
      setOlder((current) => [...page.messages, ...current]);
      setOlderMore(page.hasMore);
      requestAnimationFrame(() => {
        if (element) element.scrollTop += element.scrollHeight - previousHeight;
      });
    } catch (error) {
      notify(errorText(error, lang), true);
    } finally {
      setLoadingOlder(false);
    }
  };

  const signalTyping = () => {
    if (Date.now() - lastTyping.current < 3000) return;
    lastTyping.current = Date.now();
    void api(basePath + "/typing", "POST", {}, undefined, undefined, {
      applicationScope: scope,
      background: true,
    }).catch(() => {});
  };

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    const text = body.trim();
    if (
      (!text && !file) ||
      sending ||
      preparingFile ||
      phase ||
      !sendable ||
      !online
    )
      return;
    const attempt = lastAttempt.current;
    const key =
      attempt?.body === text &&
      attempt.file === file &&
      attempt.patientId === patientId
        ? attempt.key
        : crypto.randomUUID();
    lastAttempt.current = { key, body: text, file, patientId };
    const data = new FormData();
    data.append("body", text);
    if (patientId) data.append("patientId", patientId);
    if (file) data.append("file", file);
    const entry: Pending = {
      key,
      body: text,
      fileName: file?.name,
      voice: !!voiceDraft,
      patientName: children.find((child) => child.id === patientId)?.name,
      createdAt: new Date().toISOString(),
    };
    setPending((current) => [...current, entry]);
    stick.current = true;
    setSending(true);
    try {
      await api(basePath, "POST", data, { "Idempotency-Key": key }, undefined, {
        applicationScope: scope,
      });
      lastAttempt.current = null;
      setBody("");
      setFile(null);
      resource.reload();
    } catch (error) {
      notify(errorText(error, lang), true);
    } finally {
      setPending((current) => current.filter((item) => item.key !== key));
      setSending(false);
      if (!voiceDraft) requestAnimationFrame(() => textarea.current?.focus());
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing &&
      !document.documentElement.hasAttribute("data-finger")
    ) {
      event.preventDefault();
      void send();
    }
  };
  useLayoutEffect(() => {
    const element = textarea.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = Math.min(element.scrollHeight, 160) + "px";
  }, [body]);

  const outgoing = (message: Message) => message.authorPortal === viewer;
  const removeFile = () => {
    setFile(null);
    lastAttempt.current = null;
  };
  const counterpartRead = detail?.counterpartReadSeq || 0;
  type MessageDay = { key: string; createdAt: string; rows: ReactNode[] };
  const days: MessageDay[] = [];
  let currentDay: MessageDay | undefined;
  messages.forEach((message, index) => {
    const day = dayKey(message.createdAt);
    if (day !== currentDay?.key) {
      currentDay = { key: day, createdAt: message.createdAt, rows: [] };
      days.push(currentDay);
    }
    const previous = messages[index - 1];
    const grouped =
      previous &&
      previous.authorId === message.authorId &&
      dayKey(previous.createdAt) === day &&
      new Date(message.createdAt).getTime() -
        new Date(previous.createdAt).getTime() <
        5 * 60 * 1000;
    const out = outgoing(message);
    const author = personName(lang, message.authorName, message.authorNameEn);
    const showAuthor =
      !grouped && (!out || (viewer === "staff" && !message.own)) && !!author;
    const seen = out && counterpartRead >= message.seq;
    currentDay.rows.push(
      <div
        key={message.id}
        className="message-row"
        data-direction={out ? "out" : "in"}
        data-grouped={grouped || undefined}
      >
        <article
          className="message-bubble"
          aria-label={`${author} ${clock(message.createdAt, lang)}`}
        >
          {showAuthor && (
            <header className="message-author">
              <bdi>{author}</bdi>
              {message.authorPortal === "staff" && viewer === "guardian" && (
                <span> · {ar ? "فريق العيادة" : "Clinic team"}</span>
              )}
            </header>
          )}
          {message.patientName && (
            <span className="message-child">
              {ar ? "بخصوص: " : "About: "}
              <bdi>{message.patientName}</bdi>
            </span>
          )}
          {message.file &&
            (message.file.mediaType === voiceMessageType ? (
              <VoiceAttachment
                file={message.file}
                path={`${basePath}/files/${message.file.id}`}
                scope={scope}
                ar={ar}
                open={openVoice === message.id}
                onOpen={() => setOpenVoice(message.id)}
                onLoad={keepLatestInView}
              />
            ) : (
              <Attachment
                file={message.file}
                path={`${basePath}/files/${message.file.id}`}
                scope={scope}
                lang={lang}
                onLoad={keepLatestInView}
              />
            ))}
          {(() => {
            const testResult =
              message.authorPortal === "guardian" && message.body
                ? parseGuardianTestResultMessage(message.body)
                : null;
            if (testResult)
              return <MessageTestResult parsed={testResult} lang={lang} />;
            return (
              message.body && (
                <DirectionalText
                  text={message.body}
                  lang={lang}
                  className="message-text"
                />
              )
            );
          })()}
          {!!message.testFiles?.length && (
            <div className="message-test-files">
              {message.testFiles.map((file) => (
                <Attachment
                  key={file.id}
                  file={file}
                  path={`${basePath}/files/${message.id}/test-files/${file.id}`}
                  scope={scope}
                  lang={lang}
                  onLoad={keepLatestInView}
                />
              ))}
            </div>
          )}
          <footer className="message-meta">
            <time dateTime={message.createdAt}>
              {clock(message.createdAt, lang)}
            </time>
            {out &&
              (seen ? (
                <CheckCheck
                  size={15}
                  className="message-seen"
                  aria-label={ar ? "تمت القراءة" : "Seen"}
                />
              ) : (
                <Check size={15} aria-label={ar ? "تم الإرسال" : "Sent"} />
              ))}
          </footer>
        </article>
      </div>,
    );
  });
  const rows: ReactNode[] = days.map((day) => (
    <div className="message-day-group" key={day.key}>
      <div className="message-day" role="separator">
        <span>{dayLabel(day.createdAt, lang)}</span>
      </div>
      {day.rows}
    </div>
  ));
  for (const item of pending)
    rows.push(
      <div
        key={item.key}
        className="message-row"
        data-direction="out"
        data-pending
      >
        <article className="message-bubble">
          {item.patientName && (
            <span className="message-child">
              {ar ? "بخصوص: " : "About: "}
              <bdi>{item.patientName}</bdi>
            </span>
          )}
          {item.fileName && (
            <span className="message-file" data-pending>
              <span className="message-file-icon" aria-hidden="true">
                {item.voice ? <Mic size={18} /> : <Paperclip size={18} />}
              </span>
              <span>
                <strong dir="auto">
                  {item.voice
                    ? ar
                      ? "رسالة صوتية"
                      : "Voice Message"
                    : item.fileName}
                </strong>
              </span>
            </span>
          )}
          {item.body && (
            <DirectionalText
              text={item.body}
              lang={lang}
              className="message-text"
            />
          )}
          <footer className="message-meta">
            <time>{clock(item.createdAt, lang)}</time>
            <Clock3 size={14} aria-label={ar ? "جارٍ الإرسال" : "Sending"} />
          </footer>
        </article>
      </div>,
    );

  const disabled = !sendable || !online || sending;
  const recordAction =
    phase === "recording"
      ? ar
        ? "إيقاف التسجيل"
        : "Stop Recording"
      : ar
        ? "تسجيل رسالة صوتية"
        : "Record Voice Message";
  const cancelAction = ar ? "إلغاء التسجيل" : "Cancel Recording";
  const removeVoiceAction = ar
    ? "إزالة الرسالة الصوتية"
    : "Remove Voice Message";
  return (
    <section
      className="message-thread"
      aria-label={ar ? "المحادثة" : "Conversation"}
    >
      {header?.(detail)}
      <div
        className="message-scroll"
        ref={scroller}
        onScroll={onScroll}
        aria-live="polite"
        aria-busy={resource.loading || undefined}
      >
        {hasMore && (
          <button
            type="button"
            className="message-older"
            onClick={loadOlder}
            disabled={loadingOlder}
          >
            {loadingOlder
              ? ar
                ? "جارٍ التحميل…"
                : "Loading…"
              : ar
                ? "عرض الرسائل الأقدم"
                : "Show Earlier Messages"}
          </button>
        )}
        {resource.error ? (
          <div className="message-empty" role="alert">
            <p>{resource.error}</p>
            <button type="button" onClick={resource.reload}>
              {ar ? "إعادة المحاولة" : "Try Again"}
            </button>
          </div>
        ) : !resource.loading && !messages.length && !pending.length ? (
          <div className="message-empty">
            {typeof intro === "function" ? intro(detail || null) : intro}
          </div>
        ) : (
          rows
        )}
        {typing && (
          <div className="message-row" data-direction="in">
            <div className="message-typing" aria-live="polite">
              <span className="message-typing-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              {typing.name
                ? ar
                  ? `${typing.name} يكتب الآن…`
                  : `${typing.name} is typing…`
                : ar
                  ? "يكتب الآن…"
                  : "Typing…"}
            </div>
          </div>
        )}
      </div>
      {sendable && viewer === "staff" && policy?.mode === "readOnly" && (
        <p className="message-policy-note" role="note">
          {ar
            ? "ولي الأمر لا يستطيع الرد حاليًا؛ المراسلة في بوابته للقراءة فقط."
            : "The guardian cannot reply right now; messaging in their portal is read-only."}
        </p>
      )}
      {sendable ? (
        <form className="message-composer" onSubmit={send}>
          {phase && (
            <div className="message-voice-bar">
              <span className="message-recording-status">
                {phase === "recording" && <i aria-hidden="true" />}
                <span role="status">
                  {phase === "opening"
                    ? ar
                      ? "جارٍ فتح الميكروفون…"
                      : "Opening microphone…"
                    : phase === "finishing"
                      ? ar
                        ? "جارٍ تجهيز التسجيل…"
                        : "Preparing recording…"
                      : ar
                        ? "جارٍ التسجيل"
                        : "Recording"}
                </span>
                {phase !== "opening" && (
                  <span role="timer" dir="ltr">
                    {voiceTime(seconds)}
                  </span>
                )}
              </span>
              <button
                type="button"
                className="message-icon-button"
                onClick={cancel}
                aria-label={cancelAction}
                data-tooltip={cancelAction}
              >
                <X size={19} aria-hidden="true" />
              </button>
            </div>
          )}
          {voiceDraft && (
            <div className="message-voice-bar">
              <VoiceDraft file={voiceDraft} ar={ar} />
              <button
                type="button"
                className="message-icon-button"
                onClick={removeFile}
                disabled={sending}
                aria-label={removeVoiceAction}
                data-tooltip={removeVoiceAction}
              >
                <X size={19} aria-hidden="true" />
              </button>
            </div>
          )}
          {(children.length > 0 || (file && !voiceDraft)) && (
            <div className="message-composer-context">
              {children.length > 0 && (
                <MessageSubjectPicker
                  children={children}
                  value={patientId}
                  onChange={setPatientId}
                  disabled={disabled}
                  lang={lang}
                />
              )}
              {file && !voiceDraft && (
                <span className="message-attachment-chip">
                  <Paperclip size={15} aria-hidden="true" />
                  <span dir="auto" title={file.name}>
                    {file.name}
                  </span>
                  <button
                    type="button"
                    data-action="delete"
                    onClick={removeFile}
                    disabled={sending}
                    aria-label={ar ? "إزالة المرفق" : "Remove Attachment"}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                </span>
              )}
            </div>
          )}
          <div className="message-composer-row">
            <input
              ref={fileInput}
              type="file"
              hidden
              accept={attachAccept}
              onChange={async (event) => {
                const picked = event.target.files?.[0];
                event.target.value = "";
                if (!picked) return;
                setPreparingFile(true);
                const chosen = await prepareMessagePhoto(picked).finally(() =>
                  setPreparingFile(false),
                );
                if (chosen.size > 25 * 1024 * 1024) {
                  notify(
                    ar
                      ? "اختر ملفاً لا يزيد عن 25 ميجابايت"
                      : "Choose a file up to 25 MB",
                    true,
                  );
                  return;
                }
                lastAttempt.current = null;
                setFile(chosen);
              }}
            />
            <div
              className="message-field"
              data-disabled={disabled || undefined}
            >
              {(photosAllowed || filesAllowed) && (
                <button
                  type="button"
                  className="message-icon-button"
                  onClick={() => fileInput.current?.click()}
                  disabled={disabled || !!phase || !!voiceDraft}
                  aria-label={attachLabel}
                  data-tooltip={attachLabel}
                >
                  <Paperclip size={20} />
                </button>
              )}
              <textarea
                ref={textarea}
                rows={1}
                dir="auto"
                value={body}
                maxLength={4000}
                disabled={disabled}
                aria-label={ar ? "نص الرسالة" : "Message"}
                placeholder={
                  online
                    ? ar
                      ? "اكتب رسالتك…"
                      : "Write a message…"
                    : ar
                      ? "لا يوجد اتصال بخادم العيادة"
                      : "Not connected to the clinic server"
                }
                onChange={(event) => {
                  setBody(event.target.value);
                  if (event.target.value.trim()) signalTyping();
                }}
                onKeyDown={onKeyDown}
              />
              {voiceAllowed && (
                <button
                  type="button"
                  className="message-icon-button"
                  data-recording={phase === "recording" || undefined}
                  onClick={phase === "recording" ? stop : start}
                  disabled={
                    phase
                      ? phase !== "recording"
                      : disabled || !!file || preparingFile
                  }
                  aria-label={recordAction}
                  data-tooltip={recordAction}
                >
                  {phase === "recording" ? (
                    <Square size={18} fill="currentColor" aria-hidden="true" />
                  ) : (
                    <Mic size={20} aria-hidden="true" />
                  )}
                </button>
              )}
            </div>
            <button
              type="submit"
              className="message-send"
              disabled={
                disabled || !!phase || preparingFile || (!body.trim() && !file)
              }
              aria-label={ar ? "إرسال" : "Send"}
            >
              <SendHorizontal size={20} />
            </button>
          </div>
          <small className="message-hint">
            {ar
              ? "اضغط Enter للإرسال و Shift+Enter لسطر جديد"
              : "Press Enter to send, Shift+Enter for a new line"}
          </small>
        </form>
      ) : (
        <p className="message-readonly" data-reason={policy?.reason}>
          {readOnlyText(
            canSend ? policy?.reason : undefined,
            viewer,
            policy?.changesAt,
            lang,
          )}
        </p>
      )}
    </section>
  );
}

/**
 * On phones and tablets the chat fills the space between its top edge and the
 * bottom tab bar, so the composer always stays visible above it.
 */
function useTouchFill() {
  const ref = useRef<HTMLDivElement>(null);
  const device = useDeviceClass();
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || device === "desktop") return;
    let frame = 0;
    let settleTimer = 0;
    const fit = () => {
      const vv = window.visualViewport;
      const viewportBottom = vv ? vv.offsetTop + vv.height : innerHeight;
      const keyboardOpen = vv ? vv.height < innerHeight - 120 : false;
      const tabBar = !keyboardOpen
        ? document.querySelector<HTMLElement>(".touch-nav")
        : null;
      const bottom = tabBar
        ? Math.min(viewportBottom, tabBar.getBoundingClientRect().top)
        : viewportBottom;
      const top = element.getBoundingClientRect().top;
      const available = Math.floor(bottom - top - 8);
      element.style.height = Math.max(180, available) + "px";
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    fit();
    // Re-measure after .workspace-main[data-touch-enter] (240ms translateY) settles.
    settleTimer = window.setTimeout(schedule, 260);
    const observer = new ResizeObserver(schedule);
    for (const selector of [
      ".system-header",
      ".touch-nav",
      ".offline-banner",
    ]) {
      const node = document.querySelector(selector);
      if (node) observer.observe(node);
    }
    addEventListener("resize", schedule);
    addEventListener("orientationchange", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(settleTimer);
      observer.disconnect();
      removeEventListener("resize", schedule);
      removeEventListener("orientationchange", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
      element.style.height = "";
    };
  }, [device]);
  return ref;
}

/** The guardian's single conversation with the clinic team. */
function GuardianMessages() {
  const { lang, actor } = useApp();
  const ar = lang === "ar";
  const fill = useTouchFill();
  return (
    <div className="messages-app" data-portal="guardian" ref={fill}>
      <ConversationThread
        key={actor?.id}
        basePath="/guardian/messages"
        viewer="guardian"
        guardianId={actor?.id || ""}
        canSend
        header={() => (
          <header className="message-thread-header">
            <Avatar name="" tone="clinic" size="large" />
            <div className="message-thread-title">
              <strong>{ar ? "فريق العيادة" : "Clinic Team"}</strong>
              <small>
                {ar
                  ? "يرد عليك الطبيب أو فريق الاستقبال خلال مواعيد العمل"
                  : "A doctor or the reception team replies during working hours"}
              </small>
            </div>
          </header>
        )}
        intro={(detail) => {
          const attach =
            (detail?.policy?.photos ?? true) || (detail?.policy?.files ?? true);
          return (
            <>
              <span className="message-illustration" aria-hidden="true">
                <MessagesSquare size={34} />
              </span>
              <strong>
                {ar ? "راسل فريق العيادة" : "Message the Clinic Team"}
              </strong>
              <p>
                {ar
                  ? attach
                    ? "اسأل عن المواعيد أو الأدوية أو النتائج، وأرفق صورة أو ملف PDF عند الحاجة. للحالات الطارئة اتصل بالعيادة أو توجه إلى أقرب طوارئ."
                    : "اسأل عن المواعيد أو الأدوية أو النتائج. للحالات الطارئة اتصل بالعيادة أو توجه إلى أقرب طوارئ."
                  : attach
                    ? "Ask about appointments, medicines or results, and attach a photo or PDF when needed. For emergencies, call the clinic or go to the nearest emergency department."
                    : "Ask about appointments, medicines or results. For emergencies, call the clinic or go to the nearest emergency department."}
              </p>
            </>
          );
        }}
      />
    </div>
  );
}

const filters = [
  { id: "all", ar: "الكل", en: "All" },
  { id: "awaiting", ar: "بانتظار الرد", en: "Awaiting Reply" },
  { id: "unread", ar: "غير مقروءة", en: "Unread" },
] as const;

function useDebounced<T>(value: T, delay: number) {
  const [current, setCurrent] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setCurrent(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return current;
}

function GuardianPicker({
  scope,
  onPick,
  onClose,
}: {
  scope?: string | null;
  onPick: (guardian: Guardian) => void;
  onClose: () => void;
}) {
  const { lang } = useApp();
  const ar = lang === "ar";
  const [search, setSearch] = useState("");
  const query = useDebounced(search.trim(), 300);
  const results = useResource<Guardian[]>(
    "/staff/messages/guardians?q=" + encodeURIComponent(query),
    "append",
    { applicationScope: scope, keepPreviousDataFor: "message-guardians" },
  );
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return (
    <div
      className="message-picker"
      role="dialog"
      aria-label={ar ? "رسالة جديدة" : "New Message"}
    >
      <div className="message-picker-head">
        <strong>{ar ? "رسالة جديدة" : "New Message"}</strong>
        <button
          type="button"
          className="message-icon-button"
          onClick={onClose}
          aria-label={ar ? "إغلاق" : "Close"}
        >
          <X size={18} />
        </button>
      </div>
      <label className="message-search">
        <Search size={17} aria-hidden="true" />
        <input
          type="search"
          autoFocus={!document.documentElement.hasAttribute("data-finger")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={
            ar ? "اسم ولي الأمر أو الطفل أو الهاتف" : "Guardian, child or phone"
          }
          aria-label={ar ? "البحث عن ولي أمر" : "Find a Guardian"}
        />
      </label>
      <ul className="message-picker-list">
        {(results.data || []).map((guardian) => {
          const name = personName(lang, guardian.name, guardian.nameEn);
          return (
            <li key={guardian.id}>
              <button type="button" onClick={() => onPick(guardian)}>
                <Avatar name={name} guardian={guardian} />
                <span>
                  <strong>{name}</strong>
                  <small>
                    {guardian.children
                      .map((child) => child.name)
                      .join(ar ? "، " : ", ")}
                    {guardian.phone ? ` · ${guardian.phone}` : ""}
                  </small>
                </span>
              </button>
            </li>
          );
        })}
        {results.data && !results.data.length && (
          <li className="message-picker-empty">
            {ar
              ? "لا يوجد ولي أمر موثّق مطابق للبحث"
              : "No verified guardian matches this search"}
          </li>
        )}
      </ul>
    </div>
  );
}

/** The clinic team's shared inbox of guardian conversations. */
function StaffMessages() {
  const { lang, actor, applicationScope, online } = useApp();
  const ar = lang === "ar";
  const role = useWorkspaceShellRole();
  const level = messagingLevel(actor, messagesScope(role));
  const scope = applicationScope;
  const [filter, setFilter] = useState<(typeof filters)[number]["id"]>("all");
  const [search, setSearch] = useState("");
  const query = useDebounced(search.trim(), 300);
  const [selected, setSelected] = useState<Guardian | null>(null);
  const [picking, setPicking] = useState(false);
  const fill = useTouchFill();
  const inbox = useResource<InboxItem[]>(
    `/staff/messages?filter=${filter}${query ? "&q=" + encodeURIComponent(query) : ""}`,
    "append",
    { applicationScope: scope, keepPreviousDataFor: "message-inbox" },
  );
  const Back = ar ? ArrowRight : ArrowLeft;
  const items = inbox.data || [];

  return (
    <div
      ref={fill}
      className="messages-app"
      data-portal="staff"
      data-selected={selected ? "true" : undefined}
    >
      <aside
        className="message-inbox"
        aria-label={ar ? "صندوق الرسائل" : "Inbox"}
      >
        <div className="message-inbox-head">
          <div className="message-inbox-title">
            <h2>{ar ? "المحادثات" : "Conversations"}</h2>
            {level >= 2 && (
              <button
                type="button"
                className="message-new"
                onClick={() => setPicking(true)}
                disabled={!online}
              >
                <MessageSquarePlus size={18} aria-hidden="true" />
                {ar ? "رسالة جديدة" : "New Message"}
              </button>
            )}
          </div>
          <label className="message-search">
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={
                ar
                  ? "ابحث بولي الأمر أو المريض أو الهاتف"
                  : "Search guardian, child or phone"
              }
              aria-label={ar ? "البحث في المحادثات" : "Search Conversations"}
            />
          </label>
        </div>
        <div
          className="message-filters"
          role="tablist"
          aria-label={ar ? "تصفية المحادثات" : "Filter Conversations"}
        >
          {filters.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {ar ? item.ar : item.en}
            </button>
          ))}
        </div>
        {picking && (
          <GuardianPicker
            scope={scope}
            onClose={() => setPicking(false)}
            onPick={(guardian) => {
              setSelected(guardian);
              setPicking(false);
            }}
          />
        )}
        <ul className="message-inbox-list">
          {items.map((item) => {
            const name = personName(
              lang,
              item.guardian.name,
              item.guardian.nameEn,
            );
            const preview = item.lastMessage;
            const author =
              preview?.authorPortal === "staff"
                ? ar
                  ? "العيادة: "
                  : "Clinic: "
                : "";
            const testResultPreview =
              preview?.authorPortal === "guardian" && preview.body
                ? parseGuardianTestResultPreview(preview.body)
                : null;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className="message-inbox-item"
                  aria-current={selected?.id === item.guardian.id || undefined}
                  data-unread={item.unread > 0 || undefined}
                  onClick={() => setSelected(item.guardian)}
                >
                  <Avatar name={name} guardian={item.guardian} />
                  <span className="message-inbox-copy">
                    <span className="message-inbox-line">
                      <strong>{name}</strong>
                      <time dateTime={item.lastMessageAt}>
                        {listTime(item.lastMessageAt, lang)}
                      </time>
                    </span>
                    <span className="message-inbox-line">
                      {testResultPreview ? (
                        <span className="message-inbox-preview">
                          <TestResultHeading
                            updated={testResultPreview.updated}
                            testName={testResultPreview.testName}
                            lang={lang}
                          />
                          {testResultPreview.result ? (
                            <>
                              {" · "}
                              {ar ? "النتيجة: " : "Result: "}
                              <bdi>
                                {testResultPreview.result
                                  .replace(/\s+/g, " ")
                                  .trim()}
                              </bdi>
                            </>
                          ) : testResultPreview.attachments !== undefined &&
                            testResultPreview.attachments > 0 ? (
                            <>
                              {" · "}
                              {ar ? "المرفقات: " : "Attachments: "}
                              <bdi dir="ltr">
                                {testResultPreview.attachments}
                              </bdi>
                            </>
                          ) : null}
                        </span>
                      ) : author || !preview?.body ? (
                        <span className="message-inbox-preview">
                          {author}
                          {preview?.body ? (
                            <bdi>{preview.body}</bdi>
                          ) : preview?.fileMediaType === voiceMessageType ? (
                            ar ? (
                              "رسالة صوتية"
                            ) : (
                              "Voice Message"
                            )
                          ) : preview?.fileName ? (
                            <>
                              {ar ? "📎 مرفق: " : "📎 Attachment: "}
                              <bdi>{preview.fileName}</bdi>
                            </>
                          ) : (
                            ""
                          )}
                        </span>
                      ) : (
                        <span
                          className="message-inbox-preview"
                          dir={textDirection(
                            preview.body,
                            ar ? "rtl" : "ltr",
                          )}
                        >
                          {preview.body}
                        </span>
                      )}
                      {item.unread > 0 ? (
                        <span
                          className="message-unread"
                          aria-label={
                            ar
                              ? `${item.unread} غير مقروءة`
                              : `${item.unread} unread`
                          }
                        >
                          {item.unread}
                        </span>
                      ) : item.awaitingReply ? (
                        <span className="message-awaiting">
                          {ar ? "بانتظار الرد" : "Awaiting"}
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          {!inbox.loading && !inbox.error && !items.length && (
            <li className="message-inbox-empty">
              <span className="message-illustration" aria-hidden="true">
                <Inbox size={26} />
              </span>
              <span>
                {query || filter !== "all"
                  ? ar
                    ? "لا توجد محادثات مطابقة"
                    : "No matching conversations"
                  : ar
                    ? "لا توجد رسائل من أولياء الأمور بعد"
                    : "No guardian messages yet"}
              </span>
            </li>
          )}
          {inbox.error && (
            <li className="message-inbox-empty" role="alert">
              <span>{inbox.error}</span>
              <button type="button" onClick={inbox.reload}>
                {ar ? "إعادة المحاولة" : "Try Again"}
              </button>
            </li>
          )}
        </ul>
      </aside>
      {selected ? (
        <ConversationThread
          key={selected.id}
          basePath={`/staff/messages/${selected.id}`}
          viewer="staff"
          guardianId={selected.id}
          canSend={level >= 2}
          scope={scope}
          header={(detail) => {
            const guardian = detail?.guardian || selected;
            const name = personName(lang, guardian.name, guardian.nameEn);
            const phone = guardian.phone?.trim();
            return (
              <header className="message-thread-header">
                <button
                  type="button"
                  className="message-icon-button message-back"
                  onClick={() => setSelected(null)}
                  aria-label={
                    ar ? "العودة إلى المحادثات" : "Back to Conversations"
                  }
                >
                  <Back size={20} />
                </button>
                <Avatar name={name} size="large" guardian={guardian} />
                <div className="message-thread-title">
                  <strong title={name}>{name}</strong>
                  {phone && (
                    <span className="message-thread-phone">
                      <Phone size={12} aria-hidden="true" />
                      <bdi dir="ltr">{phone}</bdi>
                    </span>
                  )}
                  {!guardian.active && (
                    <small>
                      <span className="message-awaiting">
                        {ar ? "الحساب موقوف" : "Account Inactive"}
                      </span>
                    </small>
                  )}
                </div>
                {guardian.children.length > 0 && (
                  <div
                    className="message-children"
                    role="group"
                    aria-label={ar ? "المرضى المرتبطون" : "Linked Patients"}
                    tabIndex={0}
                  >
                    {guardian.children.map((child) => (
                      <span key={child.id} className="message-child">
                        {child.name}
                      </span>
                    ))}
                  </div>
                )}
              </header>
            );
          }}
          intro={
            <>
              <span className="message-illustration" aria-hidden="true">
                <MessagesSquare size={34} />
              </span>
              <strong>{ar ? "ابدأ المحادثة" : "Start the Conversation"}</strong>
              <p>
                {ar
                  ? "ستصل رسالتك إلى ولي الأمر فوراً في بوابته، مع إشعار بها."
                  : "Your message reaches the guardian's portal instantly, with a notification."}
              </p>
            </>
          }
        />
      ) : (
        <section className="message-thread message-placeholder">
          <span className="message-illustration" aria-hidden="true">
            <MessagesSquare size={40} />
          </span>
          <strong>{ar ? "رسائل أولياء الأمور" : "Guardian Messages"}</strong>
          <p>
            {ar
              ? "اختر محادثة من القائمة للرد، أو ابدأ رسالة جديدة لولي أمر موثّق."
              : "Choose a conversation to reply, or start a new message to a verified guardian."}
          </p>
        </section>
      )}
    </div>
  );
}

export function Messages() {
  const { actor } = useApp();
  return actor?.portal === "guardian" ? (
    <GuardianMessages />
  ) : (
    <StaffMessages />
  );
}
