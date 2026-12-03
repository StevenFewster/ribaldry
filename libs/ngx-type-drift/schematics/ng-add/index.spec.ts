// @vitest-environment node
import * as path from 'node:path';
import { SchematicTestRunner, UnitTestTree } from '@angular-devkit/schematics/testing';
import type { Rule, Tree } from '@angular-devkit/schematics';
import { lastValueFrom } from 'rxjs';
import { addInterceptorToExistingCall, ngAdd } from './index';

const runner = new SchematicTestRunner('@ribaldry/ngx-type-drift', path.join(__dirname, '../collection.json'));
const run = async (rule: Rule, tree: Tree) => new UnitTestTree(await lastValueFrom(runner.callRule(rule, tree)));

async function createApp(): Promise<UnitTestTree> {
  const tree = await runner.runExternalSchematic('@schematics/angular', 'workspace', {
    name: 'ws',
    version: '20.3.0',
    newProjectRoot: 'projects',
  });
  return runner.runExternalSchematic(
    '@schematics/angular',
    'application',
    { name: 'shop', standalone: true, skipTests: true, ssr: false },
    tree,
  );
}

describe('ng-add', () => {
  it('swaps the serve builder, writes the config and wires providers', async () => {
    const tree = await run(ngAdd({}), await createApp());

    const workspace = JSON.parse(tree.readText('angular.json'));
    expect(workspace.projects.shop.architect.serve.builder).toBe('@ribaldry/ngx-type-drift:dev-server');
    // Options and configurations are preserved.
    expect(workspace.projects.shop.architect.serve.configurations.development.buildTarget).toBe(
      'shop:build:development',
    );

    const config = JSON.parse(tree.readText('projects/shop/.typedriftrc.json'));
    expect(config).toMatchObject({
      $schema: '../../node_modules/@ribaldry/ngx-type-drift/typedriftrc.schema.json',
      tsconfig: './tsconfig.app.json',
      mode: 'errors',
      http: [],
    });

    const appConfig = tree.readText('projects/shop/src/app/app.config.ts');
    expect(appConfig).toContain("from '@ribaldry/ngx-type-drift/serve'");
    expect(appConfig).toMatch(/provideHttpClient\(withInterceptors\(\[\.\.\.typeDriftInterceptors\]\)\)/);
    expect(appConfig).toContain('provideTypeDrift()');
  });

  it('merges into an existing provideHttpClient/withInterceptors call and is idempotent', async () => {
    const app = await createApp();
    const file = 'projects/shop/src/app/app.config.ts';
    app.overwrite(
      file,
      `import { ApplicationConfig } from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { authInterceptor } from './auth';

export const appConfig: ApplicationConfig = {
  providers: [provideHttpClient(withFetch(), withInterceptors([authInterceptor]))],
};
`,
    );
    let tree = await run(ngAdd({}), app);
    const once = tree.readText(file);
    expect(once).toContain('withInterceptors([...typeDriftInterceptors, authInterceptor])');
    expect(once.match(/withInterceptors/g)).toHaveLength(2); // import + call
    expect(once).toContain('provideTypeDrift()');

    tree = await run(ngAdd({}), tree);
    expect(tree.readText(file)).toBe(once);
  });

  it('adds withInterceptors to a bare provideHttpClient()', async () => {
    const tree = await createApp();
    tree.create('x.ts', `import { provideHttpClient } from '@angular/common/http';\nexport const p = [provideHttpClient()];\n`);
    const out = await run(addInterceptorToExistingCall('x.ts'), tree);
    const text = out.readText('x.ts');
    expect(text).toContain('provideHttpClient(withInterceptors([...typeDriftInterceptors]))');
    expect(text).toMatch(/import \{ provideHttpClient, withInterceptors \} from '@angular\/common\/http'/);
    expect(text).toContain("import { typeDriftInterceptors } from '@ribaldry/ngx-type-drift/serve'");
  });

  it('rejects projects that do not use the application builder', async () => {
    const app = await createApp();
    const ws = JSON.parse(app.readText('angular.json'));
    ws.projects.shop.architect.build.builder = '@angular-devkit/build-angular:browser';
    app.overwrite('angular.json', JSON.stringify(ws));
    await expect(run(ngAdd({}), app)).rejects.toThrow(/application" builder/);
  });
});
