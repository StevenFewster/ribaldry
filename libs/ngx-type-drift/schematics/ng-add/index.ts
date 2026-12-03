import { posix } from 'node:path';
import { normalize, join, type Path } from '@angular-devkit/core';
import {
  chain,
  SchematicsException,
  type Rule,
  type SchematicContext,
  type Tree,
} from '@angular-devkit/schematics';
import {
  addRootProvider,
  readWorkspace,
  updateWorkspace,
  type ProjectDefinition,
  type WorkspaceDefinition,
} from '@schematics/angular/utility';
import { insertImport } from '@schematics/angular/utility/ast-utils';
import { applyToUpdateRecorder, InsertChange, type Change } from '@schematics/angular/utility/change';
import * as ts from '@schematics/angular/third_party/github.com/Microsoft/TypeScript/lib/typescript';

export interface NgAddOptions {
  project?: string;
  /** Skip writing .typedriftrc.json. */
  skipConfig?: boolean;
}

const BUILDER = '@ribaldry/ngx-type-drift:dev-server';
const STUB = '@ribaldry/ngx-type-drift/serve';
const SUPPORTED_BUILD_BUILDERS = [
  '@angular/build:application',
  '@angular-devkit/build-angular:application',
];
const SUPPORTED_SERVE_BUILDERS = [
  '@angular/build:dev-server',
  '@angular-devkit/build-angular:dev-server',
  BUILDER,
];

export function ngAdd(options: NgAddOptions): Rule {
  return async (tree: Tree, context: SchematicContext) => {
    const workspace = await readWorkspace(tree);
    const projectName = options.project ?? defaultApplication(workspace);
    if (!projectName) {
      throw new SchematicsException('ngx-type-drift: no application project found. Pass --project.');
    }
    const project = workspace.projects.get(projectName);
    if (!project) throw new SchematicsException(`ngx-type-drift: project "${projectName}" not found.`);
    if (project.extensions['projectType'] !== 'application') {
      throw new SchematicsException(`ngx-type-drift: "${projectName}" is not an application.`);
    }

    const build = project.targets.get('build');
    const serve = project.targets.get('serve');
    if (!build || !SUPPORTED_BUILD_BUILDERS.includes(build.builder)) {
      throw new SchematicsException(
        `ngx-type-drift needs the esbuild "application" builder (found "${build?.builder ?? 'none'}"). ` +
          'See https://angular.dev/tools/cli/build-system-migration',
      );
    }
    if (!serve) throw new SchematicsException(`ngx-type-drift: project "${projectName}" has no "serve" target.`);
    if (!SUPPORTED_SERVE_BUILDERS.includes(serve.builder)) {
      context.logger.warn(
        `ngx-type-drift: replacing unusual serve builder "${serve.builder}" with "${BUILDER}".`,
      );
    }

    const tsConfig = (build.options?.['tsConfig'] as string | undefined) ?? undefined;

    return chain([
      updateServeTarget(projectName),
      options.skipConfig ? noop() : createConfigFile(project, tsConfig),
      wireProviders(projectName, project),
      (_t: Tree, ctx: SchematicContext) => {
        ctx.logger.info(
          [
            '',
            '✔ ngx-type-drift installed.',
            `  • serve target of "${projectName}" now uses ${BUILDER}`,
            `  • providers wired from "${STUB}" (empty in every ng build)`,
            `  • edit ${configPathFor(project)} to add rules, e.g.:`,
            '      { "url": "/api/users/:id", "method": "GET",',
            '        "response": { "type": "User", "from": "src/app/models/user.ts" } }',
            '',
          ].join('\n'),
        );
      },
    ]);
  };
}

function noop(): Rule {
  return (t) => t;
}

function defaultApplication(workspace: WorkspaceDefinition): string | undefined {
  const fromExt = workspace.extensions['defaultProject'];
  if (typeof fromExt === 'string' && workspace.projects.has(fromExt)) return fromExt;
  for (const [name, p] of workspace.projects) {
    if (p.extensions['projectType'] === 'application') return name;
  }
  return undefined;
}

function updateServeTarget(projectName: string): Rule {
  return updateWorkspace((workspace) => {
    const serve = workspace.projects.get(projectName)?.targets.get('serve');
    if (serve) serve.builder = BUILDER;
  });
}

function configPathFor(project: ProjectDefinition): Path {
  return join(normalize(project.root || '.'), '.typedriftrc.json');
}

function createConfigFile(project: ProjectDefinition, tsConfig: string | undefined): Rule {
  return (tree: Tree, context: SchematicContext) => {
    const configPath = configPathFor(project);
    if (tree.exists(configPath)) {
      context.logger.info(`ngx-type-drift: ${configPath} already exists, leaving it unchanged.`);
      return;
    }
    const configDir = posix.dirname(configPath);
    const rel = (to: string) => {
      const r = posix.relative(configDir, normalize(to));
      return r.startsWith('.') ? r : `./${r}`;
    };
    const config = {
      $schema: rel('node_modules/@ribaldry/ngx-type-drift/typedriftrc.schema.json'),
      ...(tsConfig ? { tsconfig: rel(tsConfig) } : {}),
      mode: 'errors',
      strict: false,
      reportToTerminal: true,
      http: [],
      ws: [],
    };
    tree.create(configPath, JSON.stringify(config, null, 2) + '\n');
  };
}

