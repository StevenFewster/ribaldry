import type { HttpInterceptorFn } from '@angular/common/http';
import {
  DestroyRef,
  inject,
  makeEnvironmentProviders,
  provideEnvironmentInitializer,
  type EnvironmentProviders,
} from '@angular/core';
import type { TypeDriftOptions } from '@ribaldry/ngx-type-drift';
import { TYPE_DRIFT_OPTIONS, TypeDriftEngine } from './engine';
import { typeDriftInterceptor } from './interceptor';
import { installWebSocketPatch } from './ws-patch';

/** Spread into `withInterceptors([...typeDriftInterceptors])`. */
export const typeDriftInterceptors: HttpInterceptorFn[] = [typeDriftInterceptor];

/**
 * Registers ngx-type-drift: prefetches the config, logs a banner and patches
 * `WebSocket` when `ws` rules exist.
 *
 * ```ts
 * provideTypeDrift({
 *   onDrift: (report) => inject(MyToastService).error(report),
 * })
 * ```
 */
export function provideTypeDrift(options: TypeDriftOptions = {}): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: TYPE_DRIFT_OPTIONS, useValue: options },
    provideEnvironmentInitializer(() => {
      const engine = inject(TypeDriftEngine);
      const destroyRef = inject(DestroyRef);
      // Patch synchronously so sockets opened during bootstrap are covered.
      // Messages wait for the config before they are checked.
      const restore = installWebSocketPatch(engine);
      destroyRef.onDestroy(restore);
      void engine.config().then((cfg) => {
        if (!cfg) return;
        if (!cfg.ws.length) restore();
        console.info(
          `%c[ngx-type-drift]%c ${cfg.enabled ? 'watching' : 'disabled'}: ` +
            `${cfg.http.length} HTTP rule(s), ${cfg.ws.length} WebSocket rule(s), mode "${cfg.mode}"`,
          'color:#7c3aed;font-weight:bold',
          'color:inherit',
        );
      });
    }),
  ]);
}

/** `true` only when the dev-server builder swapped in the active runtime. */
export const TYPE_DRIFT_ACTIVE = true;
