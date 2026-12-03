import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  TypeDriftConfig,
  TypeDriftRuntimeConfig,
  TypeRef,
} from '../../src/lib/types';
import { SchemaGenerator } from './schema-gen';

export const CONFIG_FILE_NAMES = ['.typedriftrc.json', '.typedriftrc'];

export interface Logger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string): void;
}

/** Finds the config: explicit option first, then the project root, then the workspace root. */
export function findConfigFile(
  workspaceRoot: string,
  projectRoot: string,
  explicit?: string,
): string | undefined {
  if (explicit) return path.resolve(workspaceRoot, explicit);
  const dirs = [path.resolve(workspaceRoot, projectRoot), workspaceRoot];
  for (const dir of dirs) {
    for (const name of CONFIG_FILE_NAMES) {
      const p = path.join(dir, name);
      if (fs.existsSync(p)) return p;
    }
  }
  return undefined;
}

/** JSON with `//` and block comments and trailing commas, like most rc files. */
export function parseJsonc(text: string): unknown {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === '\\') out += text[++i] ?? '';
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
    } else {
      out += c;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

/** Holds the parsed config and generated schemas. Regenerates lazily when marked dirty. */
export class TypeDriftState {
  private config: TypeDriftConfig | null = null;
  private configError?: string;
  private generator?: SchemaGenerator;
  private runtime?: TypeDriftRuntimeConfig;
  private dirty = true;
  private watching = false;

  constructor(
    readonly configPath: string | undefined,
    private readonly logger: Logger,
  ) {
    this.loadConfig();
  }

  /** Called after every rebuild and when the config file changes. */
  markDirty(): void {
    this.dirty = true;
  }

  watch(): () => void {
    if (!this.configPath || this.watching) return () => undefined;
    this.watching = true;
    const file = this.configPath;
    const listener = (curr: fs.Stats, prev: fs.Stats) => {
      if (curr.mtimeMs === prev.mtimeMs) return;
      this.logger.info(`[ngx-type-drift] ${path.basename(file)} changed: reloading (refresh the browser to apply).`);
      this.loadConfig();
    };
    fs.watchFile(file, { interval: 500 }, listener);
    return () => fs.unwatchFile(file, listener);
  }

  /** The payload served at /__type-drift/config. */
  getRuntimeConfig(): TypeDriftRuntimeConfig {
    if (this.dirty || !this.runtime) {
      this.runtime = this.build();
      this.dirty = false;
    }
    return this.runtime;
  }

  private loadConfig(): void {
    this.configError = undefined;
    this.config = null;
    this.generator = undefined;
    this.dirty = true;
    if (!this.configPath) return;
    try {
      this.config = parseJsonc(fs.readFileSync(this.configPath, 'utf8')) as TypeDriftConfig;
      const dir = path.dirname(this.configPath);
      const tsconfig = this.config.tsconfig ? path.resolve(dir, this.config.tsconfig) : undefined;
      if (tsconfig && !fs.existsSync(tsconfig)) {
        this.logger.warn(`[ngx-type-drift] tsconfig "${this.config.tsconfig}" not found; using defaults.`);
      }
      this.generator = new SchemaGenerator(dir, tsconfig && fs.existsSync(tsconfig) ? tsconfig : undefined);
    } catch (e) {
      this.configError = e instanceof Error ? e.message : String(e);
      this.logger.error(`[ngx-type-drift] Could not read ${this.configPath}: ${this.configError}`);
    }
  }

  private build(): TypeDriftRuntimeConfig {
    const cfg = this.config;
    const base: TypeDriftRuntimeConfig = {
      enabled: false,
      mode: cfg?.mode ?? 'errors',
      strict: cfg?.strict ?? false,
      reportToTerminal: cfg?.reportToTerminal ?? true,
      http: cfg?.http ?? [],
      ws: cfg?.ws ?? [],
      schemas: {},
      schemaErrors: {},
    };
    if (!cfg || !this.generator) return base;
    if (cfg.enabled === false) return base;

    const refs: TypeRef[] = [];
    for (const r of base.http) {
      if (r.request) refs.push(r.request);
      if (r.response) refs.push(r.response);
    }
    for (const r of base.ws) refs.push({ type: r.type, from: r.from });

    const result = this.generator.generate(refs);
    const failed = Object.keys(result.errors).length;
    this.logger.info(
      `[ngx-type-drift] generated ${Object.keys(result.schemas).length} schema(s) in ${result.durationMs}ms` +
        (failed ? `, ${failed} failed` : ''),
    );
    for (const [key, msg] of Object.entries(result.errors)) {
      this.logger.warn(`[ngx-type-drift]   ✗ ${key}: ${msg}`);
    }
    return { ...base, enabled: true, schemas: result.schemas, schemaErrors: result.errors };
  }
}
