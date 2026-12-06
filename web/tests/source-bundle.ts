import { fileURLToPath } from "node:url";

const stub = fileURLToPath(new URL("./stubs/vite-virtual-module.ts", import.meta.url));

/**
 * esbuild options for specs that bundle application source. esbuild cannot
 * resolve Vite's virtual modules, and any module that reaches the page loader
 * (for example through auth.tsx) imports one.
 */
export const sourceAliases = {
  "virtual:praxisrx-page-styles": stub,
  "virtual:praxisrx-stylesheets": stub,
};
