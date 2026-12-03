/*
 * GitHub Pages only. `tsconfig.pages.json` maps `@ribaldry/ngx-type-drift/serve`
 * to this file, so the hosted demo bundles the ACTIVE runtime on purpose.
 *
 * Pages has no dev-server, so there is no `/__type-drift/config` endpoint
 * and no terminal. Instead, `generate-config.mjs` writes the same runtime
 * config (rules plus generated JSON Schemas) to `type-drift-config.json` at
 * build time, and this shim loads it from there.
 *
 * Real apps never need this: they import `@ribaldry/ngx-type-drift/serve`,
 * which is an empty stub in every `ng build`.
 */
import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import type { TypeDriftOptions, TypeDriftRuntimeConfig } from '@ribaldry/ngx-type-drift';
import {
  provideTypeDrift as provideActiveTypeDrift,
  TYPE_DRIFT_CONFIG_LOADER,
} from '@ribaldry/ngx-type-drift/serve-active';

export type { DriftError, DriftReport, TypeDriftOptions } from '@ribaldry/ngx-type-drift';
export { TYPE_DRIFT_ACTIVE, typeDriftInterceptors } from '@ribaldry/ngx-type-drift/serve-active';

export function provideTypeDrift(options: TypeDriftOptions = {}): EnvironmentProviders {
  return makeEnvironmentProviders([
    provideActiveTypeDrift({ ...options, reportToTerminal: false }),
    { provide: TYPE_DRIFT_CONFIG_LOADER, useValue: loadStaticConfig },
  ]);
}

async function loadStaticConfig(): Promise<TypeDriftRuntimeConfig | null> {
  try {
    const res = await fetch(new URL('type-drift-config.json', document.baseURI));
    return res.ok ? ((await res.json()) as TypeDriftRuntimeConfig) : null;
  } catch {
    return null;
  }
}