/** Wires `typeDriftInterceptors` into `provideHttpClient` and adds `provideTypeDrift()`. */
function wireProviders(projectName: string, project: ProjectDefinition): Rule {
  return (tree: Tree, context: SchematicContext) => {
    const sourceRoot = project.sourceRoot ?? join(normalize(project.root || '.'), 'src');
    const files = findTsFiles(tree, sourceRoot);

    if (files.some((f) => tree.readText(f).includes('provideTypeDrift('))) {
      context.logger.info('ngx-type-drift: providers already present, skipping.');
      return;
    }

    if (files.some((f) => /\bHttpClientModule\b/.test(tree.readText(f)))) {
      context.logger.warn(
        'ngx-type-drift: HttpClientModule detected. Interceptors are wired through provideHttpClient(); ' +
          'migrate to provideHttpClient() or add `...typeDriftInterceptors` to your interceptor setup manually.',
      );
    }

    const httpFile = files
      .sort((a, b) => Number(b.endsWith('app.config.ts')) - Number(a.endsWith('app.config.ts')))
      .find((f) => /\bprovideHttpClient\s*\(/.test(tree.readText(f)));

    const rules: Rule[] = [];
    if (httpFile) {
      rules.push(addInterceptorToExistingCall(httpFile));
    } else {
      rules.push(
        addRootProvider(
          projectName,
          ({ code, external }) =>
            code`${external('provideHttpClient', '@angular/common/http')}(${external(
              'withInterceptors',
              '@angular/common/http',
            )}([...${external('typeDriftInterceptors', STUB)}]))`,
        ),
      );
    }
    rules.push(
      addRootProvider(projectName, ({ code, external }) => code`${external('provideTypeDrift', STUB)}()`),
    );
    return chain(rules);
  };
}

function findTsFiles(tree: Tree, root: string): string[] {
  const out: string[] = [];
  const visit = (dir: Path) => {
    const entry = tree.getDir(dir);
    for (const f of entry.subfiles) {
      if (f.endsWith('.ts') && !f.endsWith('.spec.ts') && !f.endsWith('.d.ts')) out.push(join(dir, f));
    }
    for (const d of entry.subdirs) {
      if (d !== 'node_modules') visit(join(dir, d));
    }
  };
  visit(normalize(root));
  return out;
}

/** Exported for tests. Adds `...typeDriftInterceptors` to the first `provideHttpClient(...)` call in a file. */
export function addInterceptorToExistingCall(filePath: string): Rule {
  return (tree: Tree) => {
    const text = tree.readText(filePath);
    const source = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true);
    const call = findCall(source, 'provideHttpClient');
    if (!call) return;

    const changes: Change[] = [];
    const withInterceptors = call.arguments.find(
      (a): a is ts.CallExpression => ts.isCallExpression(a) && isIdent(a.expression, 'withInterceptors'),
    );

    if (withInterceptors) {
      const arr = withInterceptors.arguments[0];
      if (arr && ts.isArrayLiteralExpression(arr)) {
        const open = arr.getStart(source) + 1;
        const insert = arr.elements.length ? '...typeDriftInterceptors, ' : '...typeDriftInterceptors';
        changes.push(new InsertChange(filePath, open, insert));
      } else if (arr) {
        // withInterceptors(someArray): wrap it.
        changes.push(new InsertChange(filePath, arr.getStart(source), '[...typeDriftInterceptors, ...'));
        changes.push(new InsertChange(filePath, arr.getEnd(), ']'));
      } else {
        changes.push(new InsertChange(filePath, withInterceptors.arguments.pos, '[...typeDriftInterceptors]'));
      }
    } else {
      const feature = 'withInterceptors([...typeDriftInterceptors])';
      if (call.arguments.length === 0) {
        changes.push(new InsertChange(filePath, call.arguments.pos, feature));
      } else {
        changes.push(new InsertChange(filePath, call.arguments[call.arguments.length - 1].getEnd(), `, ${feature}`));
      }
      changes.push(insertImport(source, filePath, 'withInterceptors', '@angular/common/http'));
    }
    changes.push(insertImport(source, filePath, 'typeDriftInterceptors', STUB));

    const recorder = tree.beginUpdate(filePath);
    applyToUpdateRecorder(recorder, changes);
    tree.commitUpdate(recorder);
  };
}

function isIdent(node: ts.Node, name: string): boolean {
  return ts.isIdentifier(node) && node.text === name;
}

function findCall(node: ts.Node, name: string): ts.CallExpression | undefined {
  if (ts.isCallExpression(node) && isIdent(node.expression, name)) return node;
  return ts.forEachChild(node, (child) => findCall(child, name));
}
