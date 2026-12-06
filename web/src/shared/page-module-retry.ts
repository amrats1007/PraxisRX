import { lazy, type ComponentType } from "react";
import { loadPageStyles, pageModules } from "./page-styles";

type Entry = {
  file: string;
  name?: string;
  isDynamicEntry?: boolean;
  imports?: string[];
  css?: string[];
};
const recovered = new Map<string, Promise<Record<string, unknown>>>();

function assetURL(file: string) {
  if (!/^assets\/[^/]+\.(?:js|css)$/.test(file))
    throw new Error("Invalid page asset");
  const url = new URL("/" + file, location.origin);
  url.searchParams.set("page-retry", crypto.randomUUID());
  return url;
}

async function recoverModule(name: string) {
  if (import.meta.env.DEV) {
    // Pages live in feature folders; the dev server publishes each one's path.
    const file = Object.hasOwn(pageModules, name) ? pageModules[name] : undefined;
    if (!file) throw new Error("Invalid page module");
    const url = new URL(file, location.origin);
    url.searchParams.set("page-retry", crypto.randomUUID());
    return import(/* @vite-ignore */ url.href);
  }
  const response = await fetch("/.vite/manifest.json", {
    cache: "no-store",
    credentials: "same-origin",
  });
  if (!response.ok) throw new Error("Page catalogue unavailable");
  const manifest = (await response.json()) as Record<string, Entry>;
  // A tab can outlive a deployment. Retry its exact build; importing a newer
  // entry would create a second application/context graph in the old page.
  if ("/" + manifest["index.html"]?.file !== new URL(import.meta.url).pathname)
    throw new Error("Application build changed; reload required");
  const found = Object.entries(manifest).find(
    ([, entry]) => entry.name === name && entry.isDynamicEntry,
  );
  if (!found) throw new Error("Page module unavailable");
  const styles = new Set<string>();
  const visited = new Set<string>();
  function collect(key: string) {
    if (visited.has(key)) return;
    visited.add(key);
    const entry = manifest[key];
    entry?.css?.forEach((file) => styles.add(file));
    entry?.imports?.forEach(collect);
  }
  collect(found[0]);
  await Promise.all(
    [...styles].map(async (file) => {
      const url = assetURL(file);
      if (
        [
          ...document.querySelectorAll<HTMLLinkElement>(
            'link[rel="stylesheet"]',
          ),
        ].some(
          (link) => new URL(link.href).pathname === url.pathname && link.sheet,
        )
      )
        return;
      await new Promise<void>((resolve, reject) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = url.href;
        link.onload = () => resolve();
        link.onerror = () => {
          link.remove();
          reject(new Error("Page stylesheet unavailable"));
        };
        document.head.append(link);
      });
    }),
  );
  // A failed module can remain in the browser's module map across reloads.
  // One fresh same-origin URL retries the exact build, including its styles.
  return import(/* @vite-ignore */ assetURL(found[1].file).href);
}

async function retry<T>(load: () => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await load();
    } catch (error) {
      if (attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
    }
  }
}

export function lazyPage<T extends ComponentType<any>>(
  name: string,
  exportName: string,
  load: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    const styles = loadPageStyles(name).catch(() =>
      retry(() => loadPageStyles(name, true)),
    );
    const component = load().catch(async () => {
      let page = recovered.get(name);
      if (!page) {
        page = retry(() => recoverModule(name)).catch((error) => {
          recovered.delete(name);
          throw error;
        });
        recovered.set(name, page);
      }
      const module = await page;
      const recoveredComponent = module[exportName];
      if (!recoveredComponent) throw new Error("Page export unavailable");
      return { default: recoveredComponent as T };
    });
    const [loaded] = await Promise.all([component, styles]);
    return loaded;
  });
}
