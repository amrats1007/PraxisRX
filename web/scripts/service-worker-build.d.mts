export const PUBLIC_SHELL: string[];
export type ServiceWorkerBuild = {
  id: string;
  assets: { path: string; bytes: number; sha256: string }[];
  manifest: Record<string, unknown>;
};
export function createServiceWorkerBuild(
  source: string,
  files: Map<string, Uint8Array>,
): { source: string; build: ServiceWorkerBuild };
export function writeServiceWorkerBuild(
  directory: string,
): Promise<ServiceWorkerBuild>;
