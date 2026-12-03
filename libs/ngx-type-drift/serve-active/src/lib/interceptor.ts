import { HttpEventType, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs';
import { TypeDriftEngine } from './engine';

/**
 * Observes requests and responses and validates their bodies against the
 * matching rules. It never modifies, delays or fails a request: validation
 * runs asynchronously alongside it.
 */
export const typeDriftInterceptor: HttpInterceptorFn = (req, next) => {
  const engine = inject(TypeDriftEngine);
  const target = { url: req.urlWithParams, method: req.method };

  if (req.body !== null && req.body !== undefined) {
    void engine.checkHttp('request', target, req.body);
  }

  return next(req).pipe(
    tap((event) => {
      if (event.type === HttpEventType.Response && event.body !== null) {
        void engine.checkHttp('response', target, event.body, event.status);
      }
    }),
  );
};
