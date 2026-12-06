/// <reference types="vite/client" />

// Shared stylesheets and on-demand additions in their fixed cascade order.
declare module "virtual:praxisrx-stylesheets" {}
declare module "virtual:praxisrx-page-styles" {
  const pages: Readonly<Record<string, ReadonlyArray<readonly [number, string]>>>;
  export default pages;
  /** Development only: lazily loaded page modules by name, as served paths. */
  export const modules: Readonly<Record<string, string>>;
}
