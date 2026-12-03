import {
  EnvironmentInjector,
  inject,
  Injectable,
  InjectionToken,
  runInInjectionContext,
} from '@angular/core';
import type {
  DriftReport,
  TypeDriftOptions,
  TypeDriftRuntimeConfig,
  TypeRef,
} from '@ribaldry/ngx-type-drift';
import { schemaKey, TYPE_DRIFT_CONFIG_ENDPOINT } from './constants';
import { discriminatorMatches, methodMatches, patternLabel, urlMatches } from './matcher';
import { consoleReporter, terminalReporter } from './reporter';
import { SchemaValidator } from './validator';

export const TYPE_DRIFT_OPTIONS = new InjectionToken<TypeDriftOptions>('TYPE_DRIFT_OPTIONS');

/** Overridable for tests. */
export const TYPE_DRIFT_CONFIG_LOADER = new InjectionToken<() => Promise<TypeDriftRuntimeConfig | null>>(
  'TYPE_DRIFT_CONFIG_LOADER',
  { providedIn: 'root', factory: () => fetchRuntimeConfig },
);

export async function fetchRuntimeConfig(): Promise<TypeDriftRuntimeConfig | null> {
  try {
    const res = await fetch(TYPE_DRIFT_CONFIG_ENDPOINT, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as TypeDriftRuntimeConfig;
  } catch {
    return null;
  }
}

interface CheckInput {
  kind: DriftReport['kind'];
  direction: DriftReport['direction'];
  url: string;
  method?: string;
  status?: number;
  rule: string;
  ref: TypeRef;
  strict: boolean | undefined;
  payload: unknown;
}

/**
 * Loads the runtime config from the dev-server, validates payloads and
 * dispatches reports. Every public method swallows its own errors, so a bug
 * here can never break the host application.
 */
@Injectable({ providedIn: 'root' })
export class TypeDriftEngine {
  private readonly options: TypeDriftOptions = inject(TYPE_DRIFT_OPTIONS, { optional: true }) ?? {};
  private readonly injector = inject(EnvironmentInjector);
  private readonly loader = inject(TYPE_DRIFT_CONFIG_LOADER);
  private readonly validator = new SchemaValidator();
  private configPromise?: Promise<TypeDriftRuntimeConfig | null>;
  private warnedMissing = new Set<string>();

  config(): Promise<TypeDriftRuntimeConfig | null> {
    if (!this.configPromise) {
      this.configPromise = this.loader().then((cfg) => {
        if (!cfg) {
          console.warn(
            '[ngx-type-drift] Could not load config from the dev-server. Is the serve target using "@ribaldry/ngx-type-drift:dev-server"?',
          );
          return null;
        }
        for (const [key, msg] of Object.entries(cfg.schemaErrors ?? {})) {
          console.warn(`[ngx-type-drift] Could not generate a schema for ${key}: ${msg}`);
        }
        return cfg;
      });
    }
    return this.configPromise;
  }

  async checkHttp(
    direction: 'request' | 'response',
    req: { url: string; method: string },
    body: unknown,
    status?: number,
  ): Promise<DriftReport[]> {
    try {
      const cfg = await this.config();
      if (!cfg?.enabled) return [];
      const reports: DriftReport[] = [];
      for (const rule of cfg.http) {
        const ref = direction === 'request' ? rule.request : rule.response;
        if (!ref || !methodMatches(rule, req.method) || !urlMatches(rule.url, req.url)) continue;
        const payload = normaliseBody(body);
        if (payload === SKIP) continue;
        const report = this.evaluate(cfg, {
          kind: 'http',
          direction,
          url: req.url,
          method: req.method.toUpperCase(),
          status,
          rule: rule.name ?? patternLabel(rule.url),
          ref,
          strict: rule.strict,
          payload,
        });
        if (report) reports.push(report);
      }
      return reports;
    } catch (e) {
      console.warn('[ngx-type-drift] internal error while checking HTTP payload', e);
      return [];
    }
  }

  async checkWs(direction: 'in' | 'out', url: string, data: unknown): Promise<DriftReport[]> {
    try {
      const cfg = await this.config();
      if (!cfg?.enabled || !cfg.ws.length) return [];
      const rules = cfg.ws.filter(
        (r) => (r.direction ?? 'both') === 'both' || r.direction === direction,
      ).filter((r) => urlMatches(r.url, url));
      if (!rules.length) return [];
      const payload = normaliseBody(data);
      if (payload === SKIP) return [];
      const reports: DriftReport[] = [];
      for (const rule of rules) {
        if (!discriminatorMatches(rule.match, payload)) continue;
        const report = this.evaluate(cfg, {
          kind: 'ws',
          direction,
          url,
          rule: rule.name ?? patternLabel(rule.url),
          ref: { type: rule.type, from: rule.from },
          strict: rule.strict,
          payload,
        });
        if (report) reports.push(report);
      }
      return reports;
    } catch (e) {
      console.warn('[ngx-type-drift] internal error while checking WebSocket message', e);
      return [];
    }
  }

  private evaluate(cfg: TypeDriftRuntimeConfig, input: CheckInput): DriftReport | null {
    const key = schemaKey(input.ref);
    const schema = cfg.schemas[key];
    if (!schema) {
      if (!this.warnedMissing.has(key)) {
        this.warnedMissing.add(key);
        console.warn(`[ngx-type-drift] No schema for ${key}; skipping rule "${input.rule}".`);
      }
      return null;
    }
    const result = this.validator.validate(key, schema, input.payload, {
      strict: input.strict ?? cfg.strict,
      mode: cfg.mode,
    });
    const report: DriftReport = {
      kind: input.kind,
      direction: input.direction,
      url: input.url,
      method: input.method,
      status: input.status,
      rule: input.rule,
      type: input.ref.type,
      from: input.ref.from,
      ok: result.ok,
      errors: result.errors,
      payload: input.payload,
      timestamp: Date.now(),
    };
    this.dispatch(cfg, report);
    return report;
  }

  private dispatch(cfg: TypeDriftRuntimeConfig, report: DriftReport): void {
    this.safely(() => this.options.onCheck?.(report));
    if (report.ok) return;
    this.safely(() => (this.options.onDrift ?? consoleReporter)(report));
    if (this.options.reportToTerminal ?? cfg.reportToTerminal) terminalReporter(report);
  }

  private safely(fn: () => void): void {
    try {
      runInInjectionContext(this.injector, fn);
    } catch (e) {
      console.error('[ngx-type-drift] onDrift/onCheck handler threw', e);
    }
  }
}

const SKIP = Symbol('skip');

/** Turns a body into a JSON value. Returns SKIP for binary or form bodies. */
function normaliseBody(body: unknown): unknown {
  if (body === undefined) return SKIP;
  if (typeof body === 'string') {
    try {
      return JSON.parse(body);
    } catch {
      return SKIP;
    }
  }
  if (
    (typeof Blob !== 'undefined' && body instanceof Blob) ||
    (typeof ArrayBuffer !== 'undefined' && (body instanceof ArrayBuffer || ArrayBuffer.isView(body))) ||
    (typeof FormData !== 'undefined' && body instanceof FormData) ||
    (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams)
  ) {
    return SKIP;
  }
  return body;
}
