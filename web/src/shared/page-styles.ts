import pages from "virtual:praxisrx-page-styles";

export { modules as pageModules } from "virtual:praxisrx-page-styles";

const pendingStyles = new Map<number, Promise<void>>();

function insertPageStyle(order: number, href: string, retry: boolean) {
  return new Promise<void>((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    const url = new URL(href, location.href);
    if (retry) url.searchParams.set("page-retry", crypto.randomUUID());
    link.href = url.href;
    link.dataset.pageStyleOrder = String(order);
    link.onload = () => resolve();
    link.onerror = () => {
      link.remove();
      pendingStyles.delete(order);
      reject(new Error("Page stylesheet unavailable"));
    };
    const followingLink = [
      ...document.head.querySelectorAll<HTMLLinkElement>("link[data-page-style-order]"),
    ].find((other) => Number(other.dataset.pageStyleOrder) > order);
    document.head.insertBefore(link, followingLink ?? null);
  });
}

export function loadPageStyles(name: string, retry = false) {
  return Promise.all((pages[name] ?? []).map(([order, href]) => {
    let pending = pendingStyles.get(order);
    if (!pending) {
      pending = insertPageStyle(order, href, retry);
      pendingStyles.set(order, pending);
    }
    return pending;
  }));
}
