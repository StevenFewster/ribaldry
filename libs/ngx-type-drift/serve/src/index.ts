/*
 * ngx-type-drift/serve: the INACTIVE stub.
 *
 * This is what every `ng build` sees: an empty interceptor list and an empty
 * provider set. Only the `@ribaldry/ngx-type-drift:dev-server` builder replaces this
 * import with `@ribaldry/ngx-type-drift/serve-active`, so no validation code, Ajv or
 * config ever reaches a build output.
 *
 * Keep the exported names and signatures identical to serve-active.
 */
import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import type { HttpInterceptorFn } from '@angular/common/http';
import type { TypeDriftOptions } from '@ribaldry/ngx-type-drift';

export type { DriftError, DriftReport, TypeDriftOptions } from '@ribaldry/ngx-type-drift';

/** Spread into `withInterceptors([...typeDriftInterceptors])`. Empty outside `ng serve`. */
export const typeDriftInterceptors: HttpInterceptorFn[] = [];

/** Registers ngx-type-drift. A no-op outside `ng serve`. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function provideTypeDrift(options: TypeDriftOptions = {}): EnvironmentProviders {
  return makeEnvironmentProviders([]);
}

/** `true` only when the dev-server builder swapped in the active runtime. */
export const TYPE_DRIFT_ACTIVE = false;
