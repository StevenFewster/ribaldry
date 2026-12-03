import type { DriftReport } from '@ribaldry/ngx-type-drift';
import { TYPE_DRIFT_REPORT_ENDPOINT } from './constants';

export function describeReport(r: DriftReport): string {
  const where = r.kind === 'http' ? `${r.method} ${r.url}` : `WebSocket ${r.url}`;
  const what = r.kind === 'http' ? `${r.direction} body` : `${r.direction === 'in' ? 'incoming' : 'outgoing'} message`;
  return `[ngx-type-drift] ${where}: ${what} does not match ${r.type} (${r.from})`;
}

/** The default `onDrift`: one `console.error` per mismatch. */
export function consoleReporter(r: DriftReport): void {
  const lines = (r.errors ?? []).map((e) => `  • ${e.path || '(root)'}: ${e.message}`);
  console.error([describeReport(r), ...lines].join('\n'), { payload: r.payload, report: r });
}

/** Sends a report to the dev-server so it is printed in the `ng serve` terminal. */
export function terminalReporter(r: DriftReport): void {
  try {
    // Drop the payload because the terminal only needs the errors.
    const body = JSON.stringify({ ...r, payload: undefined });
    void fetch(TYPE_DRIFT_REPORT_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* never let reporting break the app */
  }
}
