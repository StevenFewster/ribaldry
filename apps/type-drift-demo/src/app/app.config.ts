import {
  ApplicationConfig,
  inject,
  provideBrowserGlobalErrorListeners,
  provideZoneChangeDetection,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideTypeDrift, typeDriftInterceptors } from '@ribaldry/ngx-type-drift/serve';
import { DriftLog } from './drift-log';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZoneChangeDetection({ eventCoalescing: true }),
    // `typeDriftInterceptors` is empty in every `ng build`; the dev-server swaps in the real one.
    provideHttpClient(withInterceptors([...typeDriftInterceptors])),
    provideTypeDrift({
      // Called for every check, so the page can show pass/fail badges.
      onCheck: (report) => inject(DriftLog).record(report),
      // Replaces the default console.error reporter with our modal.
      onDrift: (report) => inject(DriftLog).drift(report),
    }),
  ],
};
