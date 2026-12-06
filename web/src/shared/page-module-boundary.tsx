import { Component, Suspense, type ReactNode } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { useApp } from "./ui";
import { loadingDataText } from "./i18n";
import { ResourceLoadingText } from "./resource-loading-boundary";

export function PageModuleLoading() {
  const { lang } = useApp();
  // Own feedback for the visible navigation, not the unabortable import
  // promise: leaving a pending page must release its loading presentation.
  return (
    <ResourceLoadingText>{loadingDataText(lang === "ar")}</ResourceLoadingText>
  );
}

class ModuleErrorBoundary extends Component<
  {
    children: ReactNode;
    resetKey: string;
    ar: boolean;
  },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(previous: Readonly<{ resetKey: string }>) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey)
      this.setState({ failed: false });
  }
  render() {
    if (this.state.failed)
      return (
        <div className="state error page-module-error" role="alert">
          <AlertCircle aria-hidden="true" />
          <div className="state-error-copy">
            <strong>
              {this.props.ar ? "تعذر تحميل الصفحة" : "Page Could Not Load"}
            </strong>
            <span>
              {this.props.ar
                ? "تحقق من الاتصال ثم أعد تحميل التطبيق."
                : "Check the connection and reload the application."}
            </span>
          </div>
          <button type="button" onClick={() => window.location.reload()}>
            <RefreshCw size={16} aria-hidden="true" />
            {this.props.ar ? "إعادة تحميل التطبيق" : "Reload Application"}
          </button>
        </div>
      );
    return this.props.children;
  }
}

export function PageModuleBoundary({
  children,
  resetKey,
}: {
  children: ReactNode;
  resetKey: string;
}) {
  const { lang } = useApp();
  return (
    <ModuleErrorBoundary resetKey={resetKey} ar={lang === "ar"}>
      <Suspense fallback={<PageModuleLoading />}>{children}</Suspense>
    </ModuleErrorBoundary>
  );
}
