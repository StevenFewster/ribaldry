// @vitest-environment node
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseTypeName, SchemaGenerator } from './schema-gen';
import { findConfigFile, parseJsonc, TypeDriftState } from './state';
import { formatReport } from './terminal';

let dir: string;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'type-drift-'));
  fs.mkdirSync(path.join(dir, 'models'));
  fs.writeFileSync(
    path.join(dir, 'models/user.ts'),
    `export interface Address { city: string }
     export interface User { id: number; name: string; address?: Address; createdAt: Date; role: Role }
     export type Role = 'admin' | 'user';
     interface Hidden { x: number }`,
  );
  fs.writeFileSync(path.join(dir, 'models/index.ts'), `export { User as Person } from './user';`);
  fs.writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true } }));
});

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('parseTypeName', () => {
  it('handles [] and Array<>', () => {
    expect(parseTypeName('User')).toEqual({ name: 'User', arrayDepth: 0 });
    expect(parseTypeName('User[][]')).toEqual({ name: 'User', arrayDepth: 2 });
    expect(parseTypeName('Array<User>')).toEqual({ name: 'User', arrayDepth: 1 });
  });
});

describe('SchemaGenerator', () => {
  it('generates schemas for exported types, arrays and re-exports', () => {
    const gen = new SchemaGenerator(dir, path.join(dir, 'tsconfig.json'));
    const r = gen.generate([
      { type: 'User', from: 'models/user.ts' },
      { type: 'User[]', from: 'models/user.ts' },
      { type: 'Person', from: 'models/index.ts' },
      { type: 'Hidden', from: 'models/user.ts' },
      { type: 'Nope', from: 'models/missing.ts' },
    ]);

    const user = r.schemas['models/user.ts#User'] as {
      $ref: string;
      definitions: Record<string, { required: string[]; additionalProperties: boolean }>;
    };
    expect(user.$ref).toBe('#/definitions/User');
    expect([...user.definitions['User'].required].sort()).toEqual(['id', 'name', 'createdAt', 'role'].sort());
    expect(user.definitions['User'].additionalProperties).toBe(false);
    expect(user.definitions['Address']).toBeDefined();

    expect(r.schemas['models/user.ts#User[]']).toMatchObject({ type: 'array', items: { $ref: '#/definitions/User' } });
    expect(r.schemas['models/index.ts#Person']).toMatchObject({ $ref: '#/definitions/User' });

    expect(r.errors['models/user.ts#Hidden']).toMatch(/not exported/);
    expect(r.errors['models/missing.ts#Nope']).toMatch(/file not found/);
  });

  it('picks up changes on the next run', () => {
    const file = path.join(dir, 'models/thing.ts');
    fs.writeFileSync(file, 'export interface Thing { a: string }');
    const gen = new SchemaGenerator(dir, undefined);
    const first = gen.generate([{ type: 'Thing', from: 'models/thing.ts' }]);
    fs.writeFileSync(file, 'export interface Thing { a: string; b: number }');
    const second = gen.generate([{ type: 'Thing', from: 'models/thing.ts' }]);
    const props = (s: object) =>
      Object.keys((s as { definitions: { Thing: { properties: object } } }).definitions.Thing.properties);
    expect(props(first.schemas['models/thing.ts#Thing'])).toEqual(['a']);
    expect(props(second.schemas['models/thing.ts#Thing'])).toEqual(['a', 'b']);
  });
});

describe('TypeDriftState', () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

  it('builds the runtime config and caches it until marked dirty', () => {
    const cfgPath = path.join(dir, '.typedriftrc.json');
    fs.writeFileSync(
      cfgPath,
      `{
        // comments are allowed
        "tsconfig": "tsconfig.json",
        "http": [{ "url": "/users/:id", "response": { "type": "User", "from": "models/user.ts" } },],
        "ws": [{ "url": "wss://x/**", "type": "Role", "from": "models/user.ts" }]
      }`,
    );
    const state = new TypeDriftState(cfgPath, logger);
    const rt = state.getRuntimeConfig();
    expect(rt).toMatchObject({ enabled: true, mode: 'errors', strict: false, reportToTerminal: true });
    expect(Object.keys(rt.schemas).sort()).toEqual(['models/user.ts#Role', 'models/user.ts#User']);
    expect(state.getRuntimeConfig()).toBe(rt);
    state.markDirty();
    expect(state.getRuntimeConfig()).not.toBe(rt);
  });

  it('is disabled without a config or with enabled:false', () => {
    expect(new TypeDriftState(undefined, logger).getRuntimeConfig().enabled).toBe(false);
    const cfgPath = path.join(dir, 'off.json');
    fs.writeFileSync(cfgPath, '{ "enabled": false, "http": [] }');
    expect(new TypeDriftState(cfgPath, logger).getRuntimeConfig().enabled).toBe(false);
  });

  it('finds the config in the project root, then the workspace root', () => {
    fs.mkdirSync(path.join(dir, 'apps/a'), { recursive: true });
    expect(findConfigFile(dir, 'apps/a')).toBe(path.join(dir, '.typedriftrc.json'));
    fs.writeFileSync(path.join(dir, 'apps/a/.typedriftrc'), '{}');
    expect(findConfigFile(dir, 'apps/a')).toBe(path.join(dir, 'apps/a/.typedriftrc'));
    expect(findConfigFile(dir, 'apps/a', 'custom.json')).toBe(path.join(dir, 'custom.json'));
  });
});

describe('parseJsonc', () => {
  it('strips comments and trailing commas but not inside strings', () => {
    expect(parseJsonc('{ "a": "http://x/*y*/", /* c */ "b": [1,2,], // x\n }')).toEqual({
      a: 'http://x/*y*/',
      b: [1, 2],
    });
  });
});

describe('formatReport', () => {
  it('renders errors for the terminal', () => {
    const out = formatReport({
      kind: 'http',
      direction: 'response',
      url: '/todos/1',
      method: 'GET',
      status: 200,
      rule: '/todos/:id',
      type: 'Todo',
      from: 'src/app/models/todo.ts',
      ok: false,
      errors: [{ path: '/completed', keyword: 'type', message: 'expected string, got boolean', expected: 'string', actual: true }],
      payload: undefined,
      timestamp: 0,
    });
    // eslint-disable-next-line no-control-regex
    const plain = out.replace(/\x1b\[\d+m/g, '');
    expect(plain).toContain('✗ type drift GET /todos/1 (200)');
    expect(plain).toContain('response body does not match Todo (src/app/models/todo.ts)');
    expect(plain).toContain('/completed  expected string, got boolean  expected "string", got true');
  });
});
