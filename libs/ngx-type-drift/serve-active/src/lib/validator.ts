import Ajv, { type ErrorObject, type ValidateFunction } from 'ajv';
import type { DriftError } from '@ribaldry/ngx-type-drift';

export interface ValidationResult {
  ok: boolean;
  errors?: DriftError[];
}

/**
 * Wraps Ajv with a compile cache. Strict and lenient variants of the same
 * schema are compiled separately.
 */
export class SchemaValidator {
  private readonly ajv = new Ajv({
    allErrors: true,
    verbose: true,
    strict: false,
    // `Date` becomes `format: date-time`. Formats are not checked, so dates
    // only have to be strings.
    validateFormats: false,
  });
  private readonly cache = new Map<string, ValidateFunction>();

  validate(
    key: string,
    schema: object,
    value: unknown,
    opts: { strict: boolean; mode: 'boolean' | 'errors' },
  ): ValidationResult {
    const cacheKey = `${opts.strict ? 's' : 'l'}:${key}`;
    let fn = this.cache.get(cacheKey);
    if (!fn) {
      fn = this.ajv.compile(opts.strict ? schema : relax(schema));
      this.cache.set(cacheKey, fn);
    }
    const ok = fn(value) as boolean;
    if (ok) return { ok };
    if (opts.mode === 'boolean') return { ok };
    return { ok, errors: toDriftErrors(fn.errors ?? []) };
  }

  /** Forget compiled schemas, e.g. after the dev-server regenerates them. */
  reset(): void {
    this.cache.clear();
    this.ajv.removeSchema();
  }
}

/**
 * Schemas are generated strictly (`additionalProperties: false` on every
 * plain object). Lenient mode removes that, but keeps `additionalProperties`
 * schemas that come from index signatures (`[key: string]: T`).
 */
export function relax<T>(schema: T): T {
  if (Array.isArray(schema)) return schema.map(relax) as T;
  if (schema === null || typeof schema !== 'object') return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
    if (k === 'additionalProperties' && v === false) continue;
    out[k] = relax(v);
  }
  return out as T;
}

function describeType(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number' && Number.isInteger(v)) return 'integer';
  return typeof v;
}

function preview(v: unknown): unknown {
  if (v === null || typeof v !== 'object') return v;
  return Array.isArray(v) ? `array(${v.length})` : 'object';
}

export function toDriftErrors(errors: ErrorObject[]): DriftError[] {
  const out: DriftError[] = [];
  const seen = new Set<string>();

  // When a union (anyOf/oneOf) fails, Ajv also reports a failure for every
  // branch. Keep the union error and drop the noise from branches.
  const unionPaths = errors
    .filter((e) => e.keyword === 'anyOf' || e.keyword === 'oneOf')
    .map((e) => e.schemaPath.replace(/\/(anyOf|oneOf)$/, ''));
  const isBranchNoise = (e: ErrorObject) =>
    e.keyword !== 'anyOf' &&
    e.keyword !== 'oneOf' &&
    unionPaths.some((p) => e.schemaPath.startsWith(p + '/anyOf/') || e.schemaPath.startsWith(p + '/oneOf/'));

  for (const e of errors) {
    if (isBranchNoise(e)) continue;
    let err: DriftError;
    switch (e.keyword) {
      case 'required': {
        const prop = (e.params as { missingProperty: string }).missingProperty;
        err = {
          path: `${e.instancePath}/${prop}`,
          keyword: e.keyword,
          message: `missing required property "${prop}"`,
          expected: 'present',
          actual: undefined,
        };
        break;
      }
      case 'additionalProperties': {
        const prop = (e.params as { additionalProperty: string }).additionalProperty;
        err = {
          path: `${e.instancePath}/${prop}`,
          keyword: e.keyword,
          message: `property "${prop}" is not declared on the type`,
          expected: 'absent',
          actual: preview((e.data as Record<string, unknown>)?.[prop]),
        };
        break;
      }
      case 'type':
        err = {
          path: e.instancePath,
          keyword: e.keyword,
          message: `expected ${(e.params as { type: string | string[] }).type}, got ${describeType(e.data)}`,
          expected: (e.params as { type: unknown }).type,
          actual: preview(e.data),
        };
        break;
      case 'enum':
        err = {
          path: e.instancePath,
          keyword: e.keyword,
          message: `expected one of ${JSON.stringify((e.params as { allowedValues: unknown[] }).allowedValues)}`,
          expected: (e.params as { allowedValues: unknown }).allowedValues,
          actual: preview(e.data),
        };
        break;
      case 'const':
        err = {
          path: e.instancePath,
          keyword: e.keyword,
          message: `expected ${JSON.stringify((e.params as { allowedValue: unknown }).allowedValue)}`,
          expected: (e.params as { allowedValue: unknown }).allowedValue,
          actual: preview(e.data),
        };
        break;
      case 'anyOf':
      case 'oneOf':
        err = {
          path: e.instancePath,
          keyword: e.keyword,
          message: 'value does not match any member of the union type',
          actual: preview(e.data),
        };
        break;
      default:
        err = {
          path: e.instancePath,
          keyword: e.keyword,
          message: e.message ?? e.keyword,
          actual: preview(e.data),
        };
    }
    const id = `${err.path}|${err.keyword}|${err.message}`;
    if (!seen.has(id)) {
      seen.add(id);
      out.push(err);
    }
  }
  return out;
}
