import type { DriftReport } from '../../src/lib/types';

const useColor = !process.env['NO_COLOR'] && process.stdout.isTTY !== false;
const c = (code: number) => (s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const red = c(31);
const dim = c(2);
const bold = c(1);
const yellow = c(33);
const cyan = c(36);

function fmt(v: unknown): string {
  if (v === undefined) return 'undefined';
  try {
    return typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
}

/** Formats a drift report for the terminal running `ng serve`. */
export function formatReport(r: DriftReport): string {
  const where =
    r.kind === 'http'
      ? `${bold(r.method ?? '')} ${r.url}${r.status ? dim(` (${r.status})`) : ''}`
      : `${bold('WS')} ${r.url}`;
  const dir =
    r.kind === 'http' ? `${r.direction} body` : r.direction === 'in' ? 'incoming message' : 'outgoing message';
  const lines = [
    `${red('✗ type drift')} ${where}`,
    `  ${dir} does not match ${cyan(r.type)} ${dim(`(${r.from})`)}  ${dim(`rule: ${r.rule}`)}`,
  ];
  for (const e of r.errors ?? []) {
    const detail =
      e.expected !== undefined || e.actual !== undefined
        ? dim(`  expected ${fmt(e.expected)}, got ${fmt(e.actual)}`)
        : '';
    lines.push(`    ${yellow(e.path || '(root)')}  ${e.message}${detail}`);
  }
  return lines.join('\n');
}
