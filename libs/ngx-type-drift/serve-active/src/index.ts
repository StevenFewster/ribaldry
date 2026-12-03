/*
 * ngx-type-drift/serve-active: the ACTIVE runtime.
 *
 * Do not import this directly. Import `@ribaldry/ngx-type-drift/serve`; the
 * `@ribaldry/ngx-type-drift:dev-server` builder points that import here during `ng serve`.
 */
export type { DriftError, DriftReport, TypeDriftOptions } from '@ribaldry/ngx-type-drift';
export { provideTypeDrift, typeDriftInterceptors, TYPE_DRIFT_ACTIVE } from './lib/provide';
export { typeDriftInterceptor } from './lib/interceptor';
export {
  TypeDriftEngine,
  TYPE_DRIFT_OPTIONS,
  TYPE_DRIFT_CONFIG_LOADER,
} from './lib/engine';
export { installWebSocketPatch } from './lib/ws-patch';
export { consoleReporter, describeReport } from './lib/reporter';
