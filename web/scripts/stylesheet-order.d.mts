export function importSignature(source: string): string;
export function stylesheetOrder(srcDirectory: string): string[];
export function stylesheetPlan(srcDirectory: string): {
  initial: string[];
  deferred: string[][];
  pages: Record<string, number[]>;
};
/** Lazily loaded page modules by name, as paths relative to src/. */
export function pageModules(srcDirectory: string): Record<string, string>;
