import * as fs from 'node:fs';
import * as path from 'node:path';
import { createBuilder, type BuilderContext } from '@angular-devkit/architect';
import type { json } from '@angular-devkit/core';
import type {
  DevServerBuilderOptions,
  DevServerBuilderOutput,
  executeDevServerBuilder as ExecuteDevServerBuilder,
} from '@angular/build';
import {
  TYPE_DRIFT_CONFIG_ENDPOINT,
  TYPE_DRIFT_REPORT_ENDPOINT,
  type DriftReport,
} from '../../src/lib/types';
import { findConfigFile, TypeDriftState } from './state';
import { formatReport } from './terminal';

export interface TypeDriftDevServerOptions {
  /** Path to the config file, relative to the workspace root. */
  typeDriftConfig?: string;
  /** Advanced: path to the active runtime (.mjs). Defaults to the one bundled with this package. */
  typeDriftRuntime?: string;
  [key: string]: unknown;
}

const PACKAGE = '@ribaldry/ngx-type-drift';
const RUNTIME_FILE = 'fesm2022/ribaldry-ngx-type-drift-serve-active.mjs';
const STUB_IMPORT = /^@ribaldry\/ngx-type-drift\/serve$/;

type Extensions = NonNullable<Parameters<typeof ExecuteDevServerBuilder>[2]>;
// Derive the esbuild Plugin type from Angular's signature so it matches the esbuild version @angular/build uses.
type Plugin = NonNullable<Extensions['buildPlugins']>[number];
type Middleware = NonNullable<Extensions['middleware']>[number];

export async function* execute(
  options: TypeDriftDevServerOptions,
  context: BuilderContext,
): AsyncIterable<DevServerBuilderOutput> {
  const { typeDriftConfig, typeDriftRuntime, ...devServerInput } = options;

  // Apply @angular/build:dev-server's own defaults and validation.
  const devServerOptions = (await context.validateOptions(
    devServerInput as json.JsonObject,
    '@angular/build:dev-server',
  )) as unknown as DevServerBuilderOptions;

  const { executeDevServerBuilder } = await import('@angular/build');

  const projectName = context.target?.project;
  const projectRoot = projectName
    ? (((await context.getProjectMetadata(projectName))['root'] as string | undefined) ?? '')
    : '';

  const logger = {
    info: (m: string) => context.logger.info(m),
    warn: (m: string) => context.logger.warn(m),
    error: (m: string) => context.logger.error(m),
  };

  const configPath = findConfigFile(context.workspaceRoot, projectRoot, typeDriftConfig);
  if (!configPath || !fs.existsSync(configPath)) {
    logger.warn(
      `[ngx-type-drift] No .typedriftrc.json found (looked in "${projectRoot || '.'}" and the workspace root). ` +
        'Type checking is disabled. Run `ng add @ribaldry/ngx-type-drift` or create one.',
    );
  } else {
    logger.info(`[ngx-type-drift] using ${path.relative(context.workspaceRoot, configPath)}`);
  }

  const state = new TypeDriftState(configPath && fs.existsSync(configPath) ? configPath : undefined, logger);
  const stopWatching = state.watch();
  context.addTeardown(stopWatching);

  const runtimePath = resolveRuntime(context.workspaceRoot, typeDriftRuntime);

  const plugin: Plugin = {
    name: '@ribaldry/ngx-type-drift',
    setup(build) {
      build.onResolve({ filter: STUB_IMPORT }, () => ({ path: runtimePath }));
      build.onEnd(() => state.markDirty());
    },
  };

  const middleware: Middleware = (req, res, next) => {
    const url = (req.url ?? '').split('?')[0];
    if (req.method === 'GET' && url.endsWith(TYPE_DRIFT_CONFIG_ENDPOINT)) {
      try {
        const body = JSON.stringify(state.getRuntimeConfig());
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(body);
      } catch (e) {
        logger.error(`[ngx-type-drift] failed to build runtime config: ${String(e)}`);
        res.writeHead(500);
        res.end();
      }
      return;
    }
    if (req.method === 'POST' && url.endsWith(TYPE_DRIFT_REPORT_ENDPOINT)) {
      let raw = '';
      req.setEncoding('utf8');
      req.on('data', (chunk: string) => {
        if (raw.length < 1_000_000) raw += chunk;
      });
      req.on('end', () => {
        try {
          const report = JSON.parse(raw) as DriftReport;
          context.logger.error(formatReport(report));
        } catch {
          /* ignore malformed reports */
        }
        res.writeHead(204);
        res.end();
      });
      return;
    }
    next();
  };

  yield* executeDevServerBuilder(withPrebundleExclusion(devServerOptions), context, {
    buildPlugins: [plugin],
    middleware: [middleware],
  });
}

/**
 * Vite would otherwise prebundle `@ribaldry/ngx-type-drift/serve` as an external
 * dependency and esbuild would never see the import, so exclude the package.
 */
export function withPrebundleExclusion(options: DevServerBuilderOptions): DevServerBuilderOptions {
  const prebundle = options.prebundle;
  if (prebundle === false) return options;
  const exclude = typeof prebundle === 'object' ? [...(prebundle.exclude ?? [])] : [];
  if (!exclude.includes(PACKAGE)) exclude.push(PACKAGE);
  return { ...options, prebundle: { exclude } };
}

function resolveRuntime(workspaceRoot: string, explicit: string | undefined): string {
  const candidates = explicit
    ? [path.resolve(workspaceRoot, explicit)]
    : [
        // Installed package: <pkg>/builders/dev-server/index.js → <pkg>/fesm2022/…
        path.resolve(__dirname, '../..', RUNTIME_FILE),
      ];
  if (!explicit) {
    try {
      candidates.push(
        path.join(path.dirname(require.resolve(`${PACKAGE}/package.json`, { paths: [workspaceRoot] })), RUNTIME_FILE),
      );
    } catch {
      /* not resolvable from the workspace */
    }
  }
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    throw new Error(
      `[ngx-type-drift] Could not find the active runtime. Looked in:\n  ${candidates.join('\n  ')}`,
    );
  }
  return found;
}

export default createBuilder<TypeDriftDevServerOptions & json.JsonObject, DevServerBuilderOutput>(execute);
