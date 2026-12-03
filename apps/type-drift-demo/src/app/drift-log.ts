import { Injectable, signal } from '@angular/core';
import type { DriftReport } from '@ribaldry/ngx-type-drift/serve';

export type ReporterMode = 'modal' | 'console';

/**
 * Example of a custom reporter. `app.config.ts` passes `onCheck` and
 * `onDrift` callbacks to `provideTypeDrift()` that forward here. Because they
 * run in an injection context, they can call `inject(DriftLog)`.
 */
@Injectable({ providedIn: 'root' })
export class DriftLog {
  /** Where drift goes: our modal, or the console (this is the default reporter's behaviour). */
  readonly mode = signal<ReporterMode>('modal');
  /** Every check, passing or failing, newest first. */
  readonly reports = signal<DriftReport[]>([]);
  /** Drift reports waiting to be shown in the modal. */
  readonly queue = signal<DriftReport[]>([]);

  record(report: DriftReport): void {
    this.reports.update((list) => [report, ...list].slice(0, 100));
  }

  drift(report: DriftReport): void {
    if (this.mode() === 'modal') {
      this.queue.update((q) => [...q, report]);
    } else {
      console.error(
        `[ngx-type-drift] ${report.method ?? 'WS'} ${report.url}: ${report.direction} does not match ${report.type}`,
        report.errors,
      );
    }
  }

  dismiss(): void {
    this.queue.update((q) => q.slice(1));
  }
}
