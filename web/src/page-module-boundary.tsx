import { Component, Suspense, type ReactNode } from "react";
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
        <div role="alert">
          <p>
            {this.props.ar
              ? "تعذر تحميل الصفحة. تحقق من الاتصال ثم أعد تحميل التطبيق."
              : "The page could not load. Check the connection and reload the application."}
          </p>
          <button type="button" onClick={() => window.location.reload()}>
            {this.props.ar ? "إعادة تحميل التطبيق" : "Reload application"}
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
