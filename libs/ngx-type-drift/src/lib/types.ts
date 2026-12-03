/**
 * Public types for ngx-type-drift.
 *
 * This file is framework-free and type-only so it can be shared by the
 * browser runtime, the dev-server builder and the ng-add schematic.
 */

export type HttpMethod =
  | 'GET'
  | 'POST'
  | 'PUT'
  | 'PATCH'
  | 'DELETE'
  | 'HEAD'
  | 'OPTIONS';

/**
 * A URL pattern. Either a glob string or a regular expression.
 *
 * Glob syntax:
 *  - `*`      any characters except `/`
 *  - `**`     any characters including `/`
 *  - `:name`  a single path segment
 *
 * Patterns starting with `/` are matched against the URL path, so
 * `/api/users/:id` matches both `/api/users/1` and `https://host/api/users/1`.
 * The query string is ignored unless the pattern contains a `?`.
 */
export type UrlPattern = string | { regex: string; flags?: string };

/** A reference to an exported TypeScript type, interface, enum or class. */
export interface TypeRef {
  /** Exported type name. Append `[]` to validate an array of that type, e.g. `Post[]`. */
  type: string;
  /** File that exports the type, relative to the config file. */
  from: string;
}

export interface HttpRule {
  /** Optional label used in reports. Defaults to the URL pattern. */
  name?: string;
  url: UrlPattern;
  /** One method, a list, or `*` for any method. Defaults to `*`. */
  method?: HttpMethod | HttpMethod[] | '*';
  /** Validate the request body (POST/PUT/PATCH/DELETE). */
  request?: TypeRef;
  /** Validate the response body. */
  response?: TypeRef;
  /** Override the global `strict` setting for this rule. */
  strict?: boolean;
}

export interface WsRule extends TypeRef {
  name?: string;
  url: UrlPattern;
  /** `in` = server → client messages, `out` = client → server. Defaults to `both`. */
  direction?: 'in' | 'out' | 'both';
  /**
   * Only validate messages whose top-level properties equal these values,
   * e.g. `{ "kind": "chat" }`. Lets you pick a variant of a discriminated union.
   */
  match?: Record<string, string | number | boolean | null>;
  strict?: boolean;
}

/** Shape of `.typedriftrc.json`. */
export interface TypeDriftConfig {
  $schema?: string;
  /** Set to `false` to disable all checking without removing the package. */
  enabled?: boolean;
  /** tsconfig used to resolve types. Relative to the config file. */
  tsconfig?: string;
  /** `boolean` reports pass/fail only; `errors` includes every mismatch. Defaults to `errors`. */
  mode?: 'boolean' | 'errors';
  /** Treat properties not declared on the type as errors. Defaults to `false`. */
  strict?: boolean;
  /** Echo drift reports to the terminal running `ng serve`. Defaults to `true`. */
  reportToTerminal?: boolean;
  http?: HttpRule[];
  ws?: WsRule[];
}

export interface DriftError {
  /** JSON pointer to the offending value, e.g. `/items/0/id`. Empty string = root. */
  path: string;
  /** Ajv keyword that failed (`type`, `required`, `additionalProperties`, …). */
  keyword: string;
  message: string;
  expected?: unknown;
  actual?: unknown;
}

export interface DriftReport {
  kind: 'http' | 'ws';
  /** `request` / `response` for HTTP; `in` / `out` for WebSockets. */
  direction: 'request' | 'response' | 'in' | 'out';
  url: string;
  method?: string;
  status?: number;
  /** Rule label (`name` or the URL pattern). */
  rule: string;
  /** Type that was checked, e.g. `Todo` or `Post[]`. */
  type: string;
  /** File the type came from. */
  from: string;
  ok: boolean;
  /** Present when `mode` is `errors` and `ok` is false. */
  errors?: DriftError[];
  payload: unknown;
  timestamp: number;
}

/** Options for `provideTypeDrift()`. Code-level options, as opposed to the JSON config. */
export interface TypeDriftOptions {
  /**
   * Called for every mismatch. Replaces the default `console.error` reporter.
   * Runs in an injection context, so `inject()` works.
   */
  onDrift?: (report: DriftReport) => void;
  /** Called for every check, passing or failing. Runs in an injection context. */
  onCheck?: (report: DriftReport) => void;
  /** Overrides `reportToTerminal` from `.typedriftrc.json`. */
  reportToTerminal?: boolean;
}

/** @internal What the dev-server sends to the browser runtime. */
export interface TypeDriftRuntimeConfig {
  enabled: boolean;
  mode: 'boolean' | 'errors';
  strict: boolean;
  reportToTerminal: boolean;
  http: HttpRule[];
  ws: WsRule[];
  /** JSON Schemas keyed by `${from}#${type}`. */
  schemas: Record<string, object>;
  /** Types that could not be generated, keyed the same way. */
  schemaErrors: Record<string, string>;
}

/** @internal Endpoints served by the dev-server builder. */
export const TYPE_DRIFT_CONFIG_ENDPOINT = '/__type-drift/config';
export const TYPE_DRIFT_REPORT_ENDPOINT = '/__type-drift/report';

/** @internal Key used to look up a schema for a type reference. */
export function schemaKey(ref: TypeRef): string {
  return `${ref.from}#${ref.type}`;
}
