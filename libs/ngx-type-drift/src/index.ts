/*
 * ngx-type-drift public API (types only).
 *
 * Applications import the runtime from `@ribaldry/ngx-type-drift/serve`. Outside
 * `ng serve` that entry point is an empty stub.
 */
export type {
  DriftError,
  DriftReport,
  HttpMethod,
  HttpRule,
  TypeDriftConfig,
  TypeDriftOptions,
  TypeDriftRuntimeConfig,
  TypeRef,
  UrlPattern,
  WsRule,
} from './lib/types';
